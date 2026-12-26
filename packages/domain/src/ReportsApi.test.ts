import * as Domain from "@alchemy.run/domain";
import { assert, it, layer } from "@effect/vitest";
import * as Array from "effect/Array";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Headers from "effect/http/Headers";
import * as Layer from "effect/Layer";
import * as Predicate from "effect/Predicate";
import * as RpcMiddleware from "effect/rpc/RpcMiddleware";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { Actor } from "./Identity/Actor.ts";
import { ApiKeyId } from "./Identity/ApiKey.id.ts";
import { CurrentActor } from "./Identity/CurrentActor.context.ts";
import { Session, Unauthorized } from "./Identity/Session.middleware.ts";
import { UserId } from "./Identity/User.id.ts";
import { RecordReportResult, ReportResult } from "./Report/RecordReportResult.command.ts";
import { MAX_LISTED_REPORTS } from "./Report/ReportList.view.ts";
import { ReportRequest } from "./Report/ReportRequest.aggregate.ts";
import { ReportRequestId } from "./Report/ReportRequest.id.ts";
import { ReportVendor } from "./Report/ReportVendor.external.ts";
import { Reports, ReportsHandlers } from "./Reports.model.ts";
import { ReportsApi } from "./ReportsApi.api.ts";

const ActorHeader = Schema.fromJsonString(Actor);

// For tests only: believes whatever actor the client says it is. The real one is in packages/server.
const SessionTest = Layer.succeed(Session, (effect, { headers }) =>
  Effect.provideServiceEffect(
    effect,
    CurrentActor,
    Schema.decodeUnknownEffect(ActorHeader)(headers["x-test-actor"]).pipe(
      Effect.mapError(() => Unauthorized.make({})),
    ),
  ),
);

const VendorTest = ReportVendor.toLayer(Effect.succeed({ start: () => Effect.succeed({}) }));

const World = SessionTest.pipe(
  Layer.provideMerge(
    Reports.layer(ReportsHandlers).pipe(Layer.provide(Layer.merge(VendorTest, Domain.InMemory))),
  ),
);

/** A client that sends this actor with every call. */
const clientFor = (actor: Actor) =>
  ReportsApi.clientInProcess.pipe(
    Effect.provide(
      RpcMiddleware.layerClient(Session, ({ request, next }) =>
        Schema.encodeEffect(ActorHeader)(actor).pipe(
          Effect.orDie,
          Effect.flatMap((header) =>
            next({ ...request, headers: Headers.set(request.headers, "x-test-actor", header) }),
          ),
        ),
      ),
    ),
  );

const { User, Agent, System } = Actor.cases;
const ada = UserId.make("ada");
const root = UserId.make("root");
const keyId = ApiKeyId.make("key-1");
const asAda = User.make({ userId: ada, role: "member" });

/** A client that doesn't say who it is. */
const strangerClient = ReportsApi.clientInProcess.pipe(
  Effect.provide(RpcMiddleware.layerClient(Session, ({ request, next }) => next(request))),
);

/** Ada requests a report. `strong` answers once her status page knows about it too. */
const adaRequests = Effect.fnUntraced(function* (id: string) {
  const client = yield* clientFor(asAda);
  const reportId = ReportRequestId.make(id);
  yield* client.RequestReport({ reportId, days: 90 }, { consistency: "strong" });
  return { client, reportId };
});

type Client = Effect.Success<typeof ReportsApi.clientInProcess>;
type StatusClient = Client["ReportStatus"];
type ListClient = Client["ReportList"];

/** Every way to read a report. `satisfies` makes a new one fail to compile until it is here. */
const refusedReads = (status: StatusClient, reportId: ReportRequestId) =>
  Effect.all(
    {
      get: Effect.flip(status.get(reportId)),
      snapshot: Effect.flip(status.snapshot(reportId)),
      list: Effect.flip(status.list(reportId)),
      watch: status.watch(reportId).pipe(Stream.runHead, Effect.flip),
      events: status.events(reportId).pipe(Stream.runHead, Effect.flip),
    } satisfies { readonly [Read in keyof StatusClient]: unknown },
    { concurrency: "unbounded" },
  );

/** The same for someone's list. */
const refusedLists = (reports: ListClient, userId: UserId) =>
  Effect.all(
    {
      get: Effect.flip(reports.get(userId)),
      snapshot: Effect.flip(reports.snapshot(userId)),
      list: Effect.flip(reports.list(userId)),
      watch: reports.watch(userId).pipe(Stream.runHead, Effect.flip),
      events: reports.events(userId).pipe(Stream.runHead, Effect.flip),
    } satisfies { readonly [Read in keyof ListClient]: unknown },
    { concurrency: "unbounded" },
  );

const served = [...ReportsApi.group.requests.values()];

// The whole public surface. Add a line only for something any client may try to call.
it("clients can call exactly this", () => {
  assert.sameMembers(
    served.map((call) => call._tag),
    [
      "RequestReport",
      // Serving a view serves all five ways to read it. Each one is for a single report.
      "ReportStatus.get",
      "ReportStatus.snapshot",
      "ReportStatus.list",
      "ReportStatus.watch",
      "ReportStatus.events",
      // And each of these is for one person's reports.
      "ReportList.get",
      "ReportList.snapshot",
      "ReportList.list",
      "ReportList.watch",
      "ReportList.events",
    ],
  );
});

for (const call of served) {
  it(`${call._tag} asks who is calling`, () => {
    assert(Predicate.hasProperty(call, "middlewares"));
    assert(Predicate.isSet(call.middlewares));
    assert.isTrue(call.middlewares.has(Session));
  });
}

layer(World)("ReportsApi", (it) => {
  it.effect("without a session, every call is refused", () =>
    Effect.gen(function* () {
      const client = yield* strangerClient;
      const reportId = ReportRequestId.make("strangers");
      const command = yield* Effect.flip(client.RequestReport({ reportId, days: 90 }));
      const reads = yield* refusedReads(client.ReportStatus, reportId);
      const lists = yield* refusedLists(client.ReportList, ada);
      for (const error of [command, ...Object.values(reads), ...Object.values(lists)]) {
        assert.propertyVal(error, "_tag", "Unauthorized");
      }
    }),
  );

  for (const [who, actor] of [
    ["the owner", asAda],
    ["the owner's agent", Agent.make({ userId: ada, keyId })],
    ["an admin", User.make({ userId: root, role: "admin" })],
  ] as const) {
    it.effect(`${who} sees a report's status`, () =>
      Effect.gen(function* () {
        const { reportId } = yield* adaRequests(`seen by ${who}`);
        const client = yield* clientFor(actor);
        const status = yield* client.ReportStatus.get(reportId);
        assert.deepStrictEqual(status, {
          ownerId: ada,
          days: 90,
          status: "requested",
          reason: null,
        });
      }),
    );
  }

  for (const [who, actor] of [
    ["another member", User.make({ userId: UserId.make("bob"), role: "member" })],
    ["an admin's agent", Agent.make({ userId: root, keyId })],
  ] as const) {
    it.effect(`${who} is refused, the same way as for a report that doesn't exist`, () =>
      Effect.gen(function* () {
        const { reportId } = yield* adaRequests(`hidden from ${who}`);
        const client = yield* clientFor(actor);
        const missing = ReportRequestId.make("no such report");
        const hidden = yield* refusedReads(client.ReportStatus, reportId);
        const absent = yield* refusedReads(client.ReportStatus, missing);
        for (const error of Object.values(hidden)) {
          assert.propertyVal(error, "_tag", "Forbidden");
        }
        assert.deepStrictEqual(absent, hidden);
        const lists = yield* refusedLists(client.ReportList, ada);
        for (const error of Object.values(lists)) {
          assert.propertyVal(error, "_tag", "Forbidden");
        }
      }),
    );
  }

  it.effect("someone's list has only their reports, newest first, with their latest status", () =>
    Effect.gen(function* () {
      const carol = UserId.make("carol");
      yield* adaRequests("not in the list");
      const client = yield* clientFor(User.make({ userId: carol, role: "member" }));
      const older = ReportRequestId.make("older");
      const newer = ReportRequestId.make("newer");
      yield* client.RequestReport({ reportId: older, days: 30 }, { consistency: "strong" });
      yield* client.RequestReport({ reportId: newer, days: 60 }, { consistency: "strong" });
      const reports = yield* ReportRequest;
      const result = ReportResult.cases.Failed.make({ reason: "no accounts" });
      yield* reports
        .send(RecordReportResult.make({ reportId: older, result }))
        .pipe(Effect.provideService(CurrentActor, System.make({})));
      const list = yield* client.ReportList.watch(carol).pipe(
        Stream.map(({ state }) => state?.reports ?? []),
        Stream.filter((listed) => listed.some(({ status }) => status === "failed")),
        Stream.runHead,
        Effect.flatMap(Effect.fromOption),
      );
      assert.deepStrictEqual(
        list.map(({ reportId, days, status }) => ({ reportId, days, status })),
        [
          { reportId: newer, days: 60, status: "requested" },
          { reportId: older, days: 30, status: "failed" },
        ],
      );
    }),
  );

  it.effect("a full list drops the oldest report", () =>
    Effect.gen(function* () {
      const dan = UserId.make("dan");
      const client = yield* clientFor(User.make({ userId: dan, role: "member" }));
      const ids = Array.makeBy(MAX_LISTED_REPORTS + 1, (n) => ReportRequestId.make(`dan-${n}`));
      yield* Effect.forEach(ids, (reportId) =>
        client.RequestReport({ reportId, days: 30 }, { consistency: "strong" }),
      );
      const list = yield* client.ReportList.get(dan);
      assert.deepStrictEqual(
        list?.reports.map(({ reportId }) => reportId),
        ids.slice(1).reverse(),
      );
    }),
  );

  it.effect("an open page follows the report until it is ready", () =>
    Effect.gen(function* () {
      const { client, reportId } = yield* adaRequests("followed");
      const seen = yield* client.ReportStatus.watch(reportId).pipe(
        Stream.map(({ state }) => state?.status),
        Stream.takeUntil((status) => status === "ready"),
        Stream.runCollect,
        Effect.forkChild({ startImmediately: true }),
      );
      const reports = yield* ReportRequest;
      const result = ReportResult.cases.Ready.make({});
      yield* reports
        .send(RecordReportResult.make({ reportId, result }))
        .pipe(Effect.provideService(CurrentActor, System.make({})));
      const statuses = yield* Fiber.join(seen);
      assert.strictEqual(statuses.at(-1), "ready");
    }),
  );
});
