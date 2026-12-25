import * as RpcMiddleware from "effect/rpc/RpcMiddleware";
import * as Schema from "effect/Schema";
import { CurrentActor } from "./CurrentActor.context.ts";

/** We don't know who is asking: no session or key, or one that no longer works. */
export class Unauthorized extends Schema.TaggedError<
  Unauthorized,
  { readonly brand: unique symbol }
>()("Unauthorized", {}) {}

/** We couldn't find out who is asking, such as when the database is down. Trying again may work. */
export class SessionUnavailable extends Schema.TaggedError<
  SessionUnavailable,
  { readonly brand: unique symbol }
>()("SessionUnavailable", {}) {}

/**
 * Finds out who is asking, or refuses. This only declares it; the server says how. A command can
 * read `CurrentActor` only if it lists this.
 */
export class Session extends RpcMiddleware.Service<Session, { provides: CurrentActor }>()(
  "app/Session",
  { error: Schema.Union([Unauthorized, SessionUnavailable]) },
) {}
