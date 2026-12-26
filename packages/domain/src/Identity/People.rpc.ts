import * as Rpc from "effect/rpc/Rpc";
import * as RpcGroup from "effect/rpc/RpcGroup";
import * as Schema from "effect/Schema";
import { Role } from "./Actor.ts";
import { Forbidden } from "./Forbidden.rejection.ts";
import { Session } from "./Session.middleware.ts";
import { UserId } from "./User.id.ts";

/** Someone who has signed in at least once. */
export const Person = Schema.Struct({
  id: UserId,
  name: Schema.String,
  email: Schema.String,
  role: Role,
  /** False once an admin removed them. */
  hasAccess: Schema.Boolean,
  joinedAt: Schema.DateTimeUtcFromMillis,
});
export type Person = typeof Person.Type;

/** Nobody has this id. */
export class NoSuchPerson extends Schema.TaggedError<
  NoSuchPerson,
  { readonly brand: unique symbol }
>()("NoSuchPerson", {}) {}

/** Something failed partway. Calling again is safe, and finishes the job. */
export class PeopleUnavailable extends Schema.TaggedError<
  PeopleUnavailable,
  { readonly brand: unique symbol }
>()("PeopleUnavailable", {}) {}

/** What clients may do with the people who use the app. */
export class PeopleRpcs extends RpcGroup.make(
  /** The newest people. `more` says that there are others. */
  Rpc.make("ListPeople", {
    success: Schema.Struct({ people: Schema.Array(Person), more: Schema.Boolean }),
    error: Schema.Union([Forbidden, PeopleUnavailable]),
  }),
  /** Ends someone's access for good: they are signed out, and their keys stop working. */
  Rpc.make("RemoveAccess", {
    payload: { userId: UserId },
    error: Schema.Union([Forbidden, NoSuchPerson, PeopleUnavailable]),
  }),
).middleware(Session) {}
