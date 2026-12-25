import * as Domain from "@alchemy.run/domain";
import * as Effect from "effect/Effect";
import { Actor } from "../Identity/Actor.ts";
import { CurrentActor } from "../Identity/CurrentActor.context.ts";
import { RecordReportResult, ReportResult } from "./RecordReportResult.command.ts";
import { ReportRequest } from "./ReportRequest.aggregate.ts";
import { ReportVendor } from "./ReportVendor.external.ts";
import { ReportRequested } from "./RequestReport.command.ts";

/** Whenever a report is requested, ask the vendor to start on it. */
export class ReportStart extends Domain.Policy("ReportStart", {
  from: ReportRequest,
  on: [ReportRequested],
}) {}

export const ReportStartLive = ReportStart.toLayer(
  Effect.gen(function* () {
    const vendor = yield* ReportVendor;
    const reports = yield* ReportRequest;
    return Effect.fn("ReportStart.handle")(function* ({ source, event }) {
      const reportId = source.id;
      yield* vendor.start({ reportId, days: event.days }).pipe(
        Effect.catchTag("VendorRefused", ({ reason }) =>
          reports.send(
            new RecordReportResult({
              reportId,
              result: ReportResult.cases.Failed.make({ reason }),
            }),
          ),
        ),
        // Nobody is signed in here: this runs in the background, after the request was answered.
        Effect.provideService(CurrentActor, Actor.cases.System.make({})),
        // The report was just requested and the system may record results, so a refusal is a bug.
        Effect.catchTag(["Forbidden", "NotRequested"], Effect.die),
      );
    });
  }),
);
