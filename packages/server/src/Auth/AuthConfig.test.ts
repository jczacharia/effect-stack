import { assert, describe, it } from "@effect/vitest";
import { AlchemyContext } from "alchemy";
import * as Cause from "effect/Cause";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import type { AuthSettings } from "./Auth.ts";
import { authConfig } from "./AuthConfig.ts";

const SECRET = "google-client-secret";

const read = (env: Record<string, string>) =>
  Effect.provideService(authConfig, ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown(env));

/** The smallest settings a deployed app starts with. */
const deployed = {
  AUTH_BASE_URL: "https://app.example.com",
  AUTH_GOOGLE_ENABLED: "true",
  AUTH_GOOGLE_CLIENT_ID: "client-id",
  AUTH_GOOGLE_CLIENT_SECRET: SECRET,
  AUTH_GOOGLE_ALLOWED_DOMAINS: "example.com",
};
const local = { ALCHEMY_DEV: "true" };

describe("sign-in settings", () => {
  it.effect("locally, passwords and the local user are on and nothing is required", () =>
    Effect.gen(function* () {
      const settings = yield* read(local);
      assert.deepStrictEqual(settings, {
        baseURL: undefined,
        passwordEnabled: true,
        localUser: true,
        google: Option.none(),
        adminEmails: [],
      });
    }),
  );

  it.effect("deployed, passwords and the local user are off", () =>
    Effect.gen(function* () {
      const settings = yield* read(deployed);
      assert.strictEqual(settings.baseURL, "https://app.example.com");
      assert.isFalse(settings.passwordEnabled);
      assert.isFalse(settings.localUser);
    }),
  );

  it.effect("the public address ignores letter case and a last slash", () =>
    Effect.gen(function* () {
      const settings = yield* read({ ...deployed, AUTH_BASE_URL: "https://App.Example.com/" });
      assert.strictEqual(settings.baseURL, "https://app.example.com");
    }),
  );

  it.effect("under a base path, Google sends people back to it", () =>
    Effect.gen(function* () {
      const redirectURI = ({ google }: AuthSettings) =>
        Option.flatMapNullishOr(google, (settings) => settings.redirectURI);
      const atRoot = yield* read(deployed);
      assert.deepStrictEqual(redirectURI(atRoot), Option.none());
      const under = yield* read({ ...deployed, BASE_PATH: "/app/" });
      const address = "https://app.example.com/app/api/auth/callback/google";
      assert.deepStrictEqual(redirectURI(under), Option.some(address));
    }),
  );

  it.effect("turning passwords on for a deployed app doesn't create the local user", () =>
    Effect.gen(function* () {
      const settings = yield* read({ ...deployed, AUTH_PASSWORD_ENABLED: "true" });
      assert.isTrue(settings.passwordEnabled);
      assert.isFalse(settings.localUser);
    }),
  );

  it.effect("lists ignore case, spaces and blanks", () =>
    Effect.gen(function* () {
      const settings = yield* read({
        ...deployed,
        AUTH_GOOGLE_ALLOWED_DOMAINS: " Example.com ,, other.example ",
        AUTH_GOOGLE_ALLOWED_EMAILS: "Ada@Gmail.com",
        AUTH_ADMIN_EMAILS: ", Grace@Example.com",
      });
      const allowed = Option.map(settings.google, (google) => [
        google.allowedDomains,
        google.allowedEmails,
      ]);
      assert.deepStrictEqual(
        allowed,
        Option.some([["example.com", "other.example"], ["ada@gmail.com"]]),
      );
      assert.deepStrictEqual(settings.adminEmails, ["grace@example.com"]);
    }),
  );

  it.effect("the client secret is readable, and never printed", () =>
    Effect.gen(function* () {
      const settings = yield* read(deployed);
      const secret = Option.map(settings.google, (google) => Redacted.value(google.clientSecret));
      assert.deepStrictEqual(secret, Option.some(SECRET));
      assert.notInclude(JSON.stringify(settings), SECRET);
    }),
  );

  describe("refuses to start, and names the key to fix", () => {
    const refused: ReadonlyArray<readonly [string, string, Record<string, string>]> = [
      ["no public address when deployed", "AUTH_BASE_URL", { ...deployed, AUTH_BASE_URL: "" }],
      [
        "an address that isn't one",
        "AUTH_BASE_URL",
        { ...deployed, AUTH_BASE_URL: "app.example.com" },
      ],
      [
        "a deployed address without https",
        "AUTH_BASE_URL",
        { ...deployed, AUTH_BASE_URL: "http://app.example.com" },
      ],
      [
        "an address with a path",
        "AUTH_BASE_URL",
        { ...deployed, AUTH_BASE_URL: "https://app.example.com/app/" },
      ],
      [
        "no way to sign in, deployed",
        "AUTH_GOOGLE_ENABLED",
        { AUTH_BASE_URL: "https://app.example.com" },
      ],
      [
        "no way to sign in, locally",
        "AUTH_GOOGLE_ENABLED",
        { ...local, AUTH_PASSWORD_ENABLED: "false" },
      ],
      [
        "Google without a client id",
        "AUTH_GOOGLE_CLIENT_ID",
        { ...deployed, AUTH_GOOGLE_CLIENT_ID: " " },
      ],
      [
        "Google without a client secret",
        "AUTH_GOOGLE_CLIENT_SECRET",
        { ...deployed, AUTH_GOOGLE_CLIENT_SECRET: "" },
      ],
      [
        "Google with nobody allowed",
        "AUTH_GOOGLE_ALLOWED_DOMAINS",
        { ...deployed, AUTH_GOOGLE_ALLOWED_DOMAINS: "" },
      ],
      [
        "allowlists of only blanks and commas",
        "AUTH_GOOGLE_ALLOWED_DOMAINS",
        { ...deployed, AUTH_GOOGLE_ALLOWED_DOMAINS: " , ,", AUTH_GOOGLE_ALLOWED_EMAILS: "," },
      ],
      [
        "a switch that is neither on nor off",
        "AUTH_GOOGLE_ENABLED",
        { ...deployed, AUTH_GOOGLE_ENABLED: "maybe" },
      ],
    ];

    it.effect.each(refused)("%s", ([, key, env]) =>
      Effect.gen(function* () {
        const error = yield* Effect.flip(read(env));
        assert.include(error.message, key);
        assert.notInclude(Cause.pretty(Cause.fail(error)), SECRET);
      }),
    );

    // Alchemy copies every setting we read to the Worker, so this one would create the local user,
    // whose password is public, in a deployed app.
    it.effect("a deploy with ALCHEMY_DEV set", () =>
      Effect.gen(function* () {
        const error = yield* read({ ...deployed, ALCHEMY_DEV: "true" }).pipe(
          Effect.provideService(AlchemyContext, { dotAlchemy: ".", dev: false, adopt: false }),
          Effect.flip,
        );
        assert.include(error.message, "ALCHEMY_DEV");
      }),
    );
  });
});
