import { SimulationUnavailable } from "@app/domain/Report/SimulatedWebhook.rpc";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as Signature from "effect/crypto/Signature";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { SimulatedVendorKeys } from "./SimulatedVendorKeys.ts";
import { VendorEvent, VendorWebhooks } from "./VendorWebhooks.ts";
import { signWebhook } from "./WebhookSignature.ts";

const encodeBody = Schema.encodeEffect(Schema.fromJsonString(VendorEvent));

/**
 * Plays the vendor in demos. It signs a webhook and hands it to the code that handles real ones, so
 * the signature is checked as usual. It can't call our own address: a Worker may not call itself.
 */
export class SimulatedWebhooks extends Context.Service<
  SimulatedWebhooks,
  {
    readonly enabled: boolean;
    /** Ask `authorize` first. */
    readonly send: (event: VendorEvent) => Effect.Effect<void, SimulationUnavailable>;
  }
>()("app/SimulatedWebhooks") {
  static readonly layer = Layer.effect(
    SimulatedWebhooks,
    Effect.gen(function* () {
      const keys = yield* SimulatedVendorKeys;
      if (Option.isNone(keys)) return { enabled: false, send: () => SimulationUnavailable.make() };
      const webhooks = yield* VendorWebhooks;
      const digest = yield* Digest.Digest;
      const signatures = yield* Signature.Signature;
      return {
        enabled: true,
        send: Effect.fn("SimulatedWebhooks.send")(
          function* (event) {
            const body = new TextEncoder().encode(yield* encodeBody(event));
            const privateKey = yield* keys.value.privateKey;
            const token = yield* signWebhook(privateKey, body);
            yield* webhooks.receive({ signature: Redacted.value(token), body });
          },
          Effect.catch((error) =>
            Effect.logError("Couldn't simulate a webhook", Cause.fail(error)).pipe(
              Effect.andThen(SimulationUnavailable.make()),
            ),
          ),
          Effect.provideService(Digest.Digest, digest),
          Effect.provideService(Signature.Signature, signatures),
        ),
      };
    }),
  );
}
