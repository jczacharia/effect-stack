import * as Domain from "@alchemy.run/domain";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { Forbidden } from "../Identity/Forbidden.rejection.ts";
import { Action, authorize } from "../Identity/Permissions.ts";
import { Session } from "../Identity/Session.middleware.ts";
import { UserId } from "../Identity/User.id.ts";
import { ReportRequest } from "./ReportRequest.aggregate.ts";
import { ReportRequestId } from "./ReportRequest.id.ts";
import { ReportProgress } from "./ReportStatus.view.ts";
import { ReportDays } from "./RequestReport.command.ts";

export const ReportSummary = Schema.Struct({
  reportId: ReportRequestId,
  days: ReportDays,
  status: ReportProgress,
  requestedAt: Schema.DateTimeUtcFromMillis,
});
export type ReportSummary = typeof ReportSummary.Type;

// shortcut: older reports leave the list, though their pages stay. Use a Projection and a Query,
// which has pages, when people need more.
export const MAX_LISTED_REPORTS = 100;

/** Someone's reports, newest first. The list updates by itself while the page is open. */
export class ReportList extends Domain.View("ReportList", {
  from: [ReportRequest],
  key: UserId, // one list per person
  keyOf: {
    ReportRequested: ({ event }) => event.ownerId,
    ReportReady: ({ event }) => event.ownerId,
    ReportFailed: ({ event }) => event.ownerId,
  },
  middleware: [Session],
  rejects: [Forbidden],
  state: Schema.Struct({ reports: Schema.Array(ReportSummary) }),
  initial: { reports: [] },
  evolve: {
    ReportRequested: ({ reports }, { days }, { source, at }) => {
      const added = { reportId: source.id, days, status: "requested" as const, requestedAt: at };
      return { reports: [added, ...reports].slice(0, MAX_LISTED_REPORTS) };
    },
    ReportReady: ({ reports }, _, { source }) => ({
      reports: withStatus(reports, source.id, "ready"),
    }),
    ReportFailed: ({ reports }, _, { source }) => ({
      reports: withStatus(reports, source.id, "failed"),
    }),
  },
}) {}

const withStatus = (
  reports: ReadonlyArray<ReportSummary>,
  reportId: ReportRequestId,
  status: ReportProgress,
) => reports.map((report) => (report.reportId === reportId ? { ...report, status } : report));

/** A list is as private as the reports in it. */
export const ReportListLive = ReportList.toLayer(
  Effect.succeed(
    Effect.fnUntraced(function* ({ key }) {
      yield* authorize(Action.cases.ReadReport.make({ ownerId: key }));
    }),
  ),
);
