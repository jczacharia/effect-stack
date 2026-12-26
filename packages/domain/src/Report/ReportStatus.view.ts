import * as Domain from "@alchemy.run/domain";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { Forbidden } from "../Identity/Forbidden.rejection.ts";
import { Action, authorize } from "../Identity/Permissions.ts";
import { Session } from "../Identity/Session.middleware.ts";
import { UserId } from "../Identity/User.id.ts";
import { ReportRequest } from "./ReportRequest.aggregate.ts";
import { ReportDays } from "./RequestReport.command.ts";

export const ReportProgress = Schema.Literals(["requested", "ready", "failed"]);
export type ReportProgress = typeof ReportProgress.Type;

/** What a report's page shows. It updates by itself while the page is open. */
export class ReportStatus extends Domain.View("ReportStatus", {
  from: [ReportRequest],
  key: ReportRequest, // one status per report
  middleware: [Session],
  rejects: [Forbidden],
  state: Schema.Struct({
    ownerId: Schema.NullOr(UserId),
    days: Schema.NullOr(ReportDays),
    status: ReportProgress,
    reason: Schema.NullOr(Schema.String), // why it failed
  }),
  initial: { ownerId: null, days: null, status: "requested", reason: null },
  evolve: {
    ReportRequested: (view, event) => ({
      ...view,
      ownerId: event.ownerId,
      days: event.days,
    }),
    ReportReady: (view) => ({ ...view, status: "ready" as const }),
    ReportFailed: (view, event) => ({
      ...view,
      status: "failed" as const,
      reason: event.reason,
    }),
  },
}) {}

/** Who may see it. This runs when a page opens, and again before every update is sent to it. */
export const ReportStatusLive = ReportStatus.toLayer(
  Effect.succeed(
    Effect.fnUntraced(function* (_request, view) {
      const ownerId = view?.ownerId ?? null;
      yield* authorize(Action.cases.ReadReport.make({ ownerId }));
    }),
  ),
);
