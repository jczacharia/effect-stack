import { SignedInUser } from "@app/domain/model";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { Command, Component, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { App } from "@/App";
import { AuthApi } from "@/Auth/AuthApi";
import { LoginPage } from "@/Auth/LoginPage";
import { Button, buttonClass } from "@/components/ui/button";
import { AppRoute } from "@/routes";

// MODEL

/** What the server last told us. `Unknown` is not `SignedOut`: the server didn't answer. */
const Session = UiSchema.TaggedEnum({
  Checking: {},
  SignedOut: {},
  SignedIn: { user: SignedInUser },
  Unknown: {},
});

const RootModel = Schema.Struct({ route: AppRoute, session: Session });

// MESSAGE

export const RootMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
  CheckedSession: { user: Schema.Option(SignedInUser) },
  FailedCheckSession: {},
  LoggedIn: { user: SignedInUser },
  ClickedLogOut: {},
  LoggedOut: {},
  FailedLogOut: {},
});

// COMMAND

export class CheckSession extends Command.Service<CheckSession>()("app/CheckSession", {
  success: RootMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const auth = yield* AuthApi;
      return () =>
        auth.currentUser.pipe(
          Effect.map((user) => RootMessage.CheckedSession({ user })),
          Effect.orElseSucceed(() => RootMessage.FailedCheckSession()),
        );
    }),
  );
}

export class LogOut extends Command.Service<LogOut>()("app/LogOut", { success: RootMessage }) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const auth = yield* AuthApi;
      return () =>
        auth.logOut.pipe(
          Effect.as(RootMessage.LoggedOut()),
          Effect.orElseSucceed(() => RootMessage.FailedLogOut()),
        );
    }),
  );
}

// COMPONENT

const RootDef = Html.component({
  name: "Root",
  props: Schema.Struct({ route: AppRoute }),
  model: RootModel,
  message: RootMessage,
});

export const rootProps = AppRoute.pipe(
  Router.currentRoute,
  Effect.map((route) => ({ route })),
);

const goHome = Router.replace(AppRoute, AppRoute.Home()).pipe(Command.asNoop);

const accountBar = RootDef.fragment((h, session: typeof Session.Type) =>
  h.header
    .class("mx-auto flex h-16 max-w-2xl items-center justify-end gap-3 px-6 text-sm")
    .children(
      ...Session.match(session, {
        Checking: () => [],
        SignedOut: () => [
          h.a
            .attr("href", AppRoute.Login.href())
            .class(buttonClass({ variant: "outline" }))
            .children("Log in"),
        ],
        SignedIn: ({ user }) => [
          h.span.class("text-muted-foreground").children(user.name),
          Button(h, { onPress: RootMessage.ClickedLogOut(), variant: "outline" }).children(
            "Log out",
          ),
        ],
        Unknown: () => [
          h.span
            .class("text-destructive")
            .attr("role", "alert")
            .children("Couldn't check if you're logged in."),
        ],
      }),
    ),
);

export const RootNoDeps = RootDef.make({
  init: ($) =>
    $.set({ route: $.props.route, session: Session.Checking() }).run(CheckSession.make()),
  update: {
    ChangedRoute: ($, { route }) =>
      AppRoute.guards.Login(route) && Session.guards.SignedIn($.model.session)
        ? $.evolve({ route: AppRoute.Home() }).run(goHome)
        : $.evolve({ route }),
    CheckedSession: ($, { user }) =>
      Option.match(user, {
        onNone: () => $.evolve({ session: Session.SignedOut() }),
        onSome: (user) =>
          AppRoute.guards.Login($.model.route)
            ? $.set({ route: AppRoute.Home(), session: Session.SignedIn({ user }) }).run(goHome)
            : $.evolve({ session: Session.SignedIn({ user }) }),
      }),
    FailedCheckSession: ($) => $.evolve({ session: Session.Unknown() }),
    LoggedIn: ($, { user }) =>
      $.set({ route: AppRoute.Home(), session: Session.SignedIn({ user }) }).run(goHome),
    ClickedLogOut: ($) => $.run(LogOut.make()),
    LoggedOut: ($) => $.evolve({ session: Session.SignedOut() }).run(goHome),
    // Ask again: they may still be signed in, and must not be told otherwise.
    FailedLogOut: ($) => $.evolve({ session: Session.Checking() }).run(CheckSession.make()),
  },
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) => RootMessage.ChangedRoute({ route })),
  ],
  view: (h, model) =>
    h.div.children(
      accountBar(h, model.session),
      AppRoute.match(model.route, {
        Home: () => App(h, {}),
        Login: () =>
          LoginPage(h, { onEmit: { LoggedIn: ({ user }) => RootMessage.LoggedIn({ user }) } }),
        NotFound: () =>
          h.main
            .class("mx-auto max-w-2xl px-6 py-24")
            .children(h.h1.class("text-2xl font-semibold").children("Page not found")),
      }),
    ),
});

/** The whole page. The entry module provides `AppClient`, `AuthApi` and the Router. */
export const Root = RootNoDeps.pipe(Component.provide([CheckSession.layer, LogOut.layer]));
