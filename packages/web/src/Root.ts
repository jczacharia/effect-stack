import { SignedInUser } from "@app/domain/model";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { Command, Component, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { AuthApi } from "@/Auth/AuthApi";
import { ReloadPage } from "@/browser";
import { Header, Loading, pageClass, PageTitle } from "@/components/Layout";
import { LoadProblem } from "@/components/Problem";
import { LoginPage } from "@/pages/LoginPage";
import { PeoplePage } from "@/pages/PeoplePage";
import { ReportPage } from "@/pages/ReportPage";
import { ReportsPage } from "@/pages/ReportsPage";
import { SettingsPage } from "@/pages/SettingsPage";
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

const page = RootDef.fragment(
  (h, { route, user }: { readonly route: AppRoute; readonly user: SignedInUser }) => {
    // Shown when a page breaks in a way nobody planned for. The console says how.
    const fallback = () => LoadProblem(h, { props: { problem: "Unavailable" } });
    return AppRoute.match(route, {
      Home: () => ReportsPage(h, { props: { user }, fallback }),
      // Keyed, so another report starts its page afresh.
      Report: ({ params }) =>
        ReportPage(h, { key: params.reportId, props: { reportId: params.reportId }, fallback }),
      Settings: () => SettingsPage(h, { fallback }),
      People: () => PeoplePage(h, { props: { user }, fallback }),
      Login: () => Loading(h), // on the way to the home page
      NotFound: () => PageTitle(h, "Page not found"),
    });
  },
);

export const RootNoDeps = RootDef.make({
  init: ($) =>
    $.set({ route: $.props.route, session: Session.Checking() }).run(CheckSession.make()),
  update: {
    // Someone who asks for the login page may know that their session ended, so look again.
    ChangedRoute: ($, { route }) =>
      AppRoute.guards.Login(route) && Session.guards.SignedIn($.model.session)
        ? $.set({ route, session: Session.Checking() }).run(CheckSession.make())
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
    ClickedLogOut: ($) => $.run(LogOut.make()),
    // Nothing the last person saw may stay in the page.
    LoggedOut: ($) => $.run(ReloadPage.make()),
    // Ask again: they may still be signed in, and must not be told otherwise.
    FailedLogOut: ($) => $.evolve({ session: Session.Checking() }).run(CheckSession.make()),
  },
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) => RootMessage.ChangedRoute({ route })),
  ],
  view: (h, { route, session }) =>
    Session.match(session, {
      Checking: () => h.main.class(pageClass).children(Loading(h)),
      // In place of any page, so logging in brings people to the one they asked for.
      SignedOut: () =>
        LoginPage(h, {
          props: {
            error: AppRoute.guards.Login(route)
              ? Option.fromNullishOr(route.search.error)
              : Option.none(),
          },
          onEmit: {
            LoggedIn: ({ user }) => RootMessage.CheckedSession({ user: Option.some(user) }),
          },
        }),
      SignedIn: ({ user }) =>
        h.div.children(
          Header(h, { route, user, onLogOut: RootMessage.ClickedLogOut() }),
          h.main.class(pageClass).children(page(h, { route, user })),
        ),
      Unknown: () =>
        h.main.class(pageClass).children(LoadProblem(h, { props: { problem: "Unavailable" } })),
    }),
});

/** The whole page. The entry module provides what talks to the server, and the Router. */
export const Root = RootNoDeps.pipe(
  Component.provide([CheckSession.layer, LogOut.layer, ReloadPage.layer]),
);
