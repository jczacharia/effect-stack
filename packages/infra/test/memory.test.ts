import { LOCAL_USER } from "@app/server/Auth/LocalUser";
import { assert, it } from "@effect/vitest";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as Layer from "effect/Layer";
import { App, connect, logIn } from "./App.ts";
import { memoryApp } from "./memoryApp.ts";
import { newReportId, reportsSuite } from "./reports.suite.ts";

reportsSuite((name, body) => it.live(name, () => body.pipe(Effect.provide(memoryApp()))));

// `memoryServer` ends in `Layer.fresh`, so each build is a new app, even inside another's body.
const newApp = Layer.build(memoryApp()).pipe(Effect.map(Context.get(App)));

it.live("a report requested in one app can be requested again in another", () =>
  Effect.gen(function* () {
    const first = yield* App;
    // Built inside a body that already has an app, which is where layers would be shared.
    const second = yield* newApp;
    assert.notStrictEqual(first.url, second.url);

    const reportId = yield* newReportId;
    yield* first.owner.reports.RequestReport({ reportId, days: 90 });
    // A shared report store would refuse this as already requested.
    yield* second.owner.reports.RequestReport({ reportId, days: 90 });
  }).pipe(Effect.provide(memoryApp())),
);

it.live("a session from one app means nothing in another", () =>
  Effect.gen(function* () {
    const first = yield* newApp;
    const second = yield* newApp;
    const { cookie } = yield* logIn(first.url, LOCAL_USER);
    const atHome = yield* connect(first.url, { cookie, origin: first.url });
    const elsewhere = yield* connect(second.url, { cookie, origin: second.url });

    const reportId = yield* newReportId;
    yield* atHome.reports.RequestReport({ reportId, days: 90 }, { consistency: "strong" });
    yield* atHome.reports.ReportStatus.get(reportId);
    const refused = yield* Effect.flip(elsewhere.reports.ReportStatus.get(reportId));
    assert.propertyVal(refused, "_tag", "Unauthorized");
  }).pipe(Effect.provide(FetchHttpClient.layer)),
);
