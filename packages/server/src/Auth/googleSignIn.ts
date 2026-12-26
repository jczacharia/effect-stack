import type { BetterAuthOptions } from "better-auth";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Redacted from "effect/Redacted";
import type { GoogleSettings } from "./Auth.ts";
import { isGoogleAccountAllowed } from "./GoogleAllowlist.ts";

/** Better Auth's `socialProviders` option. Empty when Google sign-in is off. */
export const googleProvider = Option.match({
  onNone: () => ({}),
  onSome: ({ clientId, clientSecret, redirectURI }: GoogleSettings) => ({
    google: {
      clientId,
      clientSecret: Redacted.value(clientSecret),
      ...(Predicate.isUndefined(redirectURI) ? {} : { redirectURI }),
      // Else Google picks the last account again, and someone refused can't try another one.
      prompt: "select_account" as const,
      // We only take tokens straight from Google, never from a page.
      disableIdTokenSignIn: true,
    },
  }),
});

type ValidateUserInfo = NonNullable<NonNullable<BetterAuthOptions["user"]>["validateUserInfo"]>;
type SignInAttempt = Pick<Parameters<ValidateUserInfo>[0], "source">;

/**
 * Better Auth's `validateUserInfo` option. Better Auth asks it before it creates a user, and again
 * each time someone comes back from Google, with Google's profile from that moment.
 *
 * It refuses every other way to become a user. A new way in must be allowed here first.
 */
export const onlyAllowedGoogleAccounts =
  (google: Option.Option<GoogleSettings>) =>
  ({ source: { oauth } }: SignInAttempt) => {
    const allowed =
      oauth?.providerId === "google" &&
      Option.exists(google, (allowlist) => isGoogleAccountAllowed(allowlist, oauth?.profile));
    return allowed ? undefined : { error: "account_not_allowed" };
  };
