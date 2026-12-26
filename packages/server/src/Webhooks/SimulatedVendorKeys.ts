import { ALCHEMY_DEV, KeyPair, RuntimeContext } from "alchemy";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import type * as Redacted from "effect/Redacted";

/** The simulated vendor's key pair, as PEM text. Alchemy makes one per stage and keeps it. */
export interface VendorKeyPair {
  readonly privateKey: Effect.Effect<Redacted.Redacted<string>>;
  readonly publicKey: Effect.Effect<string>;
}

/**
 * None when simulating is off. Then nothing can sign a webhook as the simulated vendor, and nothing
 * accepts its signature either.
 */
export class SimulatedVendorKeys extends Context.Service<
  SimulatedVendorKeys,
  Option.Option<VendorKeyPair>
>()("app/SimulatedVendorKeys") {
  /** On under `alchemy dev`. Elsewhere, `DEMO_WEBHOOKS_ENABLED=true` turns it on. */
  static readonly layer = Layer.effect(
    SimulatedVendorKeys,
    Effect.gen(function* () {
      const dev = yield* ALCHEMY_DEV;
      const enabled = yield* Config.Boolean("DEMO_WEBHOOKS_ENABLED").pipe(Config.withDefault(dev));
      if (!enabled) return Option.none();
      const keys = yield* KeyPair("SimulatedVendorKeys", { algorithm: "ec", namedCurve: "P-256" });
      const privateKey = yield* keys.privateKey;
      const publicKey = yield* keys.publicKey;
      return Option.some({
        privateKey: privateKey.pipe(Effect.provide(RuntimeContext.phantom)),
        publicKey: publicKey.pipe(Effect.provide(RuntimeContext.phantom)),
      });
    }),
  );
}
