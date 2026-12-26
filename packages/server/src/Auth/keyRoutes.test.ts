import { MAX_RPC_REQUEST_BYTES } from "@app/domain/rpc";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Schema from "effect/Schema";
import { change, createKey, keyRoute, logIn, served, type Tables } from "./testServer.ts";

const Listed = Schema.Struct({
  apiKeys: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
});

const list = Effect.fnUntraced(function* (cookie: string) {
  const response = yield* keyRoute("GET", "list", { cookie });
  const { apiKeys } = yield* HttpClientResponse.schemaBodyJson(Listed)(response);
  return { response, apiKeys, text: yield* response.text };
});

describe("your API keys", () => {
  it.effect("you make one, see it in the list, and delete it", () =>
    Effect.gen(function* () {
      const { cookie } = yield* logIn;
      const { id } = yield* createKey(cookie, "my script");
      const { apiKeys } = yield* list(cookie);
      assert.deepStrictEqual(apiKeys, [{ id, name: "my script" }]);
      const deleted = yield* keyRoute("POST", "delete", { cookie }, { keyId: id });
      assert.strictEqual(deleted.status, 200);
      const after = yield* list(cookie);
      assert.deepStrictEqual(after.apiKeys, []);
    }).pipe(Effect.provide(served())),
  );

  it.effect("only making a key shows it, and no browser keeps the answer", () => {
    const tables: Tables = {};
    return Effect.gen(function* () {
      const { cookie } = yield* logIn;
      const made = yield* keyRoute("POST", "create", { cookie }, { name: "a script" });
      assert.strictEqual(made.headers["cache-control"], "no-store");
      const { key } = yield* createKey(cookie);
      const { response, text } = yield* list(cookie);
      assert.strictEqual(response.headers["cache-control"], "no-store");
      assert.notInclude(text, key);
      assert.notInclude(JSON.stringify(tables), key);
    }).pipe(Effect.provide(served(tables)));
  });

  it.effect("a key lasts 90 days, and nobody can ask for longer", () =>
    Effect.gen(function* () {
      const { cookie } = yield* logIn;
      const { createdAt, expiresAt } = yield* createKey(cookie);
      const days = (expiresAt.getTime() - createdAt.getTime()) / 86_400_000;
      assert.approximately(days, 90, 0.01);
      const longer = { name: "forever", expiresIn: 200 * 86_400 };
      const refused = yield* keyRoute("POST", "create", { cookie }, longer);
      assert.strictEqual(refused.status, 400);
    }).pipe(Effect.provide(served())),
  );

  it.effect("a key needs a name", () =>
    Effect.gen(function* () {
      const { cookie } = yield* logIn;
      const refused = yield* keyRoute("POST", "create", { cookie }, {});
      assert.strictEqual(refused.status, 400);
    }).pipe(Effect.provide(served())),
  );

  it.effect("you can't make a key for someone else", () => {
    const tables: Tables = {};
    return Effect.gen(function* () {
      const { cookie } = yield* logIn;
      const body = { name: "a script", userId: "stranger" };
      const refused = yield* keyRoute("POST", "create", { cookie }, body);
      assert.strictEqual(refused.status, 401);
      assert.deepStrictEqual(tables["apikey"], []);
    }).pipe(Effect.provide(served(tables)));
  });

  it.effect("someone else's key is not yours to see or delete", () => {
    const tables: Tables = {};
    return Effect.gen(function* () {
      const { cookie } = yield* logIn;
      const { id } = yield* createKey(cookie);
      change(tables, "apikey", { referenceId: "stranger" });
      const { apiKeys } = yield* list(cookie);
      assert.deepStrictEqual(apiKeys, []);
      const refused = yield* keyRoute("POST", "delete", { cookie }, { keyId: id });
      assert.strictEqual(refused.status, 404);
      assert.lengthOf(tables["apikey"] ?? [], 1);
    }).pipe(Effect.provide(served(tables)));
  });

  const routes = [
    ["GET", "list"],
    ["POST", "create"],
    ["POST", "delete"],
  ] as const;

  it.effect.each(routes)("%s %s refuses someone who isn't signed in", ([method, action]) =>
    Effect.gen(function* () {
      const body = { name: "a script", keyId: "any" };
      const refused = yield* keyRoute(method, action, {}, body);
      assert.strictEqual(refused.status, 401);
    }).pipe(Effect.provide(served())),
  );

  it.effect.each(routes)("%s %s refuses a banned user", ([method, action]) => {
    const tables: Tables = {};
    return Effect.gen(function* () {
      const { cookie } = yield* logIn;
      const { id } = yield* createKey(cookie);
      change(tables, "user", { banned: true });
      const body = { name: "a script", keyId: id };
      const refused = yield* keyRoute(method, action, { cookie }, body);
      assert.strictEqual(refused.status, 401);
      assert.lengthOf(tables["apikey"] ?? [], 1);
    }).pipe(Effect.provide(served(tables)));
  });

  it.effect.each(["create", "delete"] as const)("%s refuses a body over the limit", (action) =>
    Effect.gen(function* () {
      const { cookie } = yield* logIn;
      const body = { name: "x".repeat(MAX_RPC_REQUEST_BYTES) };
      const refused = yield* keyRoute("POST", action, { cookie }, body);
      assert.strictEqual(refused.status, 413);
    }).pipe(Effect.provide(served())),
  );

  it.effect("another site can't make a key with your cookie", () => {
    const tables: Tables = {};
    return Effect.gen(function* () {
      const { cookie } = yield* logIn;
      const headers = { cookie, origin: "https://evil.example" };
      const refused = yield* keyRoute("POST", "create", headers, { name: "a script" });
      assert.strictEqual(refused.status, 403);
      assert.deepStrictEqual(tables["apikey"], []);
    }).pipe(Effect.provide(served(tables)));
  });

  it.effect("the plugin's other routes stay closed", () =>
    Effect.gen(function* () {
      const { cookie } = yield* logIn;
      const { id } = yield* createKey(cookie);
      const client = yield* HttpClient.HttpClient;
      const get = yield* client.execute(
        HttpClientRequest.get(`/api/auth/api-key/get?id=${id}`).pipe(
          HttpClientRequest.setHeaders({ cookie }),
        ),
      );
      assert.strictEqual(get.status, 404);
    }).pipe(Effect.provide(served())),
  );
});
