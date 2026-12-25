import * as Domain from "@alchemy.run/domain";
import * as Schema from "effect/Schema";

/** We know who is asking, and they may not do this. */
export class Forbidden extends Domain.Rejection("Forbidden", { reason: Schema.String }) {}
