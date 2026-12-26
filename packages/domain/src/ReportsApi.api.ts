import * as Domain from "@alchemy.run/domain";
import { Reports } from "./Reports.model.ts";

/** What clients may call. Anyone can send these, so each one must check who is asking. */
export class ReportsApi extends Domain.Api("ReportsApi", {
  model: Reports,
  // Name every list, even an empty one: a list that is left out serves everything of its kind.
  commands: ["RequestReport"],
  views: ["ReportStatus", "ReportList"],
  streams: [],
  queries: [],
}) {}
