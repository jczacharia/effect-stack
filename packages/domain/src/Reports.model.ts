import * as Domain from "@alchemy.run/domain";
import * as Layer from "effect/Layer";
import { ReportList, ReportListLive } from "./Report/ReportList.view.ts";
import { ReportRequest } from "./Report/ReportRequest.aggregate.ts";
import { ReportStart, ReportStartLive } from "./Report/ReportStart.policy.ts";
import { ReportStatus, ReportStatusLive } from "./Report/ReportStatus.view.ts";

/** Everything the app does with reports. A block that isn't listed here doesn't run. */
export class Reports extends Domain.Model("Reports", {
  aggregates: [ReportRequest],
  views: [ReportStatus, ReportList],
  policies: [ReportStart],
}) {}

/** The code behind the model's blocks. It needs a `ReportVendor` from whoever hosts it. */
export const ReportsHandlers = Layer.mergeAll(ReportStartLive, ReportStatusLive, ReportListLive);
