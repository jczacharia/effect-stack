import { assert, describe, it } from "@effect/vitest";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import { onlyAllowedGoogleAccounts } from "./googleSignIn.ts";

const google = Option.some({
  clientId: "client-id",
  clientSecret: Redacted.make("client-secret"),
  allowedDomains: ["example.com"],
  allowedEmails: [],
});
const profile = { email: "employee@example.com", email_verified: true, hd: "example.com" };
const action = "create-user" as const;
const fromGoogle = { action, method: "oauth", oauth: { providerId: "google", profile } };
const refused = { error: "account_not_allowed" };

// The whole trip through Google is in signIn.test.ts.
describe("onlyAllowedGoogleAccounts", () => {
  it("lets an allowed account in", () => {
    assert.isUndefined(onlyAllowedGoogleAccounts(google)({ source: fromGoogle }));
  });

  it("refuses the same account when Google sign-in is off", () => {
    assert.deepStrictEqual(
      onlyAllowedGoogleAccounts(Option.none())({ source: fromGoogle }),
      refused,
    );
  });

  it.each([
    [
      "the same profile from another provider",
      { method: "oauth", oauth: { providerId: "github", profile } },
    ],
    ["Google without a profile", { method: "oauth", oauth: { providerId: "google" } }],
    ["a password", { method: "email-password" }],
    ["a way in we haven't heard of", { method: "something-new" }],
  ])("refuses %s", (_, source) => {
    assert.deepStrictEqual(
      onlyAllowedGoogleAccounts(google)({ source: { action, ...source } }),
      refused,
    );
  });
});
