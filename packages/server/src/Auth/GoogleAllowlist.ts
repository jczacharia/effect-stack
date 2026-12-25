import * as Array from "effect/Array";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import type { GoogleSettings } from "./Auth.ts";

/** Whom we let in. Both lists are in lower case. */
export type GoogleAllowlist = Pick<GoogleSettings, "allowedDomains" | "allowedEmails">;

/** The parts of Google's profile we judge. */
const GoogleAccount = Schema.Struct({
  email: Schema.String,
  // Google has checked that the account owns the address.
  email_verified: Schema.Literal(true),
  // The company whose Google Workspace the account belongs to. Personal accounts have none.
  hd: Schema.optional(Schema.String),
});
const decodeAccount = Schema.decodeUnknownOption(GoogleAccount);

/**
 * May this Google account sign in? Yes for an account of an allowed company, or a listed address.
 *
 * Only `hd` shows that an account belongs to a company. The address doesn't: anyone can make a
 * personal Google account with a company address.
 */
export const isGoogleAccountAllowed = (allowlist: GoogleAllowlist, profile: unknown) =>
  Option.exists(
    decodeAccount(profile),
    ({ email, hd }) =>
      (Predicate.isNotUndefined(hd) &&
        Array.contains(allowlist.allowedDomains, hd.toLowerCase())) ||
      Array.contains(allowlist.allowedEmails, email.toLowerCase()),
  );
