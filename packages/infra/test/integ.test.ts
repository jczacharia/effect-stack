import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Domain from "@alchemy.run/domain";
import * as DomainCloudflare from "@alchemy.run/domain/Cloudflare";
import * as Test from "@alchemy.run/test/Vitest";
import { ReportResult } from "@app/domain/Report/RecordReportResult.command";
import { ReportRequestId } from "@app/domain/Report/ReportRequest.id";
import { ReportsApi } from "@app/domain/ReportsApi.api";
import { AppRpcs, RPC_PATH } from "@app/domain/rpc";
import Api from "@app/server/api";
import { LOCAL_USER } from "@app/server/Auth/LocalUser";
import { assert } from "@effect/vitest";
import * as Alchemy from "alchemy";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Cookies from "effect/http/Cookies";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import * as RpcClient from "effect/rpc/RpcClient";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import * as Schedule from "effect/Schedule";
import * as Socket from "effect/socket/Socket";
import * as Stream from "effect/Stream";

const providers = Layer.mergeAll(Cloudflare.providers(), DomainCloudflare.providers());
const state = Alchemy.localState();
const { test, beforeAll, afterAll, deploy, destroy } = Test.make({ providers, state });

// Without the Website, which needs the port that `mise run dev` uses, and only passes calls on.
const Stack = Alchemy.Stack(
  "app-test",
  { providers, state },
  Effect.map(Api, ({ url }) => ({ url: url.as<string>() })),
);

/** Our clients, for someone with this cookie. */
const connect = Effect.fnUntraced(function* (url: string, cookie: string) {
  const sockets = Layer.succeed(
    Socket.WebSocketConstructor,
    // Node's WebSocket can send headers, which the browser type we compile against doesn't know.
    (address) => Reflect.construct(WebSocket, [address, { headers: { cookie } }]),
  );
  const reports = yield* ReportsApi.client.pipe(
    Effect.provide(Domain.protocolWebSocket(`${url}/api`).pipe(Layer.provide(sockets))),
  );
  const rpcs = yield* RpcClient.make(AppRpcs).pipe(
    Effect.provide(
      Test.rpcClientLayer(`${url}${RPC_PATH}`, { serialization: RpcSerialization.json }),
    ),
  );
  return { reports, rpcs };
});

const newReportId = Effect.sync(() => ReportRequestId.make(SecureRandom.uuidV4Unsafe()));

const app = beforeAll(
  Effect.gen(function* () {
    const { url } = yield* deploy(Stack);
    const { email, password } = LOCAL_USER;
    const signedIn = yield* HttpClient.execute(
      HttpClientRequest.post(`${url}/api/auth/sign-in/email`).pipe(
        HttpClientRequest.setHeader("origin", url), // a browser sends it; without it, refused
        HttpClientRequest.bodyJsonUnsafe({ email, password }),
      ),
    ).pipe(Effect.flatMap(HttpClientResponse.filterStatusOk));
    const cookie = Cookies.toCookieHeader(signedIn.cookies);
    const { reports, rpcs } = yield* connect(url, cookie);
    // Locally, a view gets ready at the first request, and refuses reads until then. On Cloudflare
    // the deploy waits for that.
    const reportId = yield* newReportId;
    yield* reports.RequestReport({ reportId, days: 90 }).pipe(RpcClient.withHeaders({ cookie }));
    yield* reports.ReportStatus.get(reportId).pipe(
      Effect.retry({ schedule: Schedule.spaced("100 millis"), times: 50 }),
      RpcClient.withHeaders({ cookie }),
    );
    return { cookie, reports, rpcs };
  }),
);
afterAll(destroy(Stack));

test(
  "without a session, a report can't be read",
  Effect.gen(function* () {
    const { reports } = yield* app;
    const refused = yield* Effect.flip(reports.ReportStatus.get(yield* newReportId));
    assert.propertyVal(refused, "_tag", "Unauthorized");
  }),
);

test(
  "a report becomes ready on an open page",
  Effect.gen(function* () {
    const { cookie, reports, rpcs } = yield* app;
    const reportId = yield* newReportId;
    const seen = yield* Effect.gen(function* () {
      yield* reports.RequestReport({ reportId, days: 90 }, { consistency: "strong" });
      return yield* reports.ReportStatus.watch(reportId).pipe(
        Stream.map(({ state }) => state?.status),
        // Only once the open page shows the request does the vendor answer.
        Stream.tap((status) =>
          status === "requested"
            ? rpcs.SimulateWebhook({ reportId, result: ReportResult.cases.Ready.make({}) })
            : Effect.void,
        ),
        Stream.takeUntil((status) => status === "ready"),
        Stream.runCollect,
      );
    }).pipe(RpcClient.withHeaders({ cookie }));
    assert.deepStrictEqual(seen, ["requested", "ready"]);
  }),
);
