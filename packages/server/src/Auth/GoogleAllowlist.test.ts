import { assert, describe, it } from "@effect/vitest";
import { isGoogleAccountAllowed } from "./GoogleAllowlist.ts";

// As AuthConfig.ts gives them: lower case, no blanks.
const allowlist = {
  allowedDomains: ["example.com"],
  allowedEmails: ["ada@gmail.com"],
};

const company = { email: "grace@example.com", email_verified: true, hd: "example.com" };
const listed = { email: "ada@gmail.com", email_verified: true };

type Row = readonly [who: string, profile: Record<string, unknown>];

const allowed: ReadonlyArray<Row> = [
  ["a company account", company],
  ["a company account, in any letter case", { ...company, hd: "Example.COM" }],
  ["a company account on another of its domains", { ...company, email: "grace@example.org" }],
  ["a listed address", listed],
  ["a listed address, in any letter case", { ...listed, email: "Ada@Gmail.com" }],
];

const refused: ReadonlyArray<Row> = [
  ["an address that isn't listed", { ...listed, email: "bob@gmail.com" }],
  ["another company's account", { ...company, email: "eve@other.example", hd: "other.example" }],
  // Anyone can make a personal Google account with a company address.
  [
    "a company address without a company account",
    { email: "grace@example.com", email_verified: true },
  ],
  ["a domain that only ends like ours", { ...company, hd: "evil-example.com" }],
  ["a subdomain of ours", { ...company, hd: "sub.example.com" }],
  [
    "an address that only starts like a listed one",
    { ...listed, email: "ada@gmail.com.evil.example" },
  ],

  ["an unverified company account", { ...company, email_verified: false }],
  ["an unverified listed address", { ...listed, email_verified: false }],
  ["a listed address that doesn't say it's verified", { email: "ada@gmail.com" }],
  // Only `true` itself counts, not a text.
  ["a listed address verified by a text", { ...listed, email_verified: "true" }],
  ["a profile with no address", { email_verified: true }],
  ["an empty profile", {}],
];

describe("may sign in", () => {
  it.each(allowed)("%s", (_, profile) => {
    assert.isTrue(isGoogleAccountAllowed(allowlist, profile));
  });
});

describe("may not sign in", () => {
  it.each(refused)("%s", (_, profile) => {
    assert.isFalse(isGoogleAccountAllowed(allowlist, profile));
  });

  it("anyone, when nobody is on the lists", () => {
    const nobody = { allowedDomains: [], allowedEmails: [] };
    for (const [who, profile] of allowed) {
      assert.isFalse(isGoogleAccountAllowed(nobody, profile), who);
    }
  });

  it("a personal account, when the domain list holds a blank", () => {
    const blank = { allowedDomains: [""], allowedEmails: [] };
    assert.isFalse(isGoogleAccountAllowed(blank, listed));
  });
});
