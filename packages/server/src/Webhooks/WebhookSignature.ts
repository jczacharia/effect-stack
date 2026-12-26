import * as Clock from "effect/Clock";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as Jwk from "effect/jose/Jwk";
import * as Jwt from "effect/jose/Jwt";
import type * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

/** A webhook as it arrived. Check the signature before you read the body. */
export interface SignedWebhook {
  /** A signed token (a JWT) about the body, from the `vendor-verification` header. */
  readonly signature: string;
  /** The exact bytes that were signed. */
  readonly body: Uint8Array;
}

/** What the token says: when it was signed, and the SHA-256 of the body, in hex. */
export const WebhookClaims = Schema.Struct({
  iat: Schema.Int,
  request_body_sha256: Schema.String,
});

/** Which key signed. A vendor can then add a new key before it drops the old one. */
export const SIMULATED_KEY_ID = "simulated-vendor";

/** Signs a body the way Plaid does: an ES256 token that names the key and holds the body's hash. */
export const signWebhook = Effect.fnUntraced(function* (
  privateKey: Redacted.Redacted<string>,
  body: Uint8Array,
) {
  const digest = yield* Digest.Digest;
  const key = yield* Jwk.importPkcs8(privateKey, "ES256", { kid: SIMULATED_KEY_ID });
  const now = yield* Clock.currentTimeMillis;
  return yield* Jwt.sign(
    WebhookClaims,
    {
      iat: Math.floor(now / 1000),
      request_body_sha256: yield* digest.digestHex(Digest.sha256, body),
    },
    key,
  );
});
