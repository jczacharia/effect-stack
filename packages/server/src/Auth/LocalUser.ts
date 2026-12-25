import type { AuthContext } from "better-auth";
import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";

/**
 * Who you sign in as under `alchemy dev`. The password is public, so this account must never exist
 * anywhere else: `AuthConfig.ts` turns it on, and only for `alchemy dev`.
 */
export const LOCAL_USER = {
  email: "dev@example.com",
  password: "local-dev-password",
  name: "Local developer",
};

/** The database refused something while we made the local account. */
export class LocalUserFailed extends Schema.TaggedError<
  LocalUserFailed,
  { readonly brand: unique symbol }
>()("LocalUserFailed", { cause: Schema.Defect() }) {}

const attempt = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: (cause) => LocalUserFailed.make({ cause }) });

/** Creates the local account, or whatever part of it is missing. */
export const ensureLocalUser = Effect.fn("Auth.ensureLocalUser")(function* (
  context: Promise<{
    readonly adapter: Pick<AuthContext["adapter"], "create">;
    readonly internalAdapter: AuthContext["internalAdapter"];
    readonly password: Pick<AuthContext["password"], "hash">;
  }>,
) {
  const { email, password, name } = LOCAL_USER;
  const { adapter, internalAdapter: users, password: passwords } = yield* attempt(() => context);
  const found = yield* attempt(() => users.findUserByEmail(email));
  // Straight into the table: nobody can sign up, and `googleSignIn.ts` refuses every user who
  // doesn't come from Google.
  const user =
    found?.user ??
    (yield* attempt(() =>
      adapter.create({ model: "user", data: { email, name, emailVerified: true } }),
    ));
  const existing = yield* attempt(() => users.findCredentialAccount(user.id));
  if (Predicate.isNotNull(existing)) return;
  const hash = yield* attempt(() => passwords.hash(password));
  yield* attempt(() =>
    users.linkAccount({
      userId: user.id,
      providerId: "credential",
      accountId: user.id,
      password: hash,
    }),
  );
});
