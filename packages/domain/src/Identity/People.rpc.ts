import * as Rpc from "effect/rpc/Rpc";
import * as RpcGroup from "effect/rpc/RpcGroup";
import * as Schema from "effect/Schema";
import { Forbidden } from "./Forbidden.rejection.ts";
import { Session } from "./Session.middleware.ts";
import { UserId } from "./User.id.ts";

export const PEOPLE_PATH = "/api/people";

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
  /** Ends someone's access for good: they are signed out, and their keys stop working. */
  Rpc.make("RemoveAccess", {
    payload: { userId: UserId },
    error: Schema.Union([Forbidden, NoSuchPerson, PeopleUnavailable]),
  }),
).middleware(Session) {}
