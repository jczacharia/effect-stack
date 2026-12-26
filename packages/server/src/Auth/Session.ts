import * as Domain from "@alchemy.run/domain";
import { Actor } from "@app/domain/Identity/Actor";
import { CurrentActor } from "@app/domain/Identity/CurrentActor.context";
import { Session, Unauthorized } from "@app/domain/Identity/Session.middleware";
import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import type * as HttpHeaders from "effect/http/Headers";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import { Auth } from "./Auth.ts";

/** How long an open page may go on before we ask again who is watching. */
const TRUSTED_FOR = Duration.minutes(1);

/** The key in `Authorization: Bearer <key>`. */
const BEARER = /^Bearer +(\S+)$/i;

/**
 * Runs before every call to the Reports Api: turns an API key or the session cookie into an actor,
 * or refuses.
 */
export const SessionLive = Layer.effect(
  Session,
  Effect.gen(function* () {
    const auth = yield* Auth;

    const personBehindCookie = (headers: HttpHeaders.Headers) =>
      auth
        .session(new Headers(Object.entries(headers)), { renew: false })
        .pipe(
          Effect.map(({ signedIn }) =>
            Option.map(signedIn, ({ userId, role }) => Actor.cases.User.make({ userId, role })),
          ),
        );

    const agentBehindKey = (authorization: string) =>
      Option.fromNullishOr(BEARER.exec(authorization)?.[1]).pipe(
        Option.match({
          onNone: () => Effect.succeedNone,
          onSome: (key) => auth.agent(Redacted.make(key)),
        }),
      );

    return Effect.fnUntraced(function* (effect, { headers }) {
      // A bad key is refused, even with a good cookie. Otherwise a script would act as the person
      // whose browser it runs in, without anyone noticing.
      const found = yield* Option.match(Option.fromUndefinedOr(headers["authorization"]), {
        onNone: () => personBehindCookie(headers),
        onSome: agentBehindKey,
      });
      if (Option.isNone(found)) return yield* Unauthorized.make();
      // An open page is closed then. It connects again, and comes back here.
      const now = yield* Clock.currentTimeMillis;
      yield* Domain.setExpiry(now + Duration.toMillis(TRUSTED_FOR));
      return yield* Effect.provideService(effect, CurrentActor, found.value);
    });
  }),
);
