import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { Actor } from "./Actor.ts";
import { ApiKeyId } from "./ApiKey.id.ts";
import { CurrentActor } from "./CurrentActor.context.ts";
import { Forbidden } from "./Forbidden.rejection.ts";
import { Action, authorize, isAllowed, personBehind } from "./Permissions.ts";
import { UserId } from "./User.id.ts";

const ada = UserId.make("ada");
const root = UserId.make("root");
const keyId = ApiKeyId.make("key-1");

const { User, Agent, System } = Actor.cases;

// Every action, on Ada or on a report that belongs to her.
const actions = {
  RequestReport: Action.cases.RequestReport.make({}),
  RecordReportResult: Action.cases.RecordReportResult.make({}),
  ReadReport: Action.cases.ReadReport.make({ ownerId: ada }),
  SimulateWebhook: Action.cases.SimulateWebhook.make({ ownerId: ada }),
  ListPeople: Action.cases.ListPeople.make({}),
  RemoveAccess: Action.cases.RemoveAccess.make({ userId: ada }),
} satisfies { readonly [Tag in Action["_tag"]]: Action }; // a new action must be added here

type Row = readonly [
  who: string,
  actor: Actor,
  allowed: { readonly [Tag in Action["_tag"]]: boolean }, // and needs an answer in every row
];

const yes = true;
const no = false;

// prettier-ignore
const table: ReadonlyArray<Row> = [
  ["the owner", User.make({ userId: ada, role: "member" }), { RequestReport: yes, RecordReportResult: no, ReadReport: yes, SimulateWebhook: yes, ListPeople: no, RemoveAccess: no }],
  ["another member", User.make({ userId: UserId.make("bob"), role: "member" }), { RequestReport: yes, RecordReportResult: no, ReadReport: no, SimulateWebhook: no, ListPeople: no, RemoveAccess: no }],
  ["an admin", User.make({ userId: root, role: "admin" }), { RequestReport: yes, RecordReportResult: no, ReadReport: yes, SimulateWebhook: yes, ListPeople: yes, RemoveAccess: yes }],
  ["the owner's agent", Agent.make({ userId: ada, keyId }), { RequestReport: yes, RecordReportResult: no, ReadReport: yes, SimulateWebhook: no, ListPeople: no, RemoveAccess: no }],
  ["an admin's agent", Agent.make({ userId: root, keyId }), { RequestReport: yes, RecordReportResult: no, ReadReport: no, SimulateWebhook: no, ListPeople: no, RemoveAccess: no }],
  ["the system", System.make({}), { RequestReport: no, RecordReportResult: yes, ReadReport: no, SimulateWebhook: no, ListPeople: no, RemoveAccess: no }],
];

for (const [who, actor, allowed] of table) {
  it(`${who} may do exactly what the table says`, () => {
    assert.deepStrictEqual(
      {
        RequestReport: isAllowed(actor, actions.RequestReport),
        RecordReportResult: isAllowed(actor, actions.RecordReportResult),
        ReadReport: isAllowed(actor, actions.ReadReport),
        SimulateWebhook: isAllowed(actor, actions.SimulateWebhook),
        ListPeople: isAllowed(actor, actions.ListPeople),
        RemoveAccess: isAllowed(actor, actions.RemoveAccess),
      },
      allowed,
    );
  });
}

it("an admin can't remove their own access", () => {
  const admin = User.make({ userId: root, role: "admin" });
  assert.isFalse(isAllowed(admin, Action.cases.RemoveAccess.make({ userId: root })));
});

it("only an admin may read a report that doesn't exist, so nobody else can tell", () => {
  const missing = Action.cases.ReadReport.make({ ownerId: null });
  const allowed = table.filter(([, actor]) => isAllowed(actor, missing)).map(([who]) => who);
  assert.deepStrictEqual(allowed, ["an admin"]);
});

it.effect("authorize returns the actor when allowed", () =>
  Effect.gen(function* () {
    const admin = User.make({ userId: root, role: "admin" });
    const actor = yield* authorize(actions.ReadReport).pipe(
      Effect.provideService(CurrentActor, admin),
    );
    assert.deepStrictEqual(actor, admin);
  }),
);

it.effect("authorize refuses with a reason", () =>
  Effect.gen(function* () {
    const refused = yield* authorize(actions.ReadReport).pipe(
      Effect.provideService(CurrentActor, Agent.make({ userId: root, keyId })),
      Effect.flip,
    );
    assert.deepStrictEqual(
      refused,
      Forbidden.make({ reason: "Only its owner or an admin can see this report." }),
    );
  }),
);

it.effect("personBehind finds who a user or an agent acts for, and refuses the system", () =>
  Effect.gen(function* () {
    const person = yield* personBehind(User.make({ userId: ada, role: "member" }));
    const behindAgent = yield* personBehind(Agent.make({ userId: ada, keyId }));
    const refused = yield* Effect.flip(personBehind(System.make({})));
    assert.deepStrictEqual([person, behindAgent], [ada, ada]);
    assert.instanceOf(refused, Forbidden);
  }),
);
