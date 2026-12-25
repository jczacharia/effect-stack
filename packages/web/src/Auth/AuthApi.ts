import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

/** Who is signed in, as the page shows it. What they may do is decided by the server. */
export const SignedInUser = Schema.Struct({ name: Schema.String, email: Schema.String });
export type SignedInUser = typeof SignedInUser.Type;

export class WrongCredentials extends Schema.TaggedError<
  WrongCredentials,
  { readonly brand: unique symbol }
>()("WrongCredentials", {}) {}

/** The server didn't answer, or not in a way we understand. */
export class AuthUnavailable extends Schema.TaggedError<
  AuthUnavailable,
  { readonly brand: unique symbol }
>()("AuthUnavailable", {}) {}

export interface Credentials {
  readonly email: string;
  readonly password: Redacted.Redacted<string>;
}

const SessionAnswer = Schema.NullOr(Schema.Struct({ user: SignedInUser }));

/**
 * Signing in and out. The session is a cookie that scripts can't read, so the page never holds it:
 * it asks the server who is signed in.
 */
export class AuthApi extends Context.Service<
  AuthApi,
  {
    readonly currentUser: Effect.Effect<Option.Option<SignedInUser>, AuthUnavailable>;
    readonly logIn: (
      credentials: Credentials,
    ) => Effect.Effect<SignedInUser, WrongCredentials | AuthUnavailable>;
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

        const unavailable = () => new AuthUnavailable();

        const currentUser = client.get(`${url}/get-session`).pipe(
          Effect.flatMap(HttpClientResponse.filterStatusOk),
          Effect.flatMap(HttpClientResponse.schemaBodyJson(SessionAnswer)),
          Effect.map((answer) => Option.map(Option.fromNullOr(answer), ({ user }) => user)),
          Effect.timeout("10 seconds"),
          Effect.mapError(unavailable),
        );

        const logIn = Effect.fn("AuthApi.logIn")(function* (credentials: Credentials) {
          const response = yield* post("sign-in/email", {
            email: credentials.email,
            password: Redacted.value(credentials.password),
          }).pipe(Effect.timeout("10 seconds"), Effect.mapError(unavailable));
          if (Equal.equals(response.status, 401)) return yield* new WrongCredentials();
          // Ask who we are, and don't trust the answer above: this also proves the cookie was kept.
          return yield* Effect.flatMap(currentUser, Effect.fromOption).pipe(
            Effect.mapError(unavailable),
          );
        });

        const logOut = post("sign-out", {}).pipe(
          Effect.flatMap(HttpClientResponse.filterStatusOk),
          Effect.timeout("10 seconds"),
          Effect.mapError(unavailable),
          Effect.asVoid,
        );

        return { currentUser, logIn, logOut };
      }),
    ).pipe(Layer.provide(FetchHttpClient.layer));

  /** Under the Website's base path, e.g. `/app/api/auth`. */
  static readonly layer = AuthApi.layerAt(`${import.meta.env.BASE_URL}api/auth`);
}
