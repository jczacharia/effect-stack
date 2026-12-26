import { apiKey } from "@better-auth/api-key";
import * as Duration from "effect/Duration";

/** Better Auth's API keys, for agents and scripts. `readKey.ts` checks them. */
export const apiKeys = apiKey({
  // Left out, keys never expire.
  keyExpiration: { defaultExpiresIn: Duration.toSeconds("90 days") },
  // Its default blocks a key after 10 calls, until the key has been idle for a day.
  rateLimit: { enabled: false },
  // Turned on, a key would be as good as logging in.
  enableSessionForAPIKeys: false,
});
