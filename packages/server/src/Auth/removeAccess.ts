import { NoSuchPerson, PeopleUnavailable } from "@app/domain/Identity/People.rpc";
import type { UserId } from "@app/domain/Identity/User.id";
import { API_KEY_TABLE_NAME } from "@better-auth/api-key";
import type { RuntimeContext } from "alchemy";
import type { AuthContext } from "better-auth";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";

/** The Better Auth calls this needs. */
interface BetterAuthTables {
  readonly $context: Promise<{
    readonly adapter: Pick<AuthContext["adapter"], "deleteMany">;
    readonly internalAdapter: Pick<
      AuthContext["internalAdapter"],
      "findUserById" | "updateUser" | "deleteUserSessions"
    >;
  }>;
}

/** The database refused something partway. For our logs; callers get `PeopleUnavailable`. */
class RemovalFailed extends Schema.TaggedError<RemovalFailed, { readonly brand: unique symbol }>()(
  "RemovalFailed",
  { cause: Schema.Defect() },
) {}

const attempt = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: (cause) => RemovalFailed.make({ cause }) });

/**
 * Ends someone's access. It doesn't ask who wants that; `peopleRoutes.ts` does.
 *
 * The ban comes first, because it alone refuses their sessions, their keys and a new sign-in. If a
 * later part fails, they are still locked out, and running this again deletes the rest.
 */
export const removeAccess = Effect.fn("Auth.removeAccess")(
  function* (auth: Effect.Effect<BetterAuthTables, never, RuntimeContext>, userId: UserId) {
    const { $context } = yield* auth;
    const { adapter, internalAdapter } = yield* attempt(() => $context);
    const person = yield* attempt(() => internalAdapter.findUserById(userId));
    if (Predicate.isNullish(person)) return yield* NoSuchPerson.make();
    yield* attempt(() => internalAdapter.updateUser(userId, { banned: true, banExpires: null }));
    yield* attempt(() => internalAdapter.deleteUserSessions(userId));
    yield* attempt(() =>
      adapter.deleteMany({
        model: API_KEY_TABLE_NAME,
        where: [{ field: "referenceId", value: userId }],
      }),
    );
  },
  Effect.catchTag("RemovalFailed", (error) =>
    Effect.logError("Couldn't finish removing someone's access", Cause.fail(error)).pipe(
      Effect.andThen(PeopleUnavailable.make()),
    ),
  ),
);
