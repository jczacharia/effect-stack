import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { HtmlLocator } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { AppRoute } from "../routes.ts";
import { goTo, makeWorld, open, pageAt } from "../testWorld.ts";

const button = (name: string) => HtmlLocator.role("button", { name });
const secret = Locator.text("secret-of-key-1");

const createKey = Effect.fnUntraced(function* (
  play: Effect.Success<ReturnType<typeof open>>,
  name: string,
) {
  yield* play.type(HtmlLocator.label("Name"), name);
  yield* play.submit(HtmlLocator.role("form", { name: "New API key" }));
});

describe("API keys", () => {
  it.effect("a new key is shown once, and is gone when you come back", () =>
    Effect.gen(function* () {
      const play = yield* open(makeWorld());
      yield* play.expect(Locator.text("You have no API keys")).toExist();
      yield* createKey(play, " my script ");
      yield* play.expect(secret).toExist();
      yield* play.expect(Locator.text("my script")).toExist();
      yield* goTo(AppRoute.Home());
      yield* play.expect(HtmlLocator.role("heading", { name: "Reports" })).toExist();
      yield* goTo(AppRoute.Settings());
      yield* play.expect(Locator.text("my script")).toExist();
      yield* play.expect(secret).toBeAbsent();
    }).pipe(Effect.scoped, Effect.provide(pageAt("/settings"))),
  );

  it.effect("deleting one asks first", () =>
    Effect.gen(function* () {
      const world = makeWorld();
      const play = yield* open(world);
      yield* createKey(play, "my script");
      yield* play.click(button("Delete my script"));
      yield* play.expect(HtmlLocator.role("alertdialog")).toExist();
      yield* play.click(button("Cancel"));
      assert.lengthOf(world.keys, 1);
      yield* play.click(button("Delete my script"));
      yield* play.click(button("Delete"));
      assert.lengthOf(world.keys, 0);
      yield* play.expect(Locator.text("You have no API keys")).toExist();
    }).pipe(Effect.scoped, Effect.provide(pageAt("/settings"))),
  );

  for (const wrong of ["", "   ", "x".repeat(33)]) {
    it.effect(`the name “${wrong}” is explained, and makes no key`, () =>
      Effect.gen(function* () {
        const world = makeWorld();
        const play = yield* open(world);
        yield* createKey(play, wrong);
        yield* play.expect(Locator.text("Enter a name of 1 to 32 characters.")).toExist();
        assert.lengthOf(world.keys, 0);
      }).pipe(Effect.scoped, Effect.provide(pageAt("/settings"))),
    );
  }

  it.effect("says when the server is down", () =>
    Effect.gen(function* () {
      const world = makeWorld();
      const play = yield* open(world);
      world.down = true;
      yield* createKey(play, "my script");
      yield* play.expect(Locator.text("The server didn't answer. Try again.")).toExist();
    }).pipe(Effect.scoped, Effect.provide(pageAt("/settings"))),
  );
});
