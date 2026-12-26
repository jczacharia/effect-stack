import { SignedInUser } from "@app/domain/model";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { Command, Component, Head, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { GetAppSettings } from "@/AppSettings";
import { AuthApi } from "@/Auth/AuthApi";
import { Alert } from "@/components/Layout";
import { Answer } from "@/components/Problem";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

// MODEL

const Attempt = UiSchema.TaggedEnum({
  Idle: {},
  /** Google sent them back without signing them in, and this says why. */
  GoogleFailed: { error: Schema.String },
  Sending: {},
  Refused: {},
  Unavailable: {},
});
type Attempt = typeof Attempt.Type;

const LoginModel = Schema.Struct({
  email: Schema.String,
  password: Schema.Redacted(Schema.String), // hidden in DevTools and logs
  attempt: Attempt,
});

// MESSAGE

export const LoginMessage = UiSchema.TaggedEnum({
  ChangedEmail: { value: Schema.String },
  ChangedPassword: { value: Schema.Redacted(Schema.String) },
  Submitted: {},
  ClickedGoogle: {},
  Succeeded: { user: SignedInUser },
  WasRefused: {},
  WasUnavailable: {},
});

export const LoginEvents = UiSchema.TaggedEnum({ LoggedIn: { user: SignedInUser } });

// COMMAND

export class LogIn extends Command.Service<LogIn>()("app/LogIn", {
  args: { email: Schema.String, password: Schema.Redacted(Schema.String) },
  success: LoginMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const auth = yield* AuthApi;
      return (credentials) =>
        auth.logIn(credentials).pipe(
          Effect.map((user) => LoginMessage.Succeeded({ user })),
          Effect.catchTags({
            WrongCredentials: () => Effect.succeed(LoginMessage.WasRefused()),
            AuthUnavailable: () => Effect.succeed(LoginMessage.WasUnavailable()),
          }),
        );
    }),
  );
}

/** Leaves this page for Google's, so only a failure comes back. */
export class LogInWithGoogle extends Command.Service<LogInWithGoogle>()("app/LogInWithGoogle", {
  success: Schema.Union([LoginMessage, Component.Noop]),
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      AuthApi,
      (auth) => () =>
        auth.logInWithGoogle.pipe(
          Effect.as(Component.noop),
          Effect.orElseSucceed(() => LoginMessage.WasUnavailable()),
        ),
    ),
  );
}

// VIEW

/** Better Auth's codes. `account_not_allowed` is ours; see `packages/server/src/Auth/googleSignIn.ts`. */
const googleProblem = (error: string) => {
  switch (error) {
    case "account_not_allowed":
      return "This Google account does not have access. Try another one.";
    case "banned":
      return "Your access was removed.";
    case "access_denied":
      return "You left Google before logging in.";
    default:
      return "Logging in with Google didn't work. Try again.";
  }
};

const problem = (attempt: Attempt) =>
  Attempt.match(attempt, {
    Idle: () => "",
    GoogleFailed: ({ error }) => googleProblem(error),
    Sending: () => "",
    Refused: () => "Wrong email or password.",
    Unavailable: () => "The server didn't answer. Try again.",
  });

export const LoginPageNoDeps = Html.component({
  name: "LoginPage",
  props: Schema.Struct({ error: Schema.Option(Schema.String) }),
  model: LoginModel,
  message: LoginMessage,
  events: LoginEvents,
  queries: { settings: { query: GetAppSettings, args: () => ({}) } },
  restore: false, // never keep a typed password in the browser's history
}).make({
  init: ($) => ({
    email: "",
    password: Redacted.make(""),
    attempt: Option.match($.props.error, {
      onNone: () => Attempt.Idle(),
      onSome: (error) => Attempt.GoogleFailed({ error }),
    }),
  }),
  update: {
    ChangedEmail: ($, { value }) => $.evolve({ email: value }),
    ChangedPassword: ($, { value }) => $.evolve({ password: value }),
    Submitted: ($) =>
      Attempt.guards.Sending($.model.attempt)
        ? $.model
        : $.evolve({ attempt: Attempt.Sending() }).run(
            LogIn.make({ email: $.model.email.trim(), password: $.model.password }),
          ),
    ClickedGoogle: ($) => $.evolve({ attempt: Attempt.Sending() }).run(LogInWithGoogle.make()),
    Succeeded: ($, { user }) => $.emit(LoginEvents.LoggedIn({ user })),
    WasRefused: ($) => $.evolve({ attempt: Attempt.Refused() }),
    WasUnavailable: ($) => $.evolve({ attempt: Attempt.Unavailable() }),
  },
  head: () => [Head.title("Log in")],
  view: (h, model) => {
    const sending = Attempt.guards.Sending(model.attempt);
    return h.main.class("mx-auto flex w-full max-w-sm flex-col gap-6 px-4 py-24").children(
      h.h1.class("text-2xl font-semibold tracking-tight").children("Log in"),
      Answer(h, h.queries.settings, ({ googleEnabled, passwordEnabled }) =>
        h.div.class("flex flex-col gap-4").children(
          googleEnabled &&
            Button(h, {
              onPress: LoginMessage.ClickedGoogle(),
              variant: passwordEnabled ? "outline" : "default",
              size: "lg",
              props: { disabled: sending },
            }).children("Continue with Google"),
          googleEnabled &&
            passwordEnabled &&
            h.p.class("text-center text-xs text-muted-foreground").children("or"),
          passwordEnabled &&
            h.form
              .class("flex flex-col gap-4")
              .attr("aria-label", "Log in")
              .on("submit", LoginMessage.Submitted())
              .children(
                Input(h, {
                  id: "email",
                  label: "Email",
                  value: model.email,
                  onUpdate: (value) => LoginMessage.ChangedEmail({ value }),
                }).attrs({ type: "email", autocomplete: "username", required: "" }),
                Input(h, {
                  id: "password",
                  label: "Password",
                  value: Redacted.value(model.password),
                  onUpdate: (value) =>
                    LoginMessage.ChangedPassword({ value: Redacted.make(value) }),
                }).attrs({ type: "password", autocomplete: "current-password", required: "" }),
                Button(h, { props: { type: "submit", disabled: sending }, size: "lg" }).children(
                  "Log in",
                ),
              ),
        ),
      ),
      Alert(h, problem(model.attempt)),
    );
  },
});

export const LoginPage = LoginPageNoDeps.pipe(
  Component.provide([GetAppSettings.layer, LogIn.layer, LogInWithGoogle.layer]),
);
