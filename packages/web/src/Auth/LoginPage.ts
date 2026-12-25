import { SignedInUser } from "@app/domain/model";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { Command, Component, Head, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { AuthApi } from "@/Auth/AuthApi";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

// MODEL

const Attempt = UiSchema.TaggedEnum({
  Idle: {},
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

// VIEW

const problem = (attempt: Attempt) =>
  Attempt.match(attempt, {
    Idle: () => "",
    Sending: () => "",
    Refused: () => "Wrong email or password.",
    Unavailable: () => "The server didn't answer. Try again.",
  });

export const LoginPageNoDeps = Html.component({
  name: "LoginPage",
  model: LoginModel,
  message: LoginMessage,
  events: LoginEvents,
  restore: false, // never keep a typed password in the browser's history
}).make({
  init: () => ({ email: "", password: Redacted.make(""), attempt: Attempt.Idle() }),
  update: {
    ChangedEmail: ($, { value }) => $.evolve({ email: value }),
    ChangedPassword: ($, { value }) => $.evolve({ password: value }),
    Submitted: ($) =>
      Attempt.guards.Sending($.model.attempt)
        ? $.model
        : $.evolve({ attempt: Attempt.Sending() }).run(
            LogIn.make({ email: $.model.email.trim(), password: $.model.password }),
          ),
    Succeeded: ($, { user }) => $.emit(LoginEvents.LoggedIn({ user })),
    WasRefused: ($) => $.evolve({ attempt: Attempt.Refused() }),
    WasUnavailable: ($) => $.evolve({ attempt: Attempt.Unavailable() }),
  },
  head: () => [Head.title("Log in")],
  view: (h, model) =>
    h.main.class("mx-auto flex max-w-sm flex-col gap-6 py-24 px-6").children(
      h.h1.class("text-2xl font-semibold tracking-tight").children("Log in"),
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
            onUpdate: (value) => LoginMessage.ChangedPassword({ value: Redacted.make(value) }),
          }).attrs({ type: "password", autocomplete: "current-password", required: "" }),
          Button(h, {
            props: { type: "submit", disabled: Attempt.guards.Sending(model.attempt) },
          }).children("Log in"),
        ),
      h.p
        .class("min-h-5 text-sm text-destructive")
        .attr("role", "alert")
        .children(problem(model.attempt)),
    ),
});

export const LoginPage = LoginPageNoDeps.pipe(Component.provide(LogIn.layer));
