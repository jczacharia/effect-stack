import * as Domain from "@alchemy.run/domain";
import * as Schema from "effect/Schema";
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
  Requested: { days: ReportDays },
});
export type ReportState = typeof ReportState.Type;

/** One report, from the request for it to its result. */
export class ReportRequest extends Domain.Aggregate("ReportRequest", {
  id: ReportRequestId,
  state: ReportState,
  initial: { _tag: "New" },
  commands: [RequestReport],
  // Which report a command is for.
  keyOf: (command) => command.reportId,
  // May this happen? Answers with events or a rejection, and changes nothing itself. `match` needs
  // an answer for every state, so a new state can't be forgotten here.
  decide: {
    RequestReport: (report, command) =>
      ReportState.match(report, {
        New: () => [new ReportRequested({ days: command.days })],
        Requested: () => new AlreadyRequested(),
      }),
  },
  // It happened. Returns the new state, and can't refuse.
  evolve: {
    ReportRequested: (_, event) => ReportState.cases.Requested.make({ days: event.days }),
  },
}) {}
