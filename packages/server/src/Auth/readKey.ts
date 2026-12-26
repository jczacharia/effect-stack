import { Actor } from "@app/domain/Identity/Actor";
import { ApiKeyId } from "@app/domain/Identity/ApiKey.id";
import { SessionUnavailable } from "@app/domain/Identity/Session.middleware";
import { UserId } from "@app/domain/Identity/User.id";
import { API_KEY_TABLE_NAME, defaultKeyHasher } from "@better-auth/api-key";
import type { RuntimeContext } from "alchemy";
import type { AuthContext } from "better-auth";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

/** The parts of Better Auth's answers we use. */
const Verified = Schema.Struct({
  key: Schema.NullOr(Schema.Struct({ id: ApiKeyId, referenceId: UserId })),
});
const Owner = Schema.NullOr(Schema.Struct({ banned: Schema.NullOr(Schema.Boolean) }));
const decodeVerified = Schema.decodeUnknownEffect(Verified);
const decodeOwner = Schema.decodeUnknownEffect(Owner);

/** The Better Auth calls this needs. */
interface BetterAuthKeys {
  readonly $context: Promise<{
    readonly adapter: Pick<AuthContext["adapter"], "findOne">;
    readonly internalAdapter: Pick<AuthContext["internalAdapter"], "findUserById">;
  }>;
  readonly api: {
    readonly verifyApiKey: (request: {
      readonly body: { readonly key: string };
    }) => Promise<unknown>;
  };
}

/** Better Auth couldn't read its tables. For our logs; callers get `SessionUnavailable`. */
class KeyReadFailed extends Schema.TaggedError<KeyReadFailed, { readonly brand: unique symbol }>()(
  "KeyReadFailed",
  { cause: Schema.Defect() },
) {}

const attempt = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: (cause) => KeyReadFailed.make({ cause }) });

/**
 * The agent behind an API key. None when the key is unknown, expired or disabled, or when its owner
 * is banned or gone.
 */
export const readKey = Effect.fn("Auth.readKey")(
  function* (auth: Effect.Effect<BetterAuthKeys, never, RuntimeContext>, key: Redacted.Redacted) {
    const { $context, api } = yield* auth;
    const { adapter, internalAdapter } = yield* attempt(() => $context);
    const secret = Redacted.value(key);
    // `verifyApiKey` calls a key bad when the database is down, and logs an error for each unknown
    // key. Looking the key up first avoids both.
    const hash = yield* attempt(() => defaultKeyHasher(secret));
    const known = yield* attempt(() =>
      adapter.findOne({ model: API_KEY_TABLE_NAME, where: [{ field: "key", value: hash }] }),
    );
    if (Predicate.isNull(known)) return Option.none();
    const answer = yield* attempt(() => api.verifyApiKey({ body: { key: secret } }));
    const verified = yield* decodeVerified(answer);
    if (Predicate.isNull(verified.key)) return Option.none();
    const { id: keyId, referenceId: userId } = verified.key;
    const user = yield* attempt(() => internalAdapter.findUserById(userId));
    const owner = yield* decodeOwner(user);
    if (Predicate.isNull(owner) || owner.banned) return Option.none();
    return Option.some(Actor.cases.Agent.make({ userId, keyId }));
  },
  Effect.catch((error) =>
    Effect.logError("Couldn't read an API key", Cause.fail(error)).pipe(
      Effect.andThen(SessionUnavailable.make()),
    ),
  ),
);
