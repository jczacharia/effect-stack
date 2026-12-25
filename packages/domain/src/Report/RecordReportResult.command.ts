import * as Domain from "@alchemy.run/domain";
import * as Schema from "effect/Schema";
import { Forbidden } from "../Identity/Forbidden.rejection.ts";
import { Session } from "../Identity/Session.middleware.ts";
import { ReportRequestId } from "./ReportRequest.id.ts";

/** How the vendor's work ended. */
export const ReportResult = Schema.TaggedUnion({
  Ready: {},
  Failed: { reason: Schema.String },
});
export type ReportResult = typeof ReportResult.Type;

export class ReportReady extends Domain.Event("ReportReady") {}

export class ReportFailed extends Domain.Event("ReportFailed", { reason: Schema.String }) {}

/** Nobody requested a report with this id. */
export class NotRequested extends Domain.Rejection("NotRequested") {}

/** Record how a report ended. Only the system may, so this is never in the public Api. */
export class RecordReportResult extends Domain.Command("RecordReportResult", {
  middleware: [Session],
  input: { reportId: ReportRequestId, result: ReportResult },
  events: [ReportReady, ReportFailed],
  rejects: [Forbidden, NotRequested],
}) {}
