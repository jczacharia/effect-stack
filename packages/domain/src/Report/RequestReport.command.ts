import * as Domain from "@alchemy.run/domain";
import * as Schema from "effect/Schema";
import { Actor } from "../Identity/Actor.ts";
import { Forbidden } from "../Identity/Forbidden.rejection.ts";
import { Session } from "../Identity/Session.middleware.ts";
import { UserId } from "../Identity/User.id.ts";
import { ReportRequestId } from "./ReportRequest.id.ts";

/** How many days of history a report covers: 1 to 730. */
export const ReportDays = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 730 }));
export type ReportDays = typeof ReportDays.Type;

/** Someone asked for a report. */
export class ReportRequested extends Domain.Event("ReportRequested", {
  days: ReportDays,
  ownerId: UserId,
  /** Who asked, which may be an agent acting for the owner. */
  requestedBy: Actor,
}) {}

/** A report with this id was already requested. */
export class AlreadyRequested extends Domain.Rejection("AlreadyRequested") {}

/** Ask for a report. The caller picks the id, so asking again can't create a second one. */
export class RequestReport extends Domain.Command("RequestReport", {
  middleware: [Session],
  input: { reportId: ReportRequestId, days: ReportDays },
  events: [ReportRequested],
  rejects: [Forbidden, AlreadyRequested],
}) {}
