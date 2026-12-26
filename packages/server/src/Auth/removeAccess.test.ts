import { UserId } from "@app/domain/Identity/User.id";
import { ReportRequestId } from "@app/domain/Report/ReportRequest.id";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as Schema from "effect/Schema";
import { LOCAL_USER } from "./LocalUser.ts";
import {
  bearer,
  change,
  createKey,
  logIn,
  peopleWith,
  reportsWith,
  served,
  type Tables,
} from "./testServer.ts";

const MEMBER = "member@example.com";

const Rows = Schema.Array(Schema.Struct({ id: UserId, email: Schema.String }));

const idOf = Effect.fnUntraced(function* (tables: Tables, email: string) {
  const people = yield* Schema.decodeUnknownEffect(Rows)(tables["user"]);
  return yield* Effect.fromNullishOr(people.find((person) => person.email === email)?.id);
});

/** A member with a key, and an admin. Only one address can log in, so they take turns using it. */
const twoPeople = Effect.fnUntraced(function* (tables: Tables) {
  const member = yield* logIn;
  const { key } = yield* createKey(member.cookie);
  change(tables, "user", { email: MEMBER });
  const admin = yield* logIn;
  return {
    member: { id: yield* idOf(tables, MEMBER), cookie: member.cookie, key },
    admin: { id: yield* idOf(tables, LOCAL_USER.email), cookie: admin.cookie },
  };
});

/** What the Reports Api says to someone with these headers. */
const reportsAnswer = Effect.fnUntraced(function* (headers: Record<string, string>) {
  const reports = yield* reportsWith(headers);
  const reportId = ReportRequestId.make("report-1");
  const refused = yield* Effect.flip(reports.ReportStatus.get(reportId));
  return refused._tag;
});

const signIn = Effect.gen(function* () {
  const client = yield* HttpClient.HttpClient;
  const response = yield* client.execute(
    HttpClientRequest.post("/api/auth/sign-in/email").pipe(
      HttpClientRequest.bodyJsonUnsafe({ email: MEMBER, password: LOCAL_USER.password }),
    ),
  );
  return response.status;
});

const world = (tables: Tables) => served(tables, [LOCAL_USER.email]);

describe("removing someone's access", () => {
  it.effect("ends their sessions and keys, and they can't sign in again", () => {
    const tables: Tables = {};
    return Effect.gen(function* () {
      const { member, admin } = yield* twoPeople(tables);
      assert.strictEqual(yield* signIn, 200);
      const people = yield* peopleWith({ cookie: admin.cookie });
      yield* people.RemoveAccess({ userId: member.id });
      const byCookie = yield* reportsAnswer({ cookie: member.cookie });
      assert.strictEqual(byCookie, "Unauthorized");
      const byKey = yield* reportsAnswer(bearer(member.key));
      assert.strictEqual(byKey, "Unauthorized");
      assert.strictEqual(yield* signIn, 403);
      // Only the admin's session is left.
      assert.lengthOf(tables["session"] ?? [], 1);
      assert.lengthOf(tables["apikey"] ?? [], 0);
    }).pipe(Effect.scoped, Effect.provide(world(tables)));
  });

  it.effect("leaves everyone else alone", () => {
    const tables: Tables = {};
    return Effect.gen(function* () {
      const { member, admin } = yield* twoPeople(tables);
      yield* createKey(admin.cookie);
      const people = yield* peopleWith({ cookie: admin.cookie });
      yield* people.RemoveAccess({ userId: member.id });
      assert.lengthOf(tables["apikey"] ?? [], 1);
      const unknown = yield* Effect.flip(people.RemoveAccess({ userId: UserId.make("nobody") }));
      assert.strictEqual(unknown._tag, "NoSuchPerson");
    }).pipe(Effect.scoped, Effect.provide(world(tables)));
  });

  it.effect("when the last part fails, the ban holds, and running it again finishes", () => {
    const tables: Tables = {};
    return Effect.gen(function* () {
      const { member, admin } = yield* twoPeople(tables);
      const people = yield* peopleWith({ cookie: admin.cookie });
      const keys = tables["apikey"] ?? [];
      // Reading the table fails, as when the database goes down partway.
      tables["apikey"] = Object.assign([], { filter: null });
      const failed = yield* Effect.flip(people.RemoveAccess({ userId: member.id }));
      assert.strictEqual(failed._tag, "PeopleUnavailable");
      tables["apikey"] = keys;
      const byKey = yield* reportsAnswer(bearer(member.key));
      assert.strictEqual(byKey, "Unauthorized");
      assert.strictEqual(yield* signIn, 403);
      yield* people.RemoveAccess({ userId: member.id });
      assert.lengthOf(tables["apikey"] ?? [], 0);
    }).pipe(Effect.scoped, Effect.provide(world(tables)));
  });

  it.effect("is refused to a member, an admin's agent, a stranger, and for yourself", () => {
    const tables: Tables = {};
    return Effect.gen(function* () {
      const { member, admin } = yield* twoPeople(tables);
      const adminKey = yield* createKey(admin.cookie);
      const attempts = [
        [{ cookie: member.cookie }, admin.id, "Forbidden"],
        [bearer(adminKey.key), member.id, "Forbidden"],
        [{}, member.id, "Unauthorized"],
        [{ cookie: admin.cookie }, admin.id, "Forbidden"],
      ] as const;
      for (const [headers, userId, answer] of attempts) {
        const people = yield* peopleWith(headers);
        const refused = yield* Effect.flip(people.RemoveAccess({ userId }));
        assert.strictEqual(refused._tag, answer);
      }
      assert.lengthOf(tables["apikey"] ?? [], 2);
    }).pipe(Effect.scoped, Effect.provide(world(tables)));
  });
});
