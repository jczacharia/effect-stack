import { Story } from "@alchemy.run/domain/Story";
import { it } from "@effect/vitest";
import { Actor } from "../Identity/Actor.ts";
import { ApiKeyId } from "../Identity/ApiKey.id.ts";
import { CurrentActor } from "../Identity/CurrentActor.context.ts";
import { Forbidden } from "../Identity/Forbidden.rejection.ts";
import { UserId } from "../Identity/User.id.ts";
import { Reports } from "../Reports.model.ts";
import { ReportRequest } from "./ReportRequest.aggregate.ts";
import { AlreadyRequested, ReportRequested, RequestReport } from "./RequestReport.command.ts";

const story = Story.make(Reports);
const report = ReportRequest.ref("r-1");

const ada = UserId.make("ada");
const asAda = Actor.cases.User.make({ userId: ada, role: "member" });
const asAgent = Actor.cases.Agent.make({ userId: ada, keyId: ApiKeyId.make("key-1") });
const asBob = Actor.cases.User.make({ userId: UserId.make("bob"), role: "member" });
const asSystem = Actor.cases.System.make({});

const forbidden = new Forbidden({
  reason: "Only a person, or an agent acting for one, can request a report.",
});
const requested = new ReportRequested({ days: 90, ownerId: ada, requestedBy: asAda });

it.effect("a user owns the report they request", () =>
  story(
    Story.provide(CurrentActor, asAda),
    Story.when(new RequestReport({ reportId: report.id, days: 90 })),
    Story.then(report, requested),
    Story.state(report, { _tag: "Requested", days: 90, ownerId: ada }),
  ),
);

it.effect("an agent's report belongs to its user, and records which key asked", () =>
  story(
    Story.provide(CurrentActor, asAgent),
    Story.when(new RequestReport({ reportId: report.id, days: 90 })),
    Story.then(report, new ReportRequested({ days: 90, ownerId: ada, requestedBy: asAgent })),
    Story.state(report, { ownerId: ada }),
  ),
);

it.effect("the system can't request a report, because nobody would own it", () =>
  story(
    Story.provide(CurrentActor, asSystem),
    Story.when(new RequestReport({ reportId: report.id, days: 90 })),
    Story.rejected(forbidden),
    Story.then(report),
  ),
);

it.effect("requesting the same report again is refused, and its owner stays", () =>
  story(
    Story.given(report, requested),
    Story.provide(CurrentActor, asBob),
    Story.when(new RequestReport({ reportId: report.id, days: 30 })),
    Story.rejected(new AlreadyRequested()),
    Story.state(report, { _tag: "Requested", days: 90, ownerId: ada }),
  ),
);

// Otherwise the answer would tell someone without permission that the report exists.
it.effect("permission is checked before anything else", () =>
  story(
    Story.given(report, requested),
    Story.provide(CurrentActor, asSystem),
    Story.when(new RequestReport({ reportId: report.id, days: 30 })),
    Story.rejected(forbidden),
  ),
);
