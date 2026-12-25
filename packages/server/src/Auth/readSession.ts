import type { Role } from "@app/domain/Identity/Actor";
import { SessionUnavailable } from "@app/domain/Identity/Session.middleware";
import { UserId } from "@app/domain/Identity/User.id";
import type { RuntimeContext } from "alchemy";
import * as Array from "effect/Array";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Cookies from "effect/http/Cookies";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

/** The parts of Better Auth's answer we use. */
const StoredSession = Schema.Struct({
  user: Schema.Struct({
    id: UserId,
    name: Schema.String,
    email: Schema.String,
    emailVerified: Schema.Boolean,
    banned: Schema.NullOr(Schema.Boolean),
  }),
});
const decodeSession = Schema.decodeUnknownEffect(Schema.NullOr(StoredSession));

/** The one Better Auth call this needs. */
interface BetterAuthSessions {
  readonly api: {
    readonly getSession: (request: {
      readonly headers: Headers;
      readonly query: { readonly disableRefresh: boolean };
      readonly returnHeaders: true;
    }) => Promise<{ readonly headers: Headers; readonly response: unknown }>;
  };
}

/** Better Auth couldn't read its tables. For our logs; callers get `SessionUnavailable`. */
class SessionReadFailed extends Schema.TaggedError<
  SessionReadFailed,
  { readonly brand: unique symbol }
>()("SessionReadFailed", { cause: Schema.Defect() }) {}

/** Someone signed in. */
export interface SignedIn {
  readonly userId: UserId;
  readonly name: string;
  readonly role: Role;
}

export interface SessionAnswer {
  /** None without a session, with one that ended, and for a banned user. */
  readonly signedIn: Option.Option<SignedIn>;
  /** For the browser to keep. Only set when `renew` was asked for. */
  readonly cookies: Cookies.Cookies;
}

/**
 * Reads the session behind a request's cookie, from the database every time.
 *
 * Better Auth renews a session that is over a day old, and its cookie with it. Ask for `renew` only
 * where the answer's cookies reach the browser. Elsewhere the cookie would stay old, and no later
 * request would renew it, because the session itself looks fresh.
 */
export const readSession = Effect.fn("Auth.readSession")(
  function* (
    auth: Effect.Effect<BetterAuthSessions, never, RuntimeContext>,
    adminEmails: ReadonlyArray<string>,
    headers: Headers,
    options: { readonly renew: boolean },
  ) {
    const { api } = yield* auth;
    const query = { disableRefresh: !options.renew };
    const answer = yield* Effect.tryPromise({
      try: () => api.getSession({ headers, query, returnHeaders: true }),
      catch: (cause) => SessionReadFailed.make({ cause }),
    });
    const stored = yield* decodeSession(answer.response);
    return {
      signedIn: Option.fromNullOr(stored).pipe(
        Option.filter(({ user }) => !user.banned),
        Option.map(({ user }) => ({
          userId: user.id,
          name: user.name,
          role:
            user.emailVerified && Array.contains(adminEmails, user.email.toLowerCase())
              ? ("admin" as const)
              : ("member" as const),
        })),
      ),
      cookies: Cookies.fromSetCookie(answer.headers.getSetCookie()),
    } satisfies SessionAnswer;
  },
  Effect.catch((error) =>
    Effect.logError("Couldn't read a session", Cause.fail(error)).pipe(
      Effect.andThen(SessionUnavailable.make()),
    ),
  ),
);
