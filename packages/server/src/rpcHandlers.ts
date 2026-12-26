import { Action, authorize, personBehind } from "@app/domain/Identity/Permissions";
import { ReportRequest } from "@app/domain/Report/ReportRequest.aggregate";
import { ReportState } from "@app/domain/Report/ReportRequest.aggregate";
import { AppRpcs } from "@app/domain/rpc";
import { RuntimeContext } from "alchemy";
import * as Effect from "effect/Effect";
import { Auth } from "./Auth/Auth.ts";
import { SimulatedWebhooks } from "./Webhooks/SimulatedWebhooks.ts";

/** Who owns a report, or null when nobody asked for it. */
const ownerOf = ReportState.match({
  New: () => null,
  Requested: ({ ownerId }) => ownerId,
  Ready: ({ ownerId }) => ownerId,
  Failed: ({ ownerId }) => ownerId,
});

/** The code behind `AppRpcs`. Each call asks `authorize` before it does anything. */
export const RpcHandlers = AppRpcs.toLayer(
  Effect.gen(function* () {
    const auth = yield* Auth;
    const reports = yield* ReportRequest;
    const simulated = yield* SimulatedWebhooks;
    return {
      ListPeople: Effect.fnUntraced(function* () {
        yield* authorize(Action.cases.ListPeople.make({}));
        return yield* auth.listPeople;
      }),
      RemoveAccess: Effect.fnUntraced(function* ({ userId }) {
        const actor = yield* authorize(Action.cases.RemoveAccess.make({ userId }));
        yield* auth.removeAccess(userId);
        const removedBy = yield* personBehind(actor);
        yield* Effect.logInfo("Removed someone's access").pipe(
          Effect.annotateLogs({ "user.id": userId, "removed_by.id": removedBy }),
        );
      }),
      SimulateWebhook: Effect.fnUntraced(function* ({ reportId, result }) {
        const report = yield* reports
          .get(ReportRequest.ref(reportId))
          .pipe(Effect.provide(RuntimeContext.phantom));
        yield* authorize(Action.cases.SimulateWebhook.make({ ownerId: ownerOf(report) }));
        yield* simulated.send({ reportId, result });
      }),
    };
  }),
);
