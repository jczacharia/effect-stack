import { ALCHEMY_DEV } from "alchemy";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type { AuthSettings } from "./Auth.ts";

/** Reads the sign-in settings. Run it while the Worker is built, or Alchemy won't bind them. */
export const authConfig = Effect.gen(function* () {
  const dev = yield* ALCHEMY_DEV;
  const baseURL = yield* Config.option(Config.String("AUTH_BASE_URL"));
  const passwordEnabled = yield* Config.Boolean("AUTH_PASSWORD_ENABLED").pipe(
    Config.withDefault(dev),
  );
  return {
    baseURL: Option.getOrUndefined(baseURL),
    passwordEnabled,
    localUser: dev, // not `passwordEnabled`, which a deployed app may turn on
  } satisfies AuthSettings;
});
