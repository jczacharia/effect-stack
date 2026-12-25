import * as Domain from "@alchemy.run/domain";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { Actor } from "../Identity/Actor.ts";
import { CurrentActor } from "../Identity/CurrentActor.context.ts";
import { Forbidden } from "../Identity/Forbidden.rejection.ts";
import { UserId } from "../Identity/User.id.ts";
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
    RequestReport: Effect.fn("ReportRequest.RequestReport")(function* (report, command) {
      const requestedBy = yield* CurrentActor;
      const ownerId = yield* Actor.match(requestedBy, {
        User: ({ userId }) => Effect.succeed(userId),
        Agent: ({ userId }) => Effect.succeed(userId),
        System: () => new Forbidden(),
      });
      return yield* ReportState.match(report, {
        New: () =>
          Effect.succeed([new ReportRequested({ days: command.days, ownerId, requestedBy })]),
        Requested: () => new AlreadyRequested(),
      });
    }),
  },
  // It happened. Returns the new state, and can't refuse.
  evolve: {
    ReportRequested: (_, event) =>
      ReportState.cases.Requested.make({ days: event.days, ownerId: event.ownerId }),
  },
}) {}
