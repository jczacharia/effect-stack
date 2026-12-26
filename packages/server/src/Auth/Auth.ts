import { BetterAuth } from "@alchemy.run/better-auth";
import type { Actor } from "@app/domain/Identity/Actor";
import type { NoSuchPerson, PeopleUnavailable, Person } from "@app/domain/Identity/People.rpc";
import type { SessionUnavailable } from "@app/domain/Identity/Session.middleware";
import type { UserId } from "@app/domain/Identity/User.id";
import type { AppSettings } from "@app/domain/model";
import { RuntimeContext } from "alchemy";
import type { HttpEffect } from "alchemy/Http";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import type * as Redacted from "effect/Redacted";
import { apiKeys } from "./apiKeys.ts";
import { authLogger } from "./authLogger.ts";
import { banOnly } from "./banOnly.ts";
import { googleProvider, onlyAllowedGoogleAccounts } from "./googleSignIn.ts";
import { listPeople } from "./listPeople.ts";
import { ensureLocalUser, type LocalUserFailed } from "./LocalUser.ts";
import { readKey } from "./readKey.ts";
import { readSession, type SessionAnswer } from "./readSession.ts";
import { removeAccess } from "./removeAccess.ts";

/** Google sign-in, and who may use it. At least one of the two lists has an entry. */
export interface GoogleSettings {
  readonly clientId: string;
  readonly clientSecret: Redacted.Redacted;
  /** Where Google sends people back to. Left out, it is Better Auth's own path at `baseURL`. */
  readonly redirectURI?: string;
  /** Google Workspace domains, in lower case. */
  readonly allowedDomains: ReadonlyArray<string>;
  /** Exact addresses, in lower case, for accounts outside those domains. */
  readonly allowedEmails: ReadonlyArray<string>;
}

export interface AuthSettings {
  /** Our public origin. Left out, it comes from each request, which is only for local use. */
  readonly baseURL: string | undefined;
  readonly passwordEnabled: boolean;
  /** Creates an account whose password is public. Only for `alchemy dev`. */
  readonly localUser: boolean;
  /** None when Google sign-in is off. */
  readonly google: Option.Option<GoogleSettings>;
  /** Who gets the `admin` role, in lower case. It gives a role, never access. */
  readonly adminEmails: ReadonlyArray<string>;
  /** Signs the cookies. Left out, Alchemy makes one per stage and keeps it. */
  readonly secret?: string;
}

/** Better Auth: who people are, and the cookie or key that says so. */
export class Auth extends Context.Service<
  Auth,
  {
    /** Better Auth's own routes, under `/api/auth`. */
    readonly fetch: Effect.Effect<
      Effect.Success<HttpEffect>,
      Effect.Error<HttpEffect> | LocalUserFailed,
      Effect.Services<HttpEffect<RuntimeContext>>
    >;
    /** Who a request is from, by its cookie. See `readSession.ts` for when to ask for `renew`. */
    readonly session: (
      headers: Headers,
      options: { readonly renew: boolean },
    ) => Effect.Effect<SessionAnswer, SessionUnavailable>;
    /** The agent behind an API key, if the key works. */
    readonly agent: (
      key: Redacted.Redacted,
    ) => Effect.Effect<Option.Option<Actor>, SessionUnavailable>;
    /** How people can sign in. */
    readonly methods: Pick<AppSettings, "passwordEnabled" | "googleEnabled">;
    /** The newest people who have signed in. Ask `authorize` first. */
    readonly listPeople: Effect.Effect<
      { readonly people: ReadonlyArray<Person>; readonly more: boolean },
      PeopleUnavailable
    >;
    /** Ends someone's access for good. Ask `authorize` first. */
    readonly removeAccess: (
      userId: UserId,
    ) => Effect.Effect<void, NoSuchPerson | PeopleUnavailable>;
  }
>()("app/Auth") {
  static readonly layer = (settings: AuthSettings) =>
    Layer.effect(
      Auth,
      Effect.gen(function* () {
        const logger = yield* authLogger;
        const auth = yield* BetterAuth({
          basePath: "/api/auth",
          baseURL: settings.baseURL,
          ...(Predicate.isUndefined(settings.secret) ? {} : { secret: settings.secret }),
          emailAndPassword: { enabled: settings.passwordEnabled, disableSignUp: true },
          socialProviders: googleProvider(settings.google),
          user: { validateUserInfo: onlyAllowedGoogleAccounts(settings.google) },
          // Someone with the same address in two places is not known to be the same person.
          account: { accountLinking: { enabled: false } },
          plugins: [banOnly, apiKeys],
          // Refuses changes from other sites. Left out, Better Auth turns this off in tests.
          advanced: { disableOriginCheck: false },
          // No `level`: setting it makes Better Auth log each refusal twice.
          logger,
        });
        const session: Auth["Service"]["session"] = (headers, options) =>
          readSession(auth.auth, settings.adminEmails, headers, options).pipe(
            Effect.provide(RuntimeContext.phantom),
          );
        const agent: Auth["Service"]["agent"] = (key) =>
          readKey(auth.auth, key).pipe(Effect.provide(RuntimeContext.phantom));
        const service = {
          session,
          agent,
          methods: {
            passwordEnabled: settings.passwordEnabled,
            googleEnabled: Option.isSome(settings.google),
          },
          listPeople: listPeople(auth.auth, settings.adminEmails).pipe(
            Effect.provide(RuntimeContext.phantom),
          ),
          removeAccess: (userId: UserId) =>
            removeAccess(auth.auth, userId).pipe(Effect.provide(RuntimeContext.phantom)),
        };
        if (!settings.localUser) return { ...service, fetch: auth.fetch };
        return {
          ...service,
          fetch: Effect.gen(function* () {
            const request = yield* HttpServerRequest.HttpServerRequest;
            // Here, because the database can't be reached before the first request.
            if (request.url.includes("/sign-in/email")) {
              const { $context } = yield* auth.auth;
              yield* ensureLocalUser($context);
            }
            return yield* auth.fetch;
          }),
        };
      }),
    );
}
