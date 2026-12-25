import { Memory } from "@alchemy.run/better-auth";
import * as Domain from "@alchemy.run/domain";
import { Actor } from "@app/domain/Identity/Actor";
import { CurrentActor } from "@app/domain/Identity/CurrentActor.context";
import { UserId } from "@app/domain/Identity/User.id";
import { ReportRequest } from "@app/domain/Report/ReportRequest.aggregate";
import { ReportRequestId } from "@app/domain/Report/ReportRequest.id";
import { ReportVendor } from "@app/domain/Report/ReportVendor.external";
import { RequestReport } from "@app/domain/Report/RequestReport.command";
import { Reports, ReportsHandlers } from "@app/domain/Reports.model";
import { ReportsApi } from "@app/domain/ReportsApi.api";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import { assert, describe, it } from "@effect/vitest";
import { RuntimeContext } from "alchemy";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Cookies from "effect/http/Cookies";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServer from "effect/http/HttpServer";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Socket from "effect/socket/Socket";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { Auth, type AuthSettings } from "./Auth.ts";
import { authRoutes } from "./authRoutes.ts";
import { LOCAL_USER } from "./LocalUser.ts";
import { meRoute } from "./meRoute.ts";
import { SessionLive } from "./Session.ts";

/** Better Auth's tables, by name. A test changes a row to play someone else's part. */
type Tables = Record<string, Array<object>>;

const settings = (adminEmails: ReadonlyArray<string> = []): AuthSettings => ({
  baseURL: undefined,
  passwordEnabled: true,
  localUser: true,
  google: Option.none(),
  adminEmails,
  secret: "a-test-secret-a-test-secret-a-test-secret",
});

const VendorTest = ReportVendor.toLayer(Effect.succeed({ start: () => Effect.succeed({}) }));
const Model = Reports.layer(ReportsHandlers).pipe(
  Layer.provide(Layer.merge(VendorTest, Domain.InMemory)),
);

const reportsRoute = ReportsApi.pipe(
  Effect.map((api) => HttpRouter.add("*", "/api", api.fetch)),
  Layer.unwrap,
);

/** Sign-in, "who am I" and the Reports Api on a real HTTP server, all in memory. */
const served = (tables: Tables = {}, adminEmails: ReadonlyArray<string> = []) =>
  HttpRouter.serve(Layer.mergeAll(authRoutes, meRoute, reportsRoute), {
    disableLogger: true,
    disableListenLog: true,
  }).pipe(
    Layer.provide(SessionLive),
    Layer.provide(Auth.layer(settings(adminEmails)).pipe(Layer.provide(Memory(tables)))),
    Layer.provideMerge(Model),
    Layer.provideMerge(NodeHttpServer.layerTest),
    Layer.provideMerge(RuntimeContext.phantom),
  );

/** Logs the local user in, and returns the cookie a browser would keep. */
const logIn = Effect.gen(function* () {
  const client = yield* HttpClient.HttpClient;
  const { email, password } = LOCAL_USER;
  const response = yield* client.execute(
    HttpClientRequest.post("/api/auth/sign-in/email").pipe(
      HttpClientRequest.bodyJsonUnsafe({ email, password }),
    ),
  );
  assert.strictEqual(response.status, 200);
  return { cookie: Cookies.toCookieHeader(response.cookies), body: yield* response.json };
});

const whoAmI = Effect.fnUntraced(function* (cookie: string) {
  const client = yield* HttpClient.HttpClient;
  const response = yield* client.execute(
    HttpClientRequest.get("/api/me").pipe(HttpClientRequest.setHeaders({ cookie })),
  );
  return { response, body: yield* response.json };
});

/** The Reports Api as a browser with this cookie calls it. An open page is a WebSocket. */
const reportsAs = Effect.fnUntraced(function* (cookie: string) {
  const { address } = yield* HttpServer.HttpServer;
  const port = "port" in address ? address.port : 0;
  const withCookie = HttpClient.HttpClient.pipe(
    Effect.map(HttpClient.mapRequest(HttpClientRequest.setHeader("cookie", cookie))),
    Layer.effect(HttpClient.HttpClient),
    Layer.provide(FetchHttpClient.layer),
  );
  const sockets = Layer.succeed(
    Socket.WebSocketConstructor,
    // Node's WebSocket can send headers, which the browser type we compile against doesn't know.
    (url) => Reflect.construct(WebSocket, [url, { headers: { cookie } }]),
  );
  return yield* ReportsApi.client.pipe(
    Effect.provide(
      Domain.protocolWebSocket(`http://127.0.0.1:${port}/api`).pipe(
        Layer.provide(Layer.merge(withCookie, sockets)),
      ),
    ),
  );
});

/** Someone else asks for a report, without going through the Api. */
const strangerRequests = Effect.fnUntraced(function* (reportId: ReportRequestId) {
  const reports = yield* ReportRequest;
  const stranger = Actor.cases.User.make({ userId: UserId.make("stranger"), role: "member" });
  yield* reports
    .send(RequestReport.make({ reportId, days: 30 }))
    .pipe(Effect.provideService(CurrentActor, stranger));
});

const reportId = ReportRequestId.make("report-1");

const change = (tables: Tables, table: string, fields: object) => {
  tables[table] = (tables[table] ?? []).map((row) => ({ ...row, ...fields }));
};

describe("who am I", () => {
  it.effect("answers with a name and a role, and nothing else", () =>
    Effect.gen(function* () {
      const { cookie } = yield* logIn;
      const { response, body } = yield* whoAmI(cookie);
      assert.deepStrictEqual(body, { name: LOCAL_USER.name, role: "member" });
      assert.strictEqual(response.headers["cache-control"], "no-store");
    }).pipe(Effect.provide(served())),
  );

  it.effect("answers null without a session", () =>
    Effect.gen(function* () {
      const { response, body } = yield* whoAmI("");
      assert.strictEqual(response.status, 200);
      assert.isNull(body);
    }).pipe(Effect.provide(served())),
  );

  it.effect("signing in doesn't show the page its session token", () =>
    Effect.gen(function* () {
      const { body } = yield* logIn;
      assert.deepStrictEqual(body, { success: true });
    }).pipe(Effect.provide(served())),
  );

  it.effect("the role comes from the settings, not the database", () => {
    const tables: Tables = {};
    return Effect.gen(function* () {
      const { cookie } = yield* logIn;
      change(tables, "user", { role: "admin" });
      const { body } = yield* whoAmI(cookie);
      assert.propertyVal(body, "role", "member");
    }).pipe(Effect.provide(served(tables)));
  });

  it.effect("an address in AUTH_ADMIN_EMAILS is an admin", () =>
    Effect.gen(function* () {
      const { cookie } = yield* logIn;
      const { body } = yield* whoAmI(cookie);
      assert.propertyVal(body, "role", "admin");
    }).pipe(Effect.provide(served({}, [LOCAL_USER.email]))),
  );

  it.effect("an address nobody has checked never makes an admin", () => {
    const tables: Tables = {};
    return Effect.gen(function* () {
      const { cookie } = yield* logIn;
      change(tables, "user", { emailVerified: false });
      const { body } = yield* whoAmI(cookie);
      assert.propertyVal(body, "role", "member");
    }).pipe(Effect.provide(served(tables, [LOCAL_USER.email])));
  });

  it.effect("a banned user is signed out", () => {
    const tables: Tables = {};
    return Effect.gen(function* () {
      const { cookie } = yield* logIn;
      change(tables, "user", { banned: true });
      const { body } = yield* whoAmI(cookie);
      assert.isNull(body);
    }).pipe(Effect.provide(served(tables)));
  });
});

describe("staying signed in", () => {
  // Better Auth renews a session that is over a day old. This one has 5 of its 7 days left.
  const old = DateTime.now.pipe(
    TestClock.withLive,
    Effect.map((now) => ({
      expiresAt: now.pipe(DateTime.add({ days: 5 }), DateTime.toDateUtc),
    })),
  );

  it.effect("opening the page renews the session and its cookie together", () => {
    const tables: Tables = {};
    return Effect.gen(function* () {
      const { cookie } = yield* logIn;
      const fields = yield* old;
      change(tables, "session", fields);
      const { response } = yield* whoAmI(cookie);
      assert.isNotEmpty(Object.keys(response.cookies.cookies));
    }).pipe(Effect.provide(served(tables)));
  });

  // It couldn't renew the cookie, and then the page wouldn't either: the session looks fresh.
  it.effect("an Api call leaves the session as it is", () => {
    const tables: Tables = {};
    return Effect.gen(function* () {
      const { cookie } = yield* logIn;
      const fields = yield* old;
      change(tables, "session", fields);
      const before = structuredClone(tables["session"]);
      const reports = yield* reportsAs(cookie);
      yield* reports.RequestReport({ reportId, days: 30 });
      assert.deepStrictEqual(tables["session"], before);
    }).pipe(Effect.scoped, Effect.provide(served(tables)));
  });
});

describe("the Reports Api behind a real session", () => {
  it.effect("a signed-in user requests a report and sees it", () => {
    const tables: Tables = {};
    return Effect.gen(function* () {
      const { cookie } = yield* logIn;
      const reports = yield* reportsAs(cookie);
      yield* reports.RequestReport({ reportId, days: 30 }, { consistency: "strong" });
      const status = yield* reports.ReportStatus.get(reportId);
      assert.nestedPropertyVal(tables, "user[0].id", status?.ownerId);
    }).pipe(Effect.scoped, Effect.provide(served(tables)));
  });

  it.effect("a member can't see someone else's report", () =>
    Effect.gen(function* () {
      yield* strangerRequests(reportId);
      const { cookie } = yield* logIn;
      const reports = yield* reportsAs(cookie);
      const refused = yield* Effect.flip(reports.ReportStatus.get(reportId));
      assert.propertyVal(refused, "_tag", "Forbidden");
    }).pipe(Effect.scoped, Effect.provide(served())),
  );

  it.effect("an admin can", () =>
    Effect.gen(function* () {
      yield* strangerRequests(reportId);
      const { cookie } = yield* logIn;
      const reports = yield* reportsAs(cookie);
      const status = yield* reports.ReportStatus.get(reportId, {
        atLeast: { stream: `ReportRequest/${reportId}`, version: 1 },
      });
      assert.strictEqual(status?.ownerId, "stranger");
    }).pipe(Effect.scoped, Effect.provide(served({}, [LOCAL_USER.email]))),
  );

  const refusals: ReadonlyArray<readonly [string, (tables: Tables, cookie: string) => string]> = [
    ["no cookie", () => ""],
    [
      "a cookie someone altered",
      (_, cookie) => cookie.replace("session_token=", "session_token=x"),
    ],
    [
      "an expired session",
      (tables, cookie) => {
        change(tables, "session", { expiresAt: DateTime.toDateUtc(DateTime.makeUnsafe(0)) });
        return cookie;
      },
    ],
    [
      "a deleted session",
      (tables, cookie) => {
        tables["session"] = [];
        return cookie;
      },
    ],
    [
      "a banned user",
      (tables, cookie) => {
        change(tables, "user", { banned: true });
        return cookie;
      },
    ],
  ];

  it.effect.each(refusals)("%s is refused", ([, spoil]) => {
    const tables: Tables = {};
    return Effect.gen(function* () {
      const { cookie } = yield* logIn;
      const reports = yield* reportsAs(spoil(tables, cookie));
      const refused = yield* Effect.flip(reports.RequestReport({ reportId, days: 30 }));
      assert.propertyVal(refused, "_tag", "Unauthorized");
    }).pipe(Effect.scoped, Effect.provide(served(tables)));
  });

  it.effect('when sessions can\'t be read, it says so instead of "signed out"', () => {
    const tables: Tables = {};
    return Effect.gen(function* () {
      const { cookie } = yield* logIn;
      change(tables, "user", { name: null });
      const reports = yield* reportsAs(cookie);
      const failed = yield* Effect.flip(reports.RequestReport({ reportId, days: 30 }));
      assert.propertyVal(failed, "_tag", "SessionUnavailable");
      const client = yield* HttpClient.HttpClient;
      const me = yield* client.execute(
        HttpClientRequest.get("/api/me").pipe(HttpClientRequest.setHeaders({ cookie })),
      );
      assert.strictEqual(me.status, 503);
    }).pipe(Effect.scoped, Effect.provide(served(tables)));
  });
});

describe("an open page", () => {
  /** An admin, because the report they watch is someone else's. */
  const world = () => {
    const tables: Tables = {};
    return { tables, admins: [LOCAL_USER.email] };
  };
  type World = ReturnType<typeof world>;

  it.effect("doesn't open without a session", () =>
    Effect.gen(function* () {
      const reports = yield* reportsAs("");
      const refused = yield* reports.ReportStatus.watch(reportId).pipe(
        Stream.runDrain,
        Effect.flip,
      );
      assert.propertyVal(refused, "_tag", "Unauthorized");
    }).pipe(Effect.scoped, Effect.provide(served())),
  );

  /** Opens the page of a report, does something, and lets a minute pass. How does it end? */
  const openPage = Effect.fnUntraced(
    function* (_world: World, meanwhile: () => void) {
      yield* strangerRequests(reportId);
      const { cookie } = yield* logIn;
      const reports = yield* reportsAs(cookie);
      const opened = yield* Deferred.make<void>();
      const page = yield* reports.ReportStatus.watch(reportId).pipe(
        Stream.runForEach(() => Deferred.succeed(opened, undefined)),
        Effect.flip,
        Effect.forkChild({ startImmediately: true }),
      );
      yield* Deferred.await(opened);
      meanwhile();
      yield* TestClock.adjust("1 minute");
      return yield* Fiber.join(page);
    },
    Effect.scoped,
    (effect, { tables, admins }) => Effect.provide(effect, served(tables, admins)),
  );

  it.effect("ends within a minute of losing its session", () =>
    Effect.gen(function* () {
      const here = world();
      const end = yield* openPage(here, () => {
        here.tables["session"] = [];
      });
      assert.propertyVal(end, "_tag", "Unauthorized");
    }),
  );

  it.effect("ends within a minute of its user being banned", () =>
    Effect.gen(function* () {
      const here = world();
      const end = yield* openPage(here, () => change(here.tables, "user", { banned: true }));
      assert.propertyVal(end, "_tag", "Unauthorized");
    }),
  );

  it.effect("ends within a minute of an admin losing that role", () =>
    Effect.gen(function* () {
      const here = world();
      const end = yield* openPage(here, () => {
        here.admins.pop();
      });
      assert.propertyVal(end, "_tag", "Forbidden");
    }),
  );
});
