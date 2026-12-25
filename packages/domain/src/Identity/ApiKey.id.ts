import * as Schema from "effect/Schema";

/** Names an API key. It is not the key itself, so it is safe to record. */
export const ApiKeyId = Schema.String.pipe(Schema.brand("ApiKeyId"));
export type ApiKeyId = typeof ApiKeyId.Type;
