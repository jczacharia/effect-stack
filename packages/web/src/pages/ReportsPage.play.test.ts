import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { Router } from "effect/ui";
import { HtmlLocator } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { AppRoute } from "../routes.ts";
import { eventually, goTo, makeWorld, open, pageAt, root } from "../testWorld.ts";

const days = HtmlLocator.label("Days of history");
const newReport = HtmlLocator.role("form", { name: "New report" });
const button = (name: string) => HtmlLocator.role("button", { name });
const url = Effect.map(Router.Router, (router) => router.location().url);

const requestReport = Effect.fnUntraced(function* (
  play: Effect.Success<ReturnType<typeof open>>,
  text: string,
) {
  yield* play.type(days, text);
  yield* play.submit(newReport);
});

describe("reports", () => {
  it.live("asking for one opens its page, which follows it until it is ready", () =>
    Effect.gen(function* () {
      const play = yield* open(makeWorld());
      yield* play.expect(Locator.text("No reports yet")).toExist();
      yield* requestReport(play, "30");
      yield* eventually(play, Locator.text("In progress"));
      yield* eventually(play, button("Simulate ready"));
      const at = yield* url;
      assert.match(at, /^\/reports\/[0-9a-f-]{36}$/);
      yield* play.click(button("Simulate ready"));
      yield* eventually(play, Locator.text("The report is ready."));
      yield* play.expect(button("Simulate ready")).toBeAbsent();
      yield* goTo(AppRoute.Home());
      yield* eventually(play, Locator.text("30 days"));
      yield* eventually(play, Locator.text("Ready"));
    }).pipe(Effect.scoped, Effect.provide(pageAt("/"))),
  );

  it.live("says that it is being requested, until its page opens", () =>
    Effect.gen(function* () {
      const world = makeWorld();
      const play = yield* open(world);
      yield* world.answers.close;
      yield* requestReport(play, "30");
      yield* eventually(play, button("Requesting…"));
      yield* play.expect(button("Requesting…")).toBeDisabled();
      yield* world.answers.open;
      yield* eventually(play, Locator.text("30 days of history"));
    }).pipe(Effect.scoped, Effect.provide(pageAt("/"))),
  );

  it.live("the list says at what time each was requested", () =>
    Effect.gen(function* () {
      const play = yield* open(makeWorld());
      yield* requestReport(play, "30");
      yield* eventually(play, Locator.text("30 days of history"));
      yield* goTo(AppRoute.Home());
      yield* eventually(play, Locator.text(/\d:\d\d/));
    }).pipe(Effect.scoped, Effect.provide(pageAt("/"))),
  );

  it.live("a failed one says why", () =>
    Effect.gen(function* () {
      const play = yield* open(makeWorld());
      yield* requestReport(play, "1");
      yield* eventually(play, button("Simulate failed"));
      yield* play.click(button("Simulate failed"));
      yield* eventually(play, Locator.text("The report failed: simulated failure."));
    }).pipe(Effect.scoped, Effect.provide(pageAt("/"))),
  );

  for (const wrong of ["", "0", "731", "1.5", "many"]) {
    it.effect(`“${wrong}” days is explained, and asks for nothing`, () =>
      Effect.gen(function* () {
        const play = yield* open(makeWorld());
        yield* requestReport(play, wrong);
        yield* play.expect(Locator.text("Enter a whole number from 1 to 730.")).toExist();
        const at = yield* url;
        assert.strictEqual(at, "/");
      }).pipe(Effect.scoped, Effect.provide(pageAt("/"))),
    );
  }

  it.live("simulating is not offered when it is turned off", () =>
    Effect.gen(function* () {
      const world = makeWorld();
      world.settings = { ...world.settings, simulatedWebhooks: false };
      const play = yield* open(world);
      yield* requestReport(play, "30");
      yield* eventually(play, Locator.text("30 days of history"));
      yield* play.expect(button("Simulate ready")).toBeAbsent();
    }).pipe(Effect.scoped, Effect.provide(pageAt("/"))),
  );

  it.live("someone whose session ended is told to log in again", () =>
    Effect.gen(function* () {
      const world = makeWorld();
      const play = yield* open(world);
      world.signedIn = null;
      yield* requestReport(play, "30");
      const loggedOut = "You're logged out. Reload the page to log in again.";
      yield* eventually(play, Locator.text(loggedOut));
    }).pipe(Effect.scoped, Effect.provide(pageAt("/"))),
  );
});

describe("a report that doesn't exist", () => {
  it.effect("looks the same to a member as someone else's", () =>
    Effect.gen(function* () {
      const play = yield* open(makeWorld());
      yield* play.expect(HtmlLocator.role("heading", { name: "Report not found" })).toExist();
    }).pipe(Effect.scoped, Effect.provide(pageAt("/reports/nothing"))),
  );

  it.effect("isn't found by an admin either", () =>
    Effect.gen(function* () {
      const play = yield* open(makeWorld({ signedIn: root }));
      yield* play.expect(HtmlLocator.role("heading", { name: "Report not found" })).toExist();
    }).pipe(Effect.scoped, Effect.provide(pageAt("/reports/nothing"))),
  );
});
