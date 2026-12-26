import { ALCHEMY_DEV } from "alchemy";
import * as Array from "effect/Array";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as SchemaIssue from "effect/SchemaIssue";
import * as String from "effect/String";
import type { AuthSettings, GoogleSettings } from "./Auth.ts";

/** Stops the app from starting. Say what is wrong, never the value: some settings are secret. */
const refuse = (key: string, problem: string) =>
  Effect.fail(
    new Config.ConfigError(
      new Schema.SchemaError(new SchemaIssue.InvalidValue({ message: `${key}: ${problem}` })),
    ),
  );

/** A setting that may be left out. Blank counts as left out. */
const optional = (key: string) =>
  Config.option(Config.String(key)).pipe(
    Config.map(Option.map(String.trim)),
    Config.map(Option.filter(String.isNonEmpty)),
  );

const required = Effect.fnUntraced(function* (key: string, problem: string) {
  const value = yield* optional(key);
  return Option.isSome(value) ? value.value : yield* refuse(key, problem);
});

/** Comma-separated names or addresses, compared without letter case. */
const list = (key: string) =>
  Config.String(key).pipe(
    Config.withDefault(""),
    Config.map((text) =>
      text
        .split(",")
        .map((item) => item.trim().toLowerCase())
        .filter(String.isNonEmpty),
    ),
  );

const switchedOn = (key: string, byDefault: boolean) =>
  Config.Boolean(key).pipe(Config.withDefault(byDefault));

/** Our public origin. Without one, Better Auth believes whatever address a request came to. */
const readBaseURL = Effect.fnUntraced(function* (dev: boolean) {
  const key = "AUTH_BASE_URL";
  const value = yield* optional(key);
  if (Option.isNone(value)) {
    if (dev) return undefined;
    return yield* refuse(
      key,
      "set it to the app's public address, such as https://app.example.com",
    );
  }
  const url = URL.parse(value.value);
  // `href` is the whole address and `origin` only its scheme and host.
  if (Predicate.isNull(url) || url.href !== `${url.origin}/`) {
    return yield* refuse(key, "it must be only a scheme and host, such as https://app.example.com");
  }
  if (!dev && !url.origin.startsWith("https://")) {
    return yield* refuse(key, "a deployed app needs https");
  }
  return url.origin;
});

/** `alchemy dev` always serves the app here. See `packages/infra/src/stack.ts`. */
const LOCAL_ORIGIN = "http://localhost:1337";

/**
 * Better Auth never sees `BASE_PATH`, because the Website takes it off each address. So under one,
 * we have to say where Google must send people back to.
 */
const readRedirect = Effect.fnUntraced(function* (baseURL: string | undefined) {
  const basePath = yield* Config.String("BASE_PATH").pipe(Config.withDefault("/"));
  if (basePath === "/") return {};
  return { redirectURI: `${baseURL ?? LOCAL_ORIGIN}${basePath}api/auth/callback/google` };
});

const readGoogle = Effect.fnUntraced(function* (baseURL: string | undefined) {
  const clientId = yield* required("AUTH_GOOGLE_CLIENT_ID", "Google sign-in is on and needs it");
  const clientSecret = yield* required(
    "AUTH_GOOGLE_CLIENT_SECRET",
    "Google sign-in is on and needs it",
  );
  const allowedDomains = yield* list("AUTH_GOOGLE_ALLOWED_DOMAINS");
  const allowedEmails = yield* list("AUTH_GOOGLE_ALLOWED_EMAILS");
  // An empty list must never mean "everyone".
  if (Array.isArrayEmpty([...allowedDomains, ...allowedEmails])) {
    return yield* refuse(
      "AUTH_GOOGLE_ALLOWED_DOMAINS",
      "say who may sign in, here or in AUTH_GOOGLE_ALLOWED_EMAILS",
    );
  }
  return {
    clientId,
    clientSecret: Redacted.make(clientSecret),
    allowedDomains,
    allowedEmails,
    ...(yield* readRedirect(baseURL)),
  } satisfies GoogleSettings;
});

/**
 * Reads every sign-in setting, and refuses unsafe ones. Run it while the Worker is built, or Alchemy
 * won't bind them. So a bad setting stops the deploy, before anything changes.
 */
export const authConfig = Effect.gen(function* () {
  const dev = yield* ALCHEMY_DEV;
  // A deploy ignores this variable, but copies it to the Worker, which would then act as if it ran
  // locally and create the local user, whose password is public.
  const devVariable = yield* switchedOn("ALCHEMY_DEV", false);
  if (devVariable && !dev) {
    return yield* refuse(
      "ALCHEMY_DEV",
      "remove it before you deploy; only `alchemy dev` may set it",
    );
  }

  const baseURL = yield* readBaseURL(dev);
  const passwordEnabled = yield* switchedOn("AUTH_PASSWORD_ENABLED", dev);
  const googleEnabled = yield* switchedOn("AUTH_GOOGLE_ENABLED", false);
  if (!passwordEnabled && !googleEnabled) {
    return yield* refuse(
      "AUTH_GOOGLE_ENABLED",
      "nobody could sign in; turn on this or AUTH_PASSWORD_ENABLED",
    );
  }
  const google = googleEnabled ? yield* Effect.asSome(readGoogle(baseURL)) : Option.none();
  const adminEmails = yield* list("AUTH_ADMIN_EMAILS");
  return {
    baseURL,
    passwordEnabled,
    localUser: dev, // not `passwordEnabled`, which a deployed app may turn on
    google,
    adminEmails,
  } satisfies AuthSettings;
});
