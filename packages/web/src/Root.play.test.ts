import type { SignedInUser } from "@app/domain/model";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Ref from "effect/Ref";
import { Router } from "effect/ui";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { AppClient } from "./api.ts";
import { AuthApi, AuthUnavailable, WrongCredentials } from "./Auth/AuthApi.ts";
import { Root, rootProps } from "./Root.ts";
import { AppRoute } from "./routes.ts";

const ada: SignedInUser = { name: "Ada", role: "member" };
const email = "ada@example.com";

/** A server with one account. Its cookie is a Ref, so it outlives a page load as a real one does. */
const AuthTest = Layer.effect(
  AuthApi,
  Effect.gen(function* () {
    const cookie = yield* Ref.make(false);
    return {
      currentUser: cookie.pipe(
        Ref.get,
        Effect.map((signedIn) => (signedIn ? Option.some(ada) : Option.none())),
      ),
      logIn: ({ password }) =>
        password.pipe(Redacted.value, Equal.equals("correct"))
          ? cookie.pipe(Ref.set(true), Effect.as(ada))
          : WrongCredentials.make(),
      logOut: Ref.set(cookie, false),
    };
  }),
);

const AuthDown = Layer.succeed(AuthApi, {
  currentUser: AuthUnavailable.make(),
  logIn: () => AuthUnavailable.make(),
  logOut: AuthUnavailable.make(),
});

const pageAt = (url: string, auth: Layer.Layer<AuthApi>) =>
  Layer.mergeAll(
    Router.memory({ routes: AppRoute, url }),
    auth,
    AppClient.layerAt("http://unused"),
    TestHost.layer(),
  );

const logInLink = HtmlLocator.role("link", { name: "Log in" });
const logInButton = HtmlLocator.role("button", { name: "Log in" });
const logOutButton = HtmlLocator.role("button", { name: "Log out" });
const homeHeading = HtmlLocator.role("heading", { name: "Your next project starts here." });
const url = Effect.map(Router.Router, (router) => router.location().url);

const logIn = Effect.fnUntraced(function* (password: string) {
  const play = yield* HtmlPlay.make(Root, rootProps);
  yield* play.type(HtmlLocator.label("Email"), email);
  yield* play.type(HtmlLocator.label("Password"), password);
  yield* play.submit(HtmlLocator.role("form", { name: "Log in" }));
  return play;
});

it.layer(pageAt("/", AuthTest), { buildPerTest: true })("the home page", (it) => {
  it.effect("offers Log in to someone who is signed out", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Root, rootProps);
      yield* play.expect(logInLink).toExist();
      yield* play.expect(logOutButton).toBeAbsent();
    }),
  );
});

it.layer(pageAt("/login", AuthTest), { buildPerTest: true })("the login page", (it) => {
  it.effect("goes home after logging in, where Log out replaces Log in", () =>
    Effect.gen(function* () {
      const play = yield* logIn("correct");
      yield* play.expect(homeHeading).toExist();
      yield* play.expect(logOutButton).toExist();
      yield* play.expect(Locator.text("Ada")).toExist();
      yield* play.expect(logInLink).toBeAbsent();
      const at = yield* url;
      assert.strictEqual(at, "/");
    }),
  );

  it.effect("logging out brings Log in back", () =>
    Effect.gen(function* () {
      const play = yield* logIn("correct");
      yield* play.click(logOutButton);
      yield* play.expect(logInLink).toExist();
      yield* play.expect(logOutButton).toBeAbsent();
      // The button must end the session on the server, and not only look like it did.
      const auth = yield* AuthApi;
      const user = yield* auth.currentUser;
      assert.isTrue(Option.isNone(user));
    }),
  );

  it.effect("wrong credentials keep you here with an explanation", () =>
    Effect.gen(function* () {
      const play = yield* logIn("wrong");
      yield* play.expect(Locator.text("Wrong email or password.")).toExist();
      yield* play.expect(logInButton).toBeDisabled(false);
      const at = yield* url;
      assert.strictEqual(at, "/login");
    }),
  );
});

it.layer(pageAt("/login", AuthTest), { buildPerTest: true })("coming back", (it) => {
  it.effect("someone already signed in skips the login page", () =>
    Effect.gen(function* () {
      const auth = yield* AuthApi;
      yield* auth.logIn({ email, password: Redacted.make("correct") });
      const play = yield* HtmlPlay.make(Root, rootProps);
      yield* play.expect(logOutButton).toExist();
      const at = yield* url;
      assert.strictEqual(at, "/");
    }),
  );
});

it.layer(pageAt("/", AuthDown), { buildPerTest: true })("when the API is down", (it) => {
  it.effect("says so, instead of pretending you are signed out", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Root, rootProps);
      yield* play.expect(Locator.text("Couldn't check if you're logged in.")).toExist();
      yield* play.expect(logInLink).toBeAbsent();
    }),
  );
});
