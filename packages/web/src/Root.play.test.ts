import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { Router } from "effect/ui";
import { HtmlLocator } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { AppRoute } from "./routes.ts";
import { ada, goTo, makeWorld, open, pageAt, root } from "./testWorld.ts";

const logInHeading = HtmlLocator.role("heading", { name: "Log in" });
const logInForm = HtmlLocator.role("form", { name: "Log in" });
const googleButton = HtmlLocator.role("button", { name: "Continue with Google" });
const logOutButton = HtmlLocator.role("button", { name: "Log out" });
const peopleLink = HtmlLocator.role("link", { name: "People" });
const heading = (name: string) => HtmlLocator.role("heading", { name });
const url = Effect.map(Router.Router, (router) => router.location().url);

const logIn = Effect.fnUntraced(function* (
  play: Effect.Success<ReturnType<typeof open>>,
  password: string,
) {
  yield* play.type(HtmlLocator.label("Email"), "ada@example.com");
  yield* play.type(HtmlLocator.label("Password"), password);
  yield* play.submit(logInForm);
});

describe("logging in", () => {
  it.effect("someone who is signed out sees only the login page, whatever they ask for", () =>
    Effect.gen(function* () {
      const play = yield* open(makeWorld({ signedIn: null }));
      yield* play.expect(logInHeading).toExist();
      yield* play.expect(logOutButton).toBeAbsent();
      yield* play.expect(heading("Settings")).toBeAbsent();
    }).pipe(Effect.scoped, Effect.provide(pageAt("/settings"))),
  );

  it.effect("brings them to the page they asked for", () =>
    Effect.gen(function* () {
      const play = yield* open(makeWorld({ signedIn: null }));
      yield* logIn(play, "correct");
      yield* play.expect(heading("Settings")).toExist();
      yield* play.expect(Locator.text("Ada")).toExist();
      const at = yield* url;
      assert.strictEqual(at, "/settings");
    }).pipe(Effect.scoped, Effect.provide(pageAt("/settings"))),
  );

  it.effect("on the login page itself brings them home", () =>
    Effect.gen(function* () {
      const play = yield* open(makeWorld({ signedIn: null }));
      yield* logIn(play, "correct");
      yield* play.expect(heading("Reports")).toExist();
      const at = yield* url;
      assert.strictEqual(at, "/");
    }).pipe(Effect.scoped, Effect.provide(pageAt("/login"))),
  );

  it.effect("with a wrong password explains it, and lets them try again", () =>
    Effect.gen(function* () {
      const play = yield* open(makeWorld({ signedIn: null }));
      yield* logIn(play, "wrong");
      yield* play.expect(Locator.text("Wrong email or password.")).toExist();
      yield* play.expect(HtmlLocator.role("button", { name: "Log in" })).toBeDisabled(false);
    }).pipe(Effect.scoped, Effect.provide(pageAt("/login"))),
  );

  it.effect("offers only what is turned on", () =>
    Effect.gen(function* () {
      const world = makeWorld({ signedIn: null });
      world.settings = { ...world.settings, googleEnabled: true, passwordEnabled: false };
      const play = yield* open(world);
      yield* play.expect(logInForm).toBeAbsent();
      yield* play.click(googleButton);
      assert.isTrue(world.leftForGoogle);
    }).pipe(Effect.scoped, Effect.provide(pageAt("/login"))),
  );

  it.effect("says when Google signed in an account that has no access", () =>
    Effect.gen(function* () {
      const play = yield* open(makeWorld({ signedIn: null }));
      const refused = "This Google account does not have access. Try another one.";
      yield* play.expect(Locator.text(refused)).toExist();
    }).pipe(Effect.scoped, Effect.provide(pageAt("/login?error=account_not_allowed"))),
  );

  it.effect("someone already signed in skips the login page", () =>
    Effect.gen(function* () {
      const play = yield* open(makeWorld());
      yield* play.expect(heading("Reports")).toExist();
      const at = yield* url;
      assert.strictEqual(at, "/");
    }).pipe(Effect.scoped, Effect.provide(pageAt("/login"))),
  );
});

describe("signed in", () => {
  it.effect("logging out ends the session on the server, and clears the page", () =>
    Effect.gen(function* () {
      const world = makeWorld();
      const play = yield* open(world);
      yield* play.click(logOutButton);
      assert.isNull(world.signedIn);
      assert.strictEqual(world.reloads, 1);
    }).pipe(Effect.scoped, Effect.provide(pageAt("/"))),
  );

  it.effect("someone whose session ended can go to the login page", () =>
    Effect.gen(function* () {
      const world = makeWorld();
      const play = yield* open(world);
      yield* play.expect(logOutButton).toExist();
      world.signedIn = null;
      yield* goTo(AppRoute.Login({}));
      yield* play.expect(logInHeading).toExist();
    }).pipe(Effect.scoped, Effect.provide(pageAt("/"))),
  );

  it.effect("only an admin sees the link to People", () =>
    Effect.gen(function* () {
      const member = yield* open(makeWorld({ signedIn: ada }));
      yield* member.expect(peopleLink).toBeAbsent();
    }).pipe(Effect.scoped, Effect.provide(pageAt("/"))),
  );

  it.effect("an admin sees the link to People", () =>
    Effect.gen(function* () {
      const admin = yield* open(makeWorld({ signedIn: root }));
      yield* admin.expect(peopleLink).toExist();
    }).pipe(Effect.scoped, Effect.provide(pageAt("/"))),
  );

  it.effect("an address that doesn't exist says so", () =>
    Effect.gen(function* () {
      const play = yield* open(makeWorld());
      yield* play.expect(heading("Page not found")).toExist();
    }).pipe(Effect.scoped, Effect.provide(pageAt("/nowhere"))),
  );

  it.effect("when the server is down, it says so instead of pretending you are signed out", () =>
    Effect.gen(function* () {
      const world = makeWorld({ down: true });
      const play = yield* open(world);
      yield* play.expect(logInHeading).toBeAbsent();
      yield* play.click(HtmlLocator.role("button", { name: "Reload the page" }));
      assert.strictEqual(world.reloads, 1);
    }).pipe(Effect.scoped, Effect.provide(pageAt("/"))),
  );
});
