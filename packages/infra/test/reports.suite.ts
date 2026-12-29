import { ReportResult } from "@app/domain/Report/RecordReportResult.command";
import { ReportRequestId } from "@app/domain/Report/ReportRequest.id";
import { assert } from "@effect/vitest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { App, type AppTest, connect } from "./App.ts";

export const newReportId = Effect.sync(() => ReportRequestId.make(SecureRandom.uuidV4Unsafe()));

/** What any running app must do with reports. */
export const reportsSuite = (test: AppTest) => {
  test(
    "without a session, a report can't be read",
    Effect.gen(function* () {
      const { url } = yield* App;
      const { reports } = yield* connect(url, {});
      const refused = yield* Effect.flip(reports.ReportStatus.get(yield* newReportId));
      assert.propertyVal(refused, "_tag", "Unauthorized");
    }),
  );

  test(
    "a report becomes ready on an open page",
    Effect.gen(function* () {
      const { reports, rpcs } = (yield* App).owner;
      const reportId = yield* newReportId;
      yield* reports.RequestReport({ reportId, days: 90 }, { consistency: "strong" });
      const seen = yield* reports.ReportStatus.watch(reportId).pipe(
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
      assert.deepStrictEqual(seen, ["requested", "ready"]);
    }),
  );
};
