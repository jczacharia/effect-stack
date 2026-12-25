import * as RpcMiddleware from "effect/rpc/RpcMiddleware";
import * as Schema from "effect/Schema";
import { CurrentActor } from "./CurrentActor.context.ts";

/** We don't know who is asking: no session or key, or one that no longer works. */
export class Unauthorized extends Schema.TaggedError<
  Unauthorized,
  { readonly brand: unique symbol }
>()("Unauthorized", {}) {}

/**
 * Finds out who is asking, or refuses. This only declares it; the server says how. A command can
 * read `CurrentActor` only if it lists this.
 */
export class Session extends RpcMiddleware.Service<Session, { provides: CurrentActor }>()(
  "app/Session",
  { error: Unauthorized },
) {}
