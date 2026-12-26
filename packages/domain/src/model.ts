import * as Schema from "effect/Schema";
import { Role } from "./Identity/Actor.ts";
import { UserId } from "./Identity/User.id.ts";

export const Info = Schema.Struct({ name: Schema.String, status: Schema.Literal("ok") });
export type Info = typeof Info.Type;

/**
 * What the page is told about the person signed in. The role only decides what the page shows; the
 * server checks it again for every call.
 */
export const SignedInUser = Schema.Struct({ id: UserId, name: Schema.String, role: Role });
export type SignedInUser = typeof SignedInUser.Type;

/** What the page must know before anyone signs in. Everyone can read it, so nothing private. */
export const AppSettings = Schema.Struct({
  passwordEnabled: Schema.Boolean,
  googleEnabled: Schema.Boolean,
  /** Whether people may play the vendor. See `Report/SimulatedWebhook.rpc.ts`. */
  simulatedWebhooks: Schema.Boolean,
});
export type AppSettings = typeof AppSettings.Type;
