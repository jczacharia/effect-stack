import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { Command, Query } from "effect/ui";
import { ApiKey, ApiKeysApi } from "@/ApiKeys/ApiKeysApi";
import { AuthUnavailable, LoggedOut } from "@/Auth/AuthApi";

const Failure = Schema.Union([LoggedOut, AuthUnavailable]);

export class ListApiKeys extends Query.Service<ListApiKeys>()("app/ListApiKeys", {
  success: Schema.Array(ApiKey),
  error: Failure,
  staleTime: 0,
}) {
  static readonly layer = this.toLayer(Effect.map(ApiKeysApi, (keys) => () => keys.list));
}

/** Its success is the key itself, hidden in DevTools and logs. */
export class CreateApiKey extends Command.Service<CreateApiKey>()("app/CreateApiKey", {
  args: { name: Schema.String },
  success: Schema.Redacted(Schema.String),
  error: Failure,
  invalidates: () => [ListApiKeys],
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      ApiKeysApi,
      (keys) =>
        ({ name }) =>
          keys.create(name),
    ),
  );
}

export class DeleteApiKey extends Command.Service<DeleteApiKey>()("app/DeleteApiKey", {
  args: { id: Schema.String },
  success: Schema.Void,
  error: Failure,
  invalidates: () => [ListApiKeys],
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      ApiKeysApi,
      (keys) =>
        ({ id }) =>
          keys.remove(id),
    ),
  );
}

export const ApiKeysLive = Layer.mergeAll(
  ListApiKeys.layer,
  CreateApiKey.layer,
  DeleteApiKey.layer,
);
