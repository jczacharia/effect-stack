import type { Role } from "@app/domain/Identity/Actor";
import * as Array from "effect/Array";

/** Someone's role comes from the settings. An address nobody has checked never makes an admin. */
export const roleOf = (
  user: { readonly email: string; readonly emailVerified: boolean },
  adminEmails: ReadonlyArray<string>,
): Role =>
  user.emailVerified && Array.contains(adminEmails, user.email.toLowerCase()) ? "admin" : "member";
