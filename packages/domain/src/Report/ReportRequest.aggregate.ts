import * as Domain from "@alchemy.run/domain";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { Action, authorize, personBehind } from "../Identity/Permissions.ts";
import { UserId } from "../Identity/User.id.ts";
import {
  NotRequested,
  RecordReportResult,
  ReportFailed,
  ReportReady,
  ReportResult,
} from "./RecordReportResult.command.ts";
import { ReportRequestId } from "./ReportRequest.id.ts";
import {
  AlreadyRequested,
  ReportDays,
  ReportRequested,
  RequestReport,
} from "./RequestReport.command.ts";

/** Where a report is. `New` means nobody has asked for it yet. */
export const ReportState = Schema.TaggedUnion({
  New: {},
  Requested: { days: ReportDays, ownerId: UserId },
  Ready: { ownerId: UserId },
  Failed: { ownerId: UserId, reason: Schema.String },
});
export type ReportState = typeof ReportState.Type;

/** One report, from the request for it to its result. */
export class ReportRequest extends Domain.Aggregate("ReportRequest", {
  id: ReportRequestId,
  state: ReportState,
  initial: { _tag: "New" },
  commands: [RequestReport, RecordReportResult],
  // Which report a command is for.
  keyOf: (command) => command.reportId,
  // May this happen? Answers with events or a rejection, and changes nothing itself. `match` needs
  // an answer for every state, so a new state can't be forgotten here.
  decide: {
    RequestReport: Effect.fnUntraced(function* (report, command) {
      const requestedBy = yield* authorize(Action.cases.RequestReport.make({}));
      const ownerId = yield* personBehind(requestedBy);
      return yield* ReportState.match(report, {
        New: () =>
          Effect.succeed([ReportRequested.make({ days: command.days, ownerId, requestedBy })]),
        Requested: () => AlreadyRequested.make(),
        Ready: () => AlreadyRequested.make(),
        Failed: () => AlreadyRequested.make(),
      });
    }),
    RecordReportResult: Effect.fnUntraced(function* (report, command) {
      yield* authorize(Action.cases.RecordReportResult.make({}));
      return yield* ReportState.match(report, {
        New: () => NotRequested.make(),
        Requested: ({ ownerId }) =>
          Effect.succeed(
            ReportResult.match(command.result, {
              Ready: () => [ReportReady.make({ ownerId })],
              Failed: ({ reason }) => [ReportFailed.make({ ownerId, reason })],
            }),
          ),
        // No events: the first result stands, and hearing it twice is fine.
        Ready: () => Effect.succeed([]),
        Failed: () => Effect.succeed([]),
      });
    }),
  },
  // It happened. Returns the new state, and can't refuse.
  evolve: {
    ReportRequested: (_, event) =>
      ReportState.cases.Requested.make({ days: event.days, ownerId: event.ownerId }),
    // Only a requested report has a result. Any other state stays as it is.
    ReportReady: (report) =>
      ReportState.guards.Requested(report)
        ? ReportState.cases.Ready.make({ ownerId: report.ownerId })
        : report,
    ReportFailed: (report, event) =>
      ReportState.guards.Requested(report)
        ? ReportState.cases.Failed.make({ ownerId: report.ownerId, reason: event.reason })
        : report,
  },
}) {}
