import { Story } from "@alchemy.run/domain/Story";
import { it } from "@effect/vitest";
import { Reports } from "../Reports.model.ts";
import { ReportRequest } from "./ReportRequest.aggregate.ts";
import { AlreadyRequested, ReportRequested, RequestReport } from "./RequestReport.command.ts";

const story = Story.make(Reports);
const report = ReportRequest.ref("r-1");

it.effect("records a request", () =>
  story(
    Story.when(new RequestReport({ reportId: report.id, days: 90 })),
    Story.then(report, new ReportRequested({ days: 90 })),
    Story.state(report, { _tag: "Requested", days: 90 }),
  ),
);

it.effect("refuses to request the same report twice", () =>
  story(
    Story.given(report, new ReportRequested({ days: 90 })),
    Story.when(new RequestReport({ reportId: report.id, days: 30 })),
    Story.rejected(new AlreadyRequested()),
    Story.state(report, { _tag: "Requested", days: 90 }),
  ),
);
