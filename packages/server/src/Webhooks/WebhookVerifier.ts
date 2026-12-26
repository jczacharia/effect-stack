import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as Mac from "effect/crypto/Mac";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Signature from "effect/crypto/Signature";
import * as Effect from "effect/Effect";
import * as Jwk from "effect/jose/Jwk";
import * as Jwks from "effect/jose/Jwks";
import * as Jwt from "effect/jose/Jwt";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { SimulatedVendorKeys } from "./SimulatedVendorKeys.ts";
import { SIMULATED_KEY_ID, type SignedWebhook, WebhookClaims } from "./WebhookSignature.ts";

/** The vendor didn't send this, or sent it too long ago, or someone changed it on the way. */
export class BadSignature extends Schema.TaggedError<
  BadSignature,
  { readonly brand: unique symbol }
>()("BadSignature", { cause: Schema.Defect() }) {}

/** An old webhook that someone recorded can't be sent again after this. */
const MAX_AGE = "5 minutes";

/** What our own crypto needs. Workers, Node and browsers all have it built in. */
export const WebCryptoLive = Layer.merge(Digest.layerWebCrypto, Signature.layerWebCrypto).pipe(
  Layer.provideMerge(SecureRandom.layerWebCrypto),
);

/**
 * The public keys we trust. For a real vendor, use `Jwks.layerRemote` with the address of its keys,
 * or a layer that asks its API for them.
 */
const TrustedKeys = Layer.effect(
  Jwks.Jwks,
  Effect.gen(function* () {
    const keys = yield* SimulatedVendorKeys;
    if (Option.isNone(keys)) return yield* Jwks.makeLocal({ keys: [] });
    const { publicKey } = keys.value;
    return {
      resolve: Effect.fnUntraced(function* (selection) {
        const pem = yield* publicKey;
        const key = yield* Jwk.importSpki(pem, "ES256", { kid: SIMULATED_KEY_ID });
        const jwks = yield* Jwks.makeLocal({ keys: [yield* Jwk.exportPublic(key)] });
        return yield* jwks.resolve(selection);
      }),
    };
  }),
);

/** Decides whether a webhook really comes from the vendor. */
export class WebhookVerifier extends Context.Service<
  WebhookVerifier,
  { readonly verify: (webhook: SignedWebhook) => Effect.Effect<void, BadSignature> }
>()("app/WebhookVerifier") {
  static readonly layer = Layer.effect(
    WebhookVerifier,
    Effect.gen(function* () {
      const digest = yield* Digest.Digest;
      const jwks = yield* Jwks.Jwks;
      const signatures = yield* Signature.Signature;
      const encoder = new TextEncoder();
      return {
        verify: Effect.fn("WebhookVerifier.verify")(
          function* ({ signature, body }) {
            const { claims } = yield* Jwt.verifyWithKeySet(WebhookClaims, signature, {
              algorithms: ["ES256"],
              maxTokenAge: MAX_AGE,
            });
            const actual = yield* digest.digestHex(Digest.sha256, body);
            const same = Mac.timingSafeEqual(
              encoder.encode(actual),
              encoder.encode(claims.request_body_sha256),
            );
            if (!same) return yield* BadSignature.make({ cause: "The body was changed" });
          },
          Effect.catch((cause) =>
            cause._tag === "BadSignature" ? cause : BadSignature.make({ cause }),
          ),
          Effect.provideService(Jwks.Jwks, jwks),
          Effect.provideService(Signature.Signature, signatures),
        ),
      };
    }),
  ).pipe(Layer.provide(TrustedKeys));
}
