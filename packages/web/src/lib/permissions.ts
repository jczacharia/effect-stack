import { Actor } from "@app/domain/Identity/Actor";
import { type Action, isAllowed } from "@app/domain/Identity/Permissions";
import type { SignedInUser } from "@app/domain/model";

/**
 * Whether the server would let them. Use it to leave out what would only be refused. The server
 * decides again for every call.
 */
export const personMay = (user: SignedInUser, action: Action) =>
  isAllowed(Actor.cases.User.make({ userId: user.id, role: user.role }), action);
