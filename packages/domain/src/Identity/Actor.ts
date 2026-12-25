import * as Schema from "effect/Schema";
import { ApiKeyId } from "./ApiKey.id.ts";
import { UserId } from "./User.id.ts";

export const Role = Schema.Literals(["member", "admin"]);
export type Role = typeof Role.Type;

/** Who is asking. */
export const Actor = Schema.TaggedUnion({
  /** A person, signed in. */
  User: { userId: UserId, role: Role },
  /** An API key, acting for the user it belongs to. It has no role, so it can never be an admin. */
  Agent: { userId: UserId, keyId: ApiKeyId },
  /** Our own code, such as a webhook. It acts for nobody. */
  System: {},
});
export type Actor = typeof Actor.Type;
