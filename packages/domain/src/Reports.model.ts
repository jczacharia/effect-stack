import * as Domain from "@alchemy.run/domain";
import { ReportRequest } from "./Report/ReportRequest.aggregate.ts";

/** Everything the app does with reports. A block that isn't listed here doesn't run. */
export class Reports extends Domain.Model("Reports", {
  aggregates: [ReportRequest],
}) {}
