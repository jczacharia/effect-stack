import { Memory } from "@alchemy.run/better-auth";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import { afterAll, assert, beforeAll, describe, it, layer, vi } from "@effect/vitest";
import { RuntimeContext } from "alchemy";
import * as Effect from "effect/Effect";
import * as Cookies from "effect/http/Cookies";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpRouter from "effect/http/HttpRouter";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { Auth, type AuthSettings, type GoogleSettings } from "./Auth.ts";
import { authRoutes } from "./authRoutes.ts";
import { LOCAL_USER } from "./LocalUser.ts";
import { meRoute } from "./meRoute.ts";

const local: AuthSettings = {
  baseURL: undefined,
  passwordEnabled: true,
  localUser: true,
  google: Option.none(),
  adminEmails: [],
  secret: "a-test-secret-a-test-secret-a-test-secret",
};

/** Better Auth's tables, by name. */
type Tables = Record<string, Array<object>>;

/** The Worker's sign-in routes on a real HTTP server. The database starts empty unless given. */
const served = (settings: AuthSettings, tables: Tables = {}) =>
  HttpRouter.serve(Layer.merge(authRoutes, meRoute), {
    disableLogger: true,
    disableListenLog: true,
  }).pipe(
    Layer.provide(Auth.layer(settings).pipe(Layer.provide(Memory(tables)))),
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

const statusOf = Effect.fnUntraced(function* (
  request: HttpClientRequest.HttpClientRequest,
  cookie: string,
) {
  const client = yield* HttpClient.HttpClient;
  const response = yield* client.execute(
    request.pipe(HttpClientRequest.setHeaders({ cookie, "content-type": "application/json" })),
  );
  return response.status;
});

const credentials = { email: LOCAL_USER.email, password: LOCAL_USER.password };

layer(served(local))("signing in locally", (it) => {
  it.effect("credentials give a session, and logging out ends it on the server", () =>
    Effect.gen(function* () {
      const before = yield* call("/api/me", {});
      assert.isNull(before.body);

      const signedIn = yield* call("/api/auth/sign-in/email", { body: credentials });
      assert.strictEqual(signedIn.response.status, 200);
      const cookie = Cookies.toCookieHeader(signedIn.response.cookies);

      const during = yield* call("/api/me", { cookie });
      assert.propertyVal(during.body, "name", LOCAL_USER.name);

      const signedOut = yield* call("/api/auth/sign-out", { body: {}, cookie });
      assert.strictEqual(signedOut.response.status, 200);

      // The old cookie, as someone who copied it would send it.
      const after = yield* call("/api/me", { cookie });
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
      const session = yield* call("/api/me", {});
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

  // Nobody can create their own account, read a session token, or change the address that decides
  // who is an admin.
  it.effect.each([
    "sign-up/email",
    "change-email",
    "change-password",
    "update-user",
    "delete-user",
    "link-social",
    "request-password-reset",
    "update-session",
    "admin/ban-user",
    "admin/impersonate-user",
    "admin/set-role",
  ])("someone signed in can't call Better Auth's %s", (route) =>
    Effect.gen(function* () {
      const signedIn = yield* call("/api/auth/sign-in/email", { body: credentials });
      const cookie = Cookies.toCookieHeader(signedIn.response.cookies);
      const status = yield* statusOf(HttpClientRequest.post(`/api/auth/${route}`), cookie);
      assert.strictEqual(status, 404);
    }),
  );

  it.effect.each(["get-session", "list-sessions", "list-accounts"])(
    "someone signed in can't read Better Auth's %s",
    (route) =>
      Effect.gen(function* () {
        const signedIn = yield* call("/api/auth/sign-in/email", { body: credentials });
        const cookie = Cookies.toCookieHeader(signedIn.response.cookies);
        const status = yield* statusOf(HttpClientRequest.get(`/api/auth/${route}`), cookie);
        assert.strictEqual(status, 404);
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

const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";

const base64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

/**
 * Stands in for Google's half of the exchange: we send it a code, and it answers who signed in. In
 * these tests the code is the profile itself. Every other request goes out as usual.
 */
const fakeGoogle = (realFetch: typeof fetch): typeof fetch => {
  const answer: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    if (!request.url.startsWith(GOOGLE_TOKEN_URL)) return realFetch(input, init);
    const form = new URLSearchParams(await request.text());
    return Response.json({
      access_token: "access",
      token_type: "Bearer",
      expires_in: 3600,
      id_token: `${base64({ alg: "RS256" })}.${form.get("code")}.signature`,
    });
  };
  return Object.assign(answer, realFetch);
};

const google: GoogleSettings = {
  clientId: "client-id",
  clientSecret: Redacted.make("client-secret"),
  allowedDomains: ["example.com"],
  allowedEmails: ["friend@gmail.com"],
};
const withGoogle: AuthSettings = { ...local, localUser: false, google: Option.some(google) };

const employee = {
  sub: "google-1",
  name: "Employee",
  email: "employee@example.com",
  email_verified: true,
  hd: "example.com",
};
const stranger = {
  sub: "google-2",
  name: "Stranger",
  email: "stranger@gmail.com",
  email_verified: true,
};

const StartedSignIn = Schema.Struct({ url: Schema.String });

/** The whole trip: ask us for Google's address, sign in there, and come back with its code. */
const signInWithGoogle = Effect.fnUntraced(function* (profile: object) {
  const { response: started, body } = yield* call("/api/auth/sign-in/social", {
    body: { provider: "google", callbackURL: "/", errorCallbackURL: "/login" },
  });
  const { url } = yield* Schema.decodeUnknownEffect(StartedSignIn)(body);
  const address = new URL(url);
  const query = new URLSearchParams({
    code: base64(profile),
    state: address.searchParams.get("state") ?? "",
  });
  const client = yield* HttpClient.HttpClient;
  const back = HttpClientRequest.get(`/api/auth/callback/google?${query.toString()}`).pipe(
    HttpClientRequest.setHeaders({ cookie: Cookies.toCookieHeader(started.cookies) }),
  );
  const response = yield* client
    .execute(back)
    .pipe(Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }));
  const landing = new URL(response.headers["location"] ?? "", "http://localhost");
  return {
    address,
    page: landing.pathname,
    error: landing.searchParams.get("error"),
    cookie: Cookies.toCookieHeader(response.cookies),
  };
});

describe("signing in with Google", () => {
  beforeAll(() => {
    vi.stubGlobal("fetch", fakeGoogle(globalThis.fetch));
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it.effect("an allowed account gets a session", () =>
    Effect.gen(function* () {
      const landed = yield* signInWithGoogle(employee);
      assert.isNull(landed.error);
      assert.strictEqual(landed.page, "/");
      const session = yield* call("/api/me", { cookie: landed.cookie });
      assert.propertyVal(session.body, "name", employee.name);
    }).pipe(Effect.provide(served(withGoogle))),
  );

  it.effect("Google is told where to send people back, and to let them pick an account", () =>
    Effect.gen(function* () {
      const { address } = yield* signInWithGoogle(employee);
      assert.strictEqual(
        address.searchParams.get("redirect_uri"),
        "https://app.example.com/api/auth/callback/google",
      );
      assert.strictEqual(address.searchParams.get("prompt"), "select_account");
    }).pipe(Effect.provide(served({ ...withGoogle, baseURL: "https://app.example.com" }))),
  );

  it.effect("a refused account leaves nothing behind", () => {
    const tables: Tables = {};
    return Effect.gen(function* () {
      const landed = yield* signInWithGoogle(stranger);
      assert.strictEqual(landed.page, "/login");
      assert.strictEqual(landed.error, "account_not_allowed");
      assert.isEmpty(tables["user"]);
      assert.isEmpty(tables["account"]);
      assert.isEmpty(tables["session"]);
    }).pipe(Effect.provide(served(withGoogle, tables)));
  });

  it.effect("an account taken off the list is refused next time", () => {
    const tables: Tables = {};
    const offTheList = Option.some({ ...google, allowedDomains: ["other.example"] });
    return Effect.gen(function* () {
      const before = yield* signInWithGoogle(employee).pipe(
        Effect.provide(served(withGoogle, tables)),
      );
      assert.isNull(before.error);
      const after = yield* signInWithGoogle(employee).pipe(
        Effect.provide(served({ ...withGoogle, google: offTheList }, tables)),
      );
      assert.strictEqual(after.error, "account_not_allowed");
      assert.lengthOf(tables["session"] ?? [], 1);
    });
  });

  it.effect("a Google account never joins an existing user with the same address", () => {
    const tables: Tables = {};
    const both: AuthSettings = { ...withGoogle, localUser: true };
    return Effect.gen(function* () {
      // Also shows that the rule for Google doesn't stop the local user from being created.
      const signedIn = yield* call("/api/auth/sign-in/email", { body: credentials });
      assert.strictEqual(signedIn.response.status, 200);
      const landed = yield* signInWithGoogle({ ...employee, email: LOCAL_USER.email });
      assert.strictEqual(landed.error, "account_not_linked");
      assert.lengthOf(tables["account"] ?? [], 1);
      assert.lengthOf(tables["session"] ?? [], 1);
    }).pipe(Effect.provide(served(both, tables)));
  });

  it.effect("a page can't hand us a Google token itself", () =>
    Effect.gen(function* () {
      const { response, body } = yield* call("/api/auth/sign-in/social", {
        body: { provider: "google", idToken: { token: "a.b.c" } },
      });
      assert.strictEqual(response.status, 404);
      assert.propertyVal(body, "code", "ID_TOKEN_NOT_SUPPORTED");
    }).pipe(Effect.provide(served(withGoogle))),
  );
});

describe("a banned user", () => {
  it.effect("nobody starts out banned", () => {
    const tables: Tables = {};
    return Effect.gen(function* () {
      yield* call("/api/auth/sign-in/email", { body: credentials });
      assert.nestedPropertyVal(tables, "user[0].banned", false);
    }).pipe(Effect.provide(served(local, tables)));
  });

  it.effect("can't sign in", () => {
    const tables: Tables = {};
    return Effect.gen(function* () {
      yield* call("/api/auth/sign-in/email", { body: credentials });
      tables["user"] = (tables["user"] ?? []).map((user) => ({ ...user, banned: true }));
      const { response } = yield* call("/api/auth/sign-in/email", { body: credentials });
      assert.strictEqual(response.status, 403);
    }).pipe(Effect.provide(served(local, tables)));
  });
});
