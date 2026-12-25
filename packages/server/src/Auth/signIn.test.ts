import { Memory } from "@alchemy.run/better-auth";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import { assert, layer } from "@effect/vitest";
import { RuntimeContext } from "alchemy";
import * as Effect from "effect/Effect";
import * as Cookies from "effect/http/Cookies";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpRouter from "effect/http/HttpRouter";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import { Auth, type AuthSettings } from "./Auth.ts";
import { authRoutes } from "./authRoutes.ts";
import { LOCAL_USER } from "./LocalUser.ts";

const local: AuthSettings = {
  baseURL: undefined,
  passwordEnabled: true,
  localUser: true,
  google: Option.none(),
  adminEmails: [],
  secret: "a-test-secret-a-test-secret-a-test-secret",
};

/** The Worker's sign-in routes on a real HTTP server, over an empty in-memory database. */
const served = (settings: AuthSettings) =>
  HttpRouter.serve(authRoutes, { disableLogger: true, disableListenLog: true }).pipe(
    Layer.provide(Auth.layer(settings).pipe(Layer.provide(Memory()))),
    Layer.provideMerge(NodeHttpServer.layerTest),
    Layer.provideMerge(RuntimeContext.phantom),
  );

/** Calls Better Auth the way the page does. A browser always sends `origin` with a POST. */
const call = Effect.fnUntraced(function* (
  path: string,
  options: { body?: object; cookie?: string },
) {
  const client = yield* HttpClient.HttpClient;
  const request = Predicate.isUndefined(options.body)
    ? HttpClientRequest.get(path)
    : HttpClientRequest.post(path).pipe(HttpClientRequest.bodyJsonUnsafe(options.body));
  const response = yield* client.execute(
    request.pipe(HttpClientRequest.setHeaders({ cookie: options.cookie ?? "" })),
  );
  return { response, body: yield* response.json };
});

const credentials = { email: LOCAL_USER.email, password: LOCAL_USER.password };

layer(served(local))("signing in locally", (it) => {
  it.effect("credentials give a session, and logging out ends it on the server", () =>
    Effect.gen(function* () {
      const before = yield* call("/api/auth/get-session", {});
      assert.isNull(before.body);

      const signedIn = yield* call("/api/auth/sign-in/email", { body: credentials });
      assert.strictEqual(signedIn.response.status, 200);
      const cookie = Cookies.toCookieHeader(signedIn.response.cookies);

      const during = yield* call("/api/auth/get-session", { cookie });
      assert.nestedPropertyVal(during.body, "user.email", LOCAL_USER.email);

      const signedOut = yield* call("/api/auth/sign-out", { body: {}, cookie });
      assert.strictEqual(signedOut.response.status, 200);

      // The old cookie, as someone who copied it would send it.
      const after = yield* call("/api/auth/get-session", { cookie });
      assert.isNull(after.body);
    }),
  );

  it.effect("the session cookie can't be read by scripts, and answers are never cached", () =>
    Effect.gen(function* () {
      const { response } = yield* call("/api/auth/sign-in/email", { body: credentials });
      const cookies = Object.values(response.cookies.cookies);
      assert.isNotEmpty(cookies);
      for (const cookie of cookies) {
        assert.isTrue(cookie.options?.httpOnly);
        assert.strictEqual(cookie.options?.sameSite?.toLowerCase(), "lax");
      }
      const session = yield* call("/api/auth/get-session", {});
      assert.strictEqual(session.response.headers["cache-control"], "no-store");
    }),
  );

  it.effect("a wrong password and an unknown address are refused the same way", () =>
    Effect.gen(function* () {
      const wrong = yield* call("/api/auth/sign-in/email", {
        body: { ...credentials, password: "not the password" },
      });
      const unknown = yield* call("/api/auth/sign-in/email", {
        body: { ...credentials, email: "nobody@example.com" },
      });
      assert.strictEqual(wrong.response.status, 401);
      assert.strictEqual(unknown.response.status, 401);
      assert.deepStrictEqual(unknown.body, wrong.body);
    }),
  );

  it.effect("nobody can create their own account", () =>
    Effect.gen(function* () {
      const body = { email: "new@example.com", password: "long enough password", name: "New" };
      const { response } = yield* call("/api/auth/sign-up/email", { body });
      assert.strictEqual(response.status, 400);
    }),
  );

  it.effect("a body over the limit is refused", () =>
    Effect.gen(function* () {
      const body = { ...credentials, padding: "x".repeat(100_000) };
      const { response } = yield* call("/api/auth/sign-in/email", { body });
      assert.strictEqual(response.status, 413);
    }),
  );
});

layer(served({ ...local, localUser: false }))("signing in anywhere else", (it) => {
  it.effect("the local user doesn't exist, even with passwords on", () =>
    Effect.gen(function* () {
      const { response } = yield* call("/api/auth/sign-in/email", { body: credentials });
      assert.strictEqual(response.status, 401);
    }),
  );
});
