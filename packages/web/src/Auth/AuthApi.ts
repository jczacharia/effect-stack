import { AppSettings, SignedInUser } from "@app/domain/model";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

export class WrongCredentials extends Schema.TaggedError<
  WrongCredentials,
  { readonly brand: unique symbol }
>()("WrongCredentials", {}) {}

/** Nobody is signed in any more. */
export class LoggedOut extends Schema.TaggedError<LoggedOut, { readonly brand: unique symbol }>()(
  "LoggedOut",
  {},
) {}

/** The server didn't answer, or not in a way we understand. */
export class AuthUnavailable extends Schema.TaggedError<
  AuthUnavailable,
  { readonly brand: unique symbol }
>()("AuthUnavailable", {}) {}

export interface Credentials {
  readonly email: string;
  readonly password: Redacted.Redacted<string>;
}

const Me = Schema.NullOr(SignedInUser);
const GoogleAddress = Schema.Struct({ url: Schema.String });

/**
 * Signing in and out. The session is a cookie that scripts can't read, so the page never holds it:
 * it asks the server who is signed in.
 */
export class AuthApi extends Context.Service<
  AuthApi,
  {
    readonly settings: Effect.Effect<AppSettings, AuthUnavailable>;
    readonly currentUser: Effect.Effect<Option.Option<SignedInUser>, AuthUnavailable>;
    readonly logIn: (
      credentials: Credentials,
    ) => Effect.Effect<SignedInUser, WrongCredentials | AuthUnavailable>;
    /** Leaves for Google. Google sends the person back to the page they are on now. */
    readonly logInWithGoogle: Effect.Effect<void, AuthUnavailable>;
    readonly logOut: Effect.Effect<void, AuthUnavailable>;
  }
>()("app/AuthApi") {
  static readonly layerAt = (url: string) =>
    Layer.effect(
      AuthApi,
      Effect.gen(function* () {
        const client = yield* HttpClient.HttpClient;

        const post = (path: string, body: object) =>
          client.execute(
            HttpClientRequest.post(`${url}/${path}`).pipe(HttpClientRequest.bodyJsonUnsafe(body)),
          );

        const unavailable = () => AuthUnavailable.make();

        const settings = client
          .get(`${url}/settings`)
          .pipe(
            Effect.flatMap(HttpClientResponse.filterStatusOk),
            Effect.flatMap(HttpClientResponse.schemaBodyJson(AppSettings)),
            Effect.timeout("10 seconds"),
            Effect.mapError(unavailable),
          );

        const currentUser = client.get(`${url}/me`).pipe(
          Effect.flatMap(HttpClientResponse.filterStatusOk),
          Effect.flatMap(HttpClientResponse.schemaBodyJson(Me)),
          Effect.map((answer) => Option.fromNullOr(answer)),
          Effect.timeout("10 seconds"),
          Effect.mapError(unavailable),
        );

        const logIn = Effect.fn("AuthApi.logIn")(function* (credentials: Credentials) {
          const response = yield* post("auth/sign-in/email", {
            email: credentials.email,
            password: Redacted.value(credentials.password),
          }).pipe(Effect.timeout("10 seconds"), Effect.mapError(unavailable));
          if (response.status === 401) return yield* WrongCredentials.make();
          // Ask who we are, and don't trust the answer above: this also proves the cookie was kept.
          return yield* Effect.flatMap(currentUser, Effect.fromOption).pipe(
            Effect.mapError(unavailable),
          );
        });

        const logInWithGoogle = Effect.gen(function* () {
          const here = `${location.pathname}${location.search}`;
          const loginPage = `${import.meta.env.BASE_URL}login`;
          const answer = yield* post("auth/sign-in/social", {
            provider: "google",
            callbackURL: location.pathname === loginPage ? import.meta.env.BASE_URL : here,
            errorCallbackURL: loginPage,
          });
          const ok = yield* HttpClientResponse.filterStatusOk(answer);
          const { url: google } = yield* HttpClientResponse.schemaBodyJson(GoogleAddress)(ok);
          location.assign(google);
        }).pipe(Effect.timeout("10 seconds"), Effect.mapError(unavailable));

        const logOut = post("auth/sign-out", {}).pipe(
          Effect.flatMap(HttpClientResponse.filterStatusOk),
          Effect.timeout("10 seconds"),
          Effect.mapError(unavailable),
          Effect.asVoid,
        );

        return { settings, currentUser, logIn, logInWithGoogle, logOut };
      }),
    ).pipe(Layer.provide(FetchHttpClient.layer));

  /** Under the Website's base path, e.g. `/app/api`. */
  static readonly layer = AuthApi.layerAt(`${import.meta.env.BASE_URL}api`);
}
