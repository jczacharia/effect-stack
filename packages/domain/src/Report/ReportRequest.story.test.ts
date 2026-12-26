import { Story } from "@alchemy.run/domain/Story";
import { it } from "@effect/vitest";
import { Actor } from "../Identity/Actor.ts";
import { ApiKeyId } from "../Identity/ApiKey.id.ts";
import { CurrentActor } from "../Identity/CurrentActor.context.ts";
import { Forbidden } from "../Identity/Forbidden.rejection.ts";
import { UserId } from "../Identity/User.id.ts";
import { Reports, ReportsHandlers } from "../Reports.model.ts";
import {
  NotRequested,
  RecordReportResult,
  ReportFailed,
  ReportReady,
  ReportResult,
} from "./RecordReportResult.command.ts";
import { ReportRequest } from "./ReportRequest.aggregate.ts";
import { ReportVendor, VendorRefused } from "./ReportVendor.external.ts";
import { AlreadyRequested, ReportRequested, RequestReport } from "./RequestReport.command.ts";

// The story plays the vendor: it sees each call and answers it.
const story = Story.make(Reports, { layer: ReportsHandlers, stub: [ReportVendor] });
const report = ReportRequest.ref("r-1");

const ada = UserId.make("ada");
const asAda = Actor.cases.User.make({ userId: ada, role: "member" });
const asAgent = Actor.cases.Agent.make({ userId: ada, keyId: ApiKeyId.make("key-1") });
const asBob = Actor.cases.User.make({ userId: UserId.make("bob"), role: "member" });
const asSystem = Actor.cases.System.make({});

const forbidden = Forbidden.make({
  reason: "Only a person, or an agent acting for one, can request a report.",
});
const ready = ReportResult.cases.Ready.make({});
const failed = ReportResult.cases.Failed.make({ reason: "no accounts" });
/** The vendor is asked to start, and agrees. */
const vendorStarts = [
  Story.call(ReportVendor.start, { reportId: report.id, days: 90 }),
  Story.succeed(ReportVendor.start, {}),
] as const;
const requested = ReportRequested.make({ days: 90, ownerId: ada, requestedBy: asAda });

it.effect("a user owns the report they request", () =>
  story(
    Story.provide(CurrentActor, asAda),
    Story.when(RequestReport.make({ reportId: report.id, days: 90 })),
    Story.then(report, requested),
    ...vendorStarts,
    Story.state(report, { _tag: "Requested", days: 90, ownerId: ada }),
  ),
);

it.effect("an agent's report belongs to its user, and records which key asked", () =>
  story(
    Story.provide(CurrentActor, asAgent),
    Story.when(RequestReport.make({ reportId: report.id, days: 90 })),
    Story.then(report, ReportRequested.make({ days: 90, ownerId: ada, requestedBy: asAgent })),
    ...vendorStarts,
    Story.state(report, { ownerId: ada }),
  ),
);

it.effect("the system can't request a report, because nobody would own it", () =>
  story(
    Story.provide(CurrentActor, asSystem),
    Story.when(RequestReport.make({ reportId: report.id, days: 90 })),
    Story.rejected(forbidden),
    Story.then(report),
  ),
);

it.effect("requesting the same report again is refused, and its owner stays", () =>
  story(
    Story.given(report, requested),
    Story.provide(CurrentActor, asBob),
    Story.when(RequestReport.make({ reportId: report.id, days: 30 })),
    Story.rejected(AlreadyRequested.make()),
    Story.state(report, { _tag: "Requested", days: 90, ownerId: ada }),
  ),
);

// Otherwise the answer would tell someone without permission that the report exists.
it.effect("permission is checked before anything else", () =>
  story(
    Story.given(report, requested),
    Story.provide(CurrentActor, asSystem),
    Story.when(RequestReport.make({ reportId: report.id, days: 30 })),
    Story.rejected(forbidden),
  ),
);

it.effect("a report fails when the vendor refuses to start it", () =>
  story(
    Story.provide(CurrentActor, asAda),
    Story.when(RequestReport.make({ reportId: report.id, days: 90 })),
    Story.call(ReportVendor.start, { reportId: report.id }),
    Story.fail(ReportVendor.start, VendorRefused.make({ reason: "too many days" })),
    Story.then(report, requested, ReportFailed.make({ ownerId: ada, reason: "too many days" })),
    Story.state(report, { _tag: "Failed", reason: "too many days", ownerId: ada }),
  ),
);

it.effect("the system records that a report is ready", () =>
  story(
    Story.given(report, requested),
    Story.provide(CurrentActor, asSystem),
    Story.when(RecordReportResult.make({ reportId: report.id, result: ready })),
    Story.then(report, ReportReady.make({ ownerId: ada })),
    Story.state(report, { _tag: "Ready", ownerId: ada }),
  ),
);

it.effect("the owner can't record a result", () =>
  story(
    Story.given(report, requested),
    Story.provide(CurrentActor, asAda),
    Story.when(RecordReportResult.make({ reportId: report.id, result: ready })),
    Story.rejected(Forbidden.make({ reason: "Only the system can record a report's result." })),
    Story.then(report),
  ),
);

// Vendors send the same webhook more than once.
it.effect("the first result stands, and later ones change nothing", () =>
  story(
    Story.given(report, requested, ReportReady.make({ ownerId: ada })),
    Story.provide(CurrentActor, asSystem),
    Story.when(RecordReportResult.make({ reportId: report.id, result: ready })),
    Story.when(RecordReportResult.make({ reportId: report.id, result: failed })),
    Story.then(report),
    Story.state(report, { _tag: "Ready" }),
  ),
);

it.effect("a result for a report nobody requested is refused", () =>
  story(
    Story.provide(CurrentActor, asSystem),
    Story.when(RecordReportResult.make({ reportId: report.id, result: ready })),
    Story.rejected(NotRequested.make()),
  ),
);
