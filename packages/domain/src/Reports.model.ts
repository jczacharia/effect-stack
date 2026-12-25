import * as Domain from "@alchemy.run/domain";
import { ReportRequest } from "./Report/ReportRequest.aggregate.ts";
import { ReportStart, ReportStartLive } from "./Report/ReportStart.policy.ts";

/** Everything the app does with reports. A block that isn't listed here doesn't run. */
export class Reports extends Domain.Model("Reports", {
  aggregates: [ReportRequest],
  policies: [ReportStart],
}) {}

/** The code behind the model's blocks. It needs a `ReportVendor` from whoever hosts it. */
export const ReportsHandlers = ReportStartLive;
