import { RequestBounds } from "@app/domain/api";
import { PEOPLE_PATH, PeopleRpcs } from "@app/domain/Identity/People.rpc";
import { Action, authorize, personBehind } from "@app/domain/Identity/Permissions";
import { Session } from "@app/domain/Identity/Session.middleware";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as Layer from "effect/Layer";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import * as RpcServer from "effect/rpc/RpcServer";
import { Auth } from "./Auth.ts";

const Handlers = PeopleRpcs.toLayer(
  Effect.gen(function* () {
    const auth = yield* Auth;
    return {
      RemoveAccess: Effect.fnUntraced(function* ({ userId }) {
        const actor = yield* authorize(Action.cases.RemoveAccess.make({ userId }));
        yield* auth.removeAccess(userId);
        const removedBy = yield* personBehind(actor);
        yield* Effect.logInfo("Removed someone's access").pipe(
          Effect.annotateLogs({ "user.id": userId, "removed_by.id": removedBy }),
        );
      }),
    };
  }),
);

/**
 * Serves `PeopleRpcs`. Like the RPC route in `packages/domain`, it builds a server per request.
 * `Auth` and `Session` are taken once, when the Worker starts.
 */
export const peopleRoutes = Effect.gen(function* () {
  const auth = yield* Auth;
  const session = yield* Session;
  return HttpRouter.add(
    "POST",
    PEOPLE_PATH,
    PeopleRpcs.pipe(
      RpcServer.toHttpEffect,
      Effect.flatten,
      Effect.scoped,
      Effect.provide(Layer.merge(Handlers, RpcSerialization.layerJson)),
      Effect.provideService(Auth, auth),
      Effect.provideService(Session, session),
    ),
  );
}).pipe(Layer.unwrap, Layer.provide(RequestBounds.layer));
