import { PeopleUnavailable, Person } from "@app/domain/Identity/People.rpc";
import { UserId } from "@app/domain/Identity/User.id";
import type { RuntimeContext } from "alchemy";
import type { AuthContext } from "better-auth";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { roleOf } from "./roleOf.ts";

// shortcut: the page shows only these. Add pages when an app has more people.
export const MAX_PEOPLE = 200;

/** The parts of a user row we use. */
const Row = Schema.Struct({
  id: UserId,
  name: Schema.String,
  email: Schema.String,
  emailVerified: Schema.Boolean,
  banned: Schema.NullishOr(Schema.Boolean),
  createdAt: Schema.Date,
});
const decodeRows = Schema.decodeUnknownEffect(Schema.Array(Row));

/** The one Better Auth call this needs. */
interface BetterAuthUsers {
  readonly $context: Promise<{ readonly adapter: Pick<AuthContext["adapter"], "findMany"> }>;
}

/** Better Auth couldn't read its tables. For our logs; callers get `PeopleUnavailable`. */
class PeopleReadFailed extends Schema.TaggedError<
  PeopleReadFailed,
  { readonly brand: unique symbol }
>()("PeopleReadFailed", { cause: Schema.Defect() }) {}

const attempt = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: (cause) => PeopleReadFailed.make({ cause }) });

/** Everyone who has signed in, newest first. It doesn't ask who wants to know. */
export const listPeople = Effect.fn("Auth.listPeople")(
  function* (
    auth: Effect.Effect<BetterAuthUsers, never, RuntimeContext>,
    adminEmails: ReadonlyArray<string>,
  ) {
    const { $context } = yield* auth;
    const { adapter } = yield* attempt(() => $context);
    const found = yield* attempt(() =>
      adapter.findMany({
        model: "user",
        sortBy: { field: "createdAt", direction: "desc" },
        limit: MAX_PEOPLE + 1, // one more, to know whether there are others
      }),
    );
    const rows = yield* decodeRows(found);
    const people = rows.slice(0, MAX_PEOPLE).map((row) =>
      Person.make({
        id: row.id,
        name: row.name,
        email: row.email,
        role: roleOf(row, adminEmails),
        hasAccess: row.banned !== true,
        joinedAt: DateTime.fromDateUnsafe(row.createdAt),
      }),
    );
    return { people, more: rows.length > MAX_PEOPLE };
  },
  Effect.catch((error) =>
    Effect.logError("Couldn't list people", Cause.fail(error)).pipe(
      Effect.andThen(PeopleUnavailable.make()),
    ),
  ),
);
