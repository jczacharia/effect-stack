import * as Cloudflare from "@alchemy.run/cloudflare";
import * as DomainCloudflare from "@alchemy.run/domain/Cloudflare";
import * as Test from "@alchemy.run/test/Vitest";
import Api from "@app/server/api";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schedule from "effect/Schedule";
import { App, openApp } from "./App.ts";
import { newReportId, reportsSuite } from "./reports.suite.ts";

const providers = Layer.mergeAll(Cloudflare.providers(), DomainCloudflare.providers());
const state = Alchemy.localState();
const { test, beforeAll, afterAll, deploy, destroy } = Test.make({ providers, state });

// Without the Website, which needs the port that `mise run dev` uses, and only passes calls on.
const Stack = Alchemy.Stack(
  "app-test",
  { providers, state },
  Effect.map(Api, ({ url }) => ({ url: url.as<string>() })),
);

const app = beforeAll(
  Effect.gen(function* () {
    const { url } = yield* deploy(Stack);
    const opened = yield* openApp(url);
    const { reports } = opened.owner;
    // Locally, a view gets ready at the first request, and refuses reads until then. On Cloudflare
    // the deploy waits for that.
    const reportId = yield* newReportId;
    yield* reports.RequestReport({ reportId, days: 90 });
    yield* reports.ReportStatus.get(reportId).pipe(
      Effect.retry({ schedule: Schedule.spaced("100 millis"), times: 50 }),
    );
    return opened;
  }),
);
afterAll(destroy(Stack));

reportsSuite((name, body) =>
  test(name, body.pipe(Effect.provideServiceEffect(App, app), Effect.scoped)),
);
