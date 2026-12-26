import { MAX_RPC_REQUEST_BYTES } from "@app/domain/rpc";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import { logIn, served } from "./Auth/testServer.ts";

const post = Effect.fnUntraced(function* (
  path: string,
  headers: Record<string, string>,
  body: string,
) {
  const client = yield* HttpClient.HttpClient;
  const response = yield* client.execute(
    HttpClientRequest.post(path).pipe(
      HttpClientRequest.setHeaders(headers),
      HttpClientRequest.bodyText(body, "application/json"),
    ),
  );
  return response.status;
});

// One path from each part of the app that takes changes.
describe.each([
  "/api",
  "/api/rpc",
  "/api/auth/sign-out",
  "/api/auth/api-key/create",
  "/webhooks/vendor",
])("POST %s", (path) => {
  it.effect("refuses another site, even with a good cookie", () =>
    Effect.gen(function* () {
      const { cookie } = yield* logIn;
      const status = yield* post(path, { cookie, origin: "https://evil.example" }, "{}");
      assert.strictEqual(status, 403);
    }).pipe(Effect.provide(served())),
  );

  it.effect("refuses a body over the limit", () =>
    Effect.gen(function* () {
      const { cookie } = yield* logIn;
      const status = yield* post(path, { cookie }, "x".repeat(MAX_RPC_REQUEST_BYTES + 1));
      assert.strictEqual(status, 413);
    }).pipe(Effect.provide(served())),
  );
});
