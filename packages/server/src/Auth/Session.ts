import * as Domain from "@alchemy.run/domain";
import { Actor } from "@app/domain/Identity/Actor";
import { CurrentActor } from "@app/domain/Identity/CurrentActor.context";
import { Session, Unauthorized } from "@app/domain/Identity/Session.middleware";
import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { Auth } from "./Auth.ts";

/** How long an open page may go on before we ask again who is watching. */
const TRUSTED_FOR = Duration.minutes(1);

/** Runs before every call to the Reports Api: turns the session cookie into an actor, or refuses. */
export const SessionLive = Layer.effect(
  Session,
  Effect.gen(function* () {
    const auth = yield* Auth;
    return Effect.fnUntraced(function* (effect, { headers }) {
      const { signedIn } = yield* auth.session(new Headers(Object.entries(headers)), {
        renew: false,
      });
      if (Option.isNone(signedIn)) return yield* Unauthorized.make();
      const { userId, role } = signedIn.value;
      // An open page is closed then. It connects again, and comes back here.
      const now = yield* Clock.currentTimeMillis;
      yield* Domain.setExpiry(now + Duration.toMillis(TRUSTED_FOR));
      return yield* Effect.provideService(
        effect,
        CurrentActor,
        Actor.cases.User.make({ userId, role }),
      );
    });
  }),
);
