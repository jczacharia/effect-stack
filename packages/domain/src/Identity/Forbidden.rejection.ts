import * as Domain from "@alchemy.run/domain";

/** We know who is asking, and they may not do this. */
export class Forbidden extends Domain.Rejection("Forbidden") {}
