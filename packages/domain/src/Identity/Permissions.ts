import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { Actor } from "./Actor.ts";
import { CurrentActor } from "./CurrentActor.context.ts";
import { Forbidden } from "./Forbidden.rejection.ts";
import { UserId } from "./User.id.ts";

/** Something an actor wants to do, with what the rule for it needs to know. */
export const Action = Schema.TaggedUnion({
  RequestReport: {},
  RecordReportResult: {},
  /** `null` when the report doesn't exist, so that looks the same as not being allowed. */
  ReadReport: { ownerId: Schema.NullOr(UserId) },
  /** Plays the vendor, for demos. */
  SimulateWebhook: { ownerId: Schema.NullOr(UserId) },
  ListPeople: {},
  /** Ends the access of the person with this id. */
  RemoveAccess: { userId: UserId },
});
export type Action = typeof Action.Type;

/**
 * Every permission in the app. `match` needs an answer for each action and each kind of actor, so a
 * new one doesn't compile until someone decides what it may do.
 */
export const isAllowed = (actor: Actor, action: Action): boolean =>
  Action.match(action, {
    RequestReport: () =>
      Actor.match(actor, {
        User: () => true,
        Agent: () => true,
        System: () => false, // nobody would own the report
      }),
    RecordReportResult: () =>
      Actor.match(actor, {
        User: () => false,
        Agent: () => false,
        System: () => true,
      }),
    ReadReport: ({ ownerId }) =>
      Actor.match(actor, {
        User: ({ userId, role }) => role === "admin" || userId === ownerId,
        Agent: ({ userId }) => userId === ownerId,
        System: () => false,
      }),
    SimulateWebhook: ({ ownerId }) =>
      Actor.match(actor, {
        User: ({ userId, role }) => role === "admin" || userId === ownerId,
        Agent: () => false,
        System: () => false,
      }),
    ListPeople: () =>
      Actor.match(actor, {
        User: ({ role }) => role === "admin",
        Agent: () => false,
        System: () => false,
      }),
    RemoveAccess: ({ userId: target }) =>
      Actor.match(actor, {
        // Not their own, so nobody locks themselves out by mistake.
        User: ({ userId, role }) => role === "admin" && userId !== target,
        Agent: () => false,
        System: () => false,
      }),
  });

/** What someone who is refused gets to read. Agents see it too, so it says who could do it. */
const reasons: { readonly [Tag in Action["_tag"]]: string } = {
  RequestReport: "Only a person, or an agent acting for one, can request a report.",
  RecordReportResult: "Only the system can record a report's result.",
  ReadReport: "Only its owner or an admin can see this report.",
  SimulateWebhook: "Only its owner or an admin can simulate a result for this report.",
  ListPeople: "Only an admin can see who uses the app.",
  RemoveAccess: "Only an admin can remove someone's access, and not their own.",
};

/** Refuses with `Forbidden` unless the current actor may do this. Returns the actor. */
export const authorize = Effect.fn("Permissions.authorize")(function* (action: Action) {
  const actor = yield* CurrentActor;
  if (!isAllowed(actor, action)) {
    return yield* Forbidden.make({ reason: reasons[action._tag] });
  }
  return actor;
});

/** The person an actor is, or acts for. Refuses the system, which acts for nobody. */
export const personBehind = (actor: Actor): Effect.Effect<UserId, Forbidden> =>
  Actor.match(actor, {
    User: ({ userId }) => Effect.succeed(userId),
    Agent: ({ userId }) => Effect.succeed(userId),
    System: () => Forbidden.make({ reason: "This needs a person, or an agent acting for one." }),
  });
