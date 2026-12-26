import { assert, describe, it } from "@effect/vitest";
import * as Array from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { MAX_PEOPLE } from "./listPeople.ts";
import { LOCAL_USER } from "./LocalUser.ts";
import { bearer, change, createKey, logIn, rpcsWith, served, type Tables } from "./testServer.ts";

/** Better Auth keeps dates as `Date`. */
const LONG_AGO = DateTime.toDateUtc(DateTime.makeUnsafe(0));

const world = (tables: Tables) => served(tables, [LOCAL_USER.email]);

describe("the list of people", () => {
  it.effect("shows an admin everyone, with their role and whether they still have access", () => {
    const tables: Tables = {};
    return Effect.gen(function* () {
      yield* logIn;
      change(tables, "user", { email: "member@example.com", createdAt: LONG_AGO });
      const admin = yield* logIn;
      const rpcs = yield* rpcsWith({ cookie: admin.cookie });
      const { people, more } = yield* rpcs.ListPeople();
      assert.isFalse(more);
      assert.deepStrictEqual(
        people.map(({ email, role, hasAccess }) => ({ email, role, hasAccess })),
        [
          { email: LOCAL_USER.email, role: "admin", hasAccess: true },
          { email: "member@example.com", role: "member", hasAccess: true },
        ],
      );
      const member = yield* Effect.fromNullishOr(people[1]);
      yield* rpcs.RemoveAccess({ userId: member.id });
      const after = yield* rpcs.ListPeople();
      assert.deepStrictEqual(
        after.people.map(({ hasAccess }) => hasAccess),
        [true, false],
      );
    }).pipe(Effect.scoped, Effect.provide(world(tables)));
  });

  it.effect("says when there are more people than it shows", () => {
    const tables: Tables = {};
    return Effect.gen(function* () {
      const admin = yield* logIn;
      const others = Array.makeBy(MAX_PEOPLE, (n) => ({
        id: `person-${n}`,
        name: `Person ${n}`,
        email: `person-${n}@example.com`,
        emailVerified: true,
        createdAt: LONG_AGO,
      }));
      tables["user"] = [...(tables["user"] ?? []), ...others];
      const rpcs = yield* rpcsWith({ cookie: admin.cookie });
      const { people, more } = yield* rpcs.ListPeople();
      assert.lengthOf(people, MAX_PEOPLE);
      assert.isTrue(more);
    }).pipe(Effect.scoped, Effect.provide(world(tables)));
  });

  it.effect("is refused to a member and to an admin's agent", () => {
    const tables: Tables = {};
    return Effect.gen(function* () {
      const member = yield* logIn;
      change(tables, "user", { email: "member@example.com" });
      const admin = yield* logIn;
      const { key } = yield* createKey(admin.cookie);
      for (const headers of [{ cookie: member.cookie }, bearer(key)]) {
        const rpcs = yield* rpcsWith(headers);
        const refused = yield* Effect.flip(rpcs.ListPeople());
        assert.strictEqual(refused._tag, "Forbidden");
      }
    }).pipe(Effect.scoped, Effect.provide(world(tables)));
  });

  it.effect("says so when the database is down", () => {
    const tables: Tables = {};
    return Effect.gen(function* () {
      const admin = yield* logIn;
      const rpcs = yield* rpcsWith({ cookie: admin.cookie });
      // The session is still read by id, and listing everyone breaks.
      change(tables, "user", { createdAt: "not a date" });
      const failed = yield* Effect.flip(rpcs.ListPeople());
      assert.strictEqual(failed._tag, "PeopleUnavailable");
    }).pipe(Effect.scoped, Effect.provide(world(tables)));
  });
});
