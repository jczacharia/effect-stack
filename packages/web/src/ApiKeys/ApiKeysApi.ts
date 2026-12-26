import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import { AuthUnavailable, LoggedOut } from "@/Auth/AuthApi";

/** A key in the list. The key itself is shown once, when it is made, and never again. */
export const ApiKey = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  createdAt: Schema.DateTimeUtcFromString,
  expiresAt: Schema.DateTimeUtcFromString,
});
export type ApiKey = typeof ApiKey.Type;

const Listed = Schema.Struct({ apiKeys: Schema.Array(ApiKey) });
const Made = Schema.Struct({ key: Schema.RedactedFromValue(Schema.String) });

/** Better Auth refuses other lengths. */
export const KeyName = Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(32));

/** The keys of whoever is signed in. */
export class ApiKeysApi extends Context.Service<
  ApiKeysApi,
  {
    readonly list: Effect.Effect<ReadonlyArray<ApiKey>, LoggedOut | AuthUnavailable>;
    /** Returns the key itself. */
    readonly create: (
      name: string,
    ) => Effect.Effect<typeof Made.Type.key, LoggedOut | AuthUnavailable>;
    readonly remove: (id: string) => Effect.Effect<void, LoggedOut | AuthUnavailable>;
  }
>()("app/ApiKeysApi") {
  static readonly layerAt = (url: string) =>
    Layer.effect(
      ApiKeysApi,
      Effect.gen(function* () {
        const client = yield* HttpClient.HttpClient;

        const call = Effect.fnUntraced(
          function* <A, I>(
            request: HttpClientRequest.HttpClientRequest,
            Answer: Schema.Codec<A, I>,
          ) {
            const response = yield* client.execute(request);
            if (response.status === 401) return yield* LoggedOut.make();
            const ok = yield* HttpClientResponse.filterStatusOk(response);
            return yield* HttpClientResponse.schemaBodyJson(Answer)(ok);
          },
          Effect.timeout("10 seconds"),
          Effect.mapError((error) =>
            Predicate.isTagged(error, "LoggedOut") ? LoggedOut.make() : AuthUnavailable.make(),
          ),
        );
        const post = (path: string, body: object) =>
          HttpClientRequest.post(`${url}/${path}`).pipe(HttpClientRequest.bodyJsonUnsafe(body));

        return {
          list: call(HttpClientRequest.get(`${url}/list`), Listed).pipe(
            Effect.map(({ apiKeys }) => apiKeys),
          ),
          create: (name) => call(post("create", { name }), Made).pipe(Effect.map(({ key }) => key)),
          remove: (id) => call(post("delete", { keyId: id }), Schema.Unknown).pipe(Effect.asVoid),
        };
      }),
    ).pipe(Layer.provide(FetchHttpClient.layer));

  /** Under the Website's base path, e.g. `/app/api`. */
  static readonly layer = ApiKeysApi.layerAt(`${import.meta.env.BASE_URL}api/auth/api-key`);
}
