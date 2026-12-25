import * as Domain from "@alchemy.run/domain";
import { Actor } from "./Actor.ts";

/** Who is making this request. It travels with a command to the record that decides it. */
export class CurrentActor extends Domain.RequestContext<CurrentActor>()(
  "app/CurrentActor",
  Actor,
) {}
