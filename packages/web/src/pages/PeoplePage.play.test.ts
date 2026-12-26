import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { HtmlLocator } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { ada, makeWorld, open, pageAt, root } from "../testWorld.ts";

const button = (name: string) => HtmlLocator.role("button", { name });

describe("people", () => {
  it.effect("an admin removes someone's access, after confirming it", () =>
    Effect.gen(function* () {
      const world = makeWorld({ signedIn: root });
      const play = yield* open(world);
      yield* play.expect(Locator.text("ada@example.com")).toExist();
      yield* play.click(button("Remove access for Ada"));
      yield* play.expect(HtmlLocator.role("alertdialog")).toExist();
      yield* play.click(button("Remove access"));
      yield* play.expect(Locator.text("No access")).toExist();
      yield* play.expect(button("Remove access for Ada")).toBeAbsent();
      const after = world.people.find(({ id }) => id === ada.id);
      assert.strictEqual(after?.hasAccess, false);
    }).pipe(Effect.scoped, Effect.provide(pageAt("/people"))),
  );

  it.effect("a member who knows the address is refused", () =>
    Effect.gen(function* () {
      const play = yield* open(makeWorld());
      yield* play.expect(Locator.text("You don't have access to this.")).toExist();
      yield* play.expect(Locator.text("ada@example.com")).toBeAbsent();
    }).pipe(Effect.scoped, Effect.provide(pageAt("/people"))),
  );

  it.effect("nobody is offered to remove their own access", () =>
    Effect.gen(function* () {
      const play = yield* open(makeWorld({ signedIn: root }));
      yield* play.expect(Locator.text("root@example.com")).toExist();
      yield* play.expect(button("Remove access for Root")).toBeAbsent();
    }).pipe(Effect.scoped, Effect.provide(pageAt("/people"))),
  );
});
