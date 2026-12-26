import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { Command, Component, Head, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ApiKeysLive, CreateApiKey, DeleteApiKey, ListApiKeys } from "@/ApiKeys/ApiKeys";
import { KeyName } from "@/ApiKeys/ApiKeysApi";
import { ConfirmButton } from "@/components/ConfirmButton";
import { Alert, DateText, listClass, PageTitle } from "@/components/Layout";
import { Answer, Problem, problemOf, problemText } from "@/components/Problem";
import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";

const decodeName = Schema.decodeOption(KeyName);

// MODEL

const Attempt = UiSchema.TaggedEnum({
  Idle: {},
  InvalidName: {},
  Working: {},
  Failed: { problem: Problem },
});
type Attempt = typeof Attempt.Type;

const NewKey = Schema.Struct({
  key: Schema.Redacted(Schema.String), // hidden in DevTools and logs
  copied: Schema.Literals(["No", "Yes", "Failed"]),
});

// MESSAGE

export const SettingsMessage = UiSchema.TaggedEnum({
  ChangedName: { value: Schema.String },
  SubmittedKey: {},
  CreatedKey: { key: Schema.Redacted(Schema.String) },
  ClickedCopy: {},
  CopiedKey: { ok: Schema.Boolean },
  ConfirmedDelete: { id: Schema.String },
  DeletedKey: {},
  FailedKeys: { problem: Problem },
});

// COMMAND

const CopyKey = Command.make(
  "CopyKey",
  { args: { key: Schema.Redacted(Schema.String) } },
  ({ key }) =>
    Effect.tryPromise(() => navigator.clipboard.writeText(Redacted.value(key))).pipe(
      Effect.as(SettingsMessage.CopiedKey({ ok: true })),
      Effect.orElseSucceed(() => SettingsMessage.CopiedKey({ ok: false })),
    ),
);

const failed = (failure: { readonly _tag: string }) =>
  SettingsMessage.FailedKeys({ problem: problemOf(failure) });

// VIEW

const problem = (attempt: Attempt) =>
  Attempt.match(attempt, {
    Idle: () => "",
    InvalidName: () => "Enter a name of 1 to 32 characters.",
    Working: () => "",
    Failed: ({ problem }) => problemText[problem],
  });

const copyLabel = { No: "Copy", Yes: "Copied", Failed: "Couldn't copy" } as const;

const NewKeyCard = (h: Html.H<typeof SettingsMessage.Type>, { key, copied }: typeof NewKey.Type) =>
  h.section
    .attrs({ "aria-label": "Your new key", "aria-live": "polite" })
    .class("flex flex-col gap-3 rounded-xl border bg-card p-4 text-sm")
    .children(
      h.p.children("Copy your new key now. You can't see it again."),
      h.div
        .class("flex items-center gap-3")
        .children(
          h.code
            .class("min-w-0 grow rounded-md bg-muted px-2.5 py-1.5 font-mono text-xs break-all")
            .children(Redacted.value(key)),
          Button(h, { onPress: SettingsMessage.ClickedCopy(), variant: "outline" }).children(
            copyLabel[copied],
          ),
        ),
    );

/** Your API keys. */
export const SettingsPageNoDeps = Html.component({
  name: "SettingsPage",
  model: Schema.Struct({
    name: Schema.String,
    attempt: Attempt,
    newKey: Schema.Option(NewKey),
  }),
  message: SettingsMessage,
  queries: { keys: { query: ListApiKeys, args: () => ({}) } },
  restore: false, // never keep a new key in the browser's history
}).make({
  init: () => ({ name: "", attempt: Attempt.Idle(), newKey: Option.none() }),
  update: {
    ChangedName: ($, { value }) => $.evolve({ name: value }),
    SubmittedKey: ($) => {
      if (Attempt.guards.Working($.model.attempt)) return $.model;
      return Option.match(decodeName($.model.name), {
        onNone: () => $.evolve({ attempt: Attempt.InvalidName() }),
        onSome: (name) =>
          $.evolve({ attempt: Attempt.Working(), newKey: Option.none() }).run(
            CreateApiKey.make({ name }).pipe(
              Command.match({
                onSuccess: (key) => SettingsMessage.CreatedKey({ key }),
                onFailure: failed,
              }),
            ),
          ),
      });
    },
    CreatedKey: ($, { key }) =>
      $.set({
        name: "",
        attempt: Attempt.Idle(),
        newKey: Option.some({ key, copied: "No" }),
      }),
    ClickedCopy: ($) =>
      Option.match($.model.newKey, {
        onNone: () => $.model,
        onSome: ({ key }) => $.run(CopyKey.make({ key })),
      }),
    CopiedKey: ($, { ok }) =>
      $.evolve({
        newKey: Option.map((newKey) => ({ ...newKey, copied: ok ? "Yes" : "Failed" })),
      }),
    ConfirmedDelete: ($, { id }) =>
      $.evolve({ attempt: Attempt.Working() }).run(
        DeleteApiKey.make({ id }).pipe(
          Command.match({ onSuccess: () => SettingsMessage.DeletedKey(), onFailure: failed }),
        ),
      ),
    DeletedKey: ($) => $.evolve({ attempt: Attempt.Idle() }),
    FailedKeys: ($, { problem }) => $.evolve({ attempt: Attempt.Failed({ problem }) }),
  },
  head: () => [Head.title("Settings")],
  view: (h, { name, attempt, newKey }) => {
    const working = Attempt.guards.Working(attempt);
    return h.div.class("flex flex-col gap-8").children(
      PageTitle(h, "Settings"),
      h.section
        .attr("aria-labelledby", "api-keys")
        .class("flex flex-col gap-4")
        .children(
          h.div
            .class("flex flex-col gap-1.5")
            .children(
              h.h2.attr("id", "api-keys").class("font-medium").children("API keys"),
              h.p
                .class("text-sm text-muted-foreground")
                .children(
                  "Agents and scripts use a key to act for you. They send it as ",
                  h.code.class("font-mono text-xs").children("Authorization: Bearer <key>"),
                  ". A key stops working after 90 days.",
                ),
            ),
          h.form
            .attr("aria-label", "New API key")
            .class("flex flex-col gap-3 rounded-xl border bg-card p-4")
            .on("submit", SettingsMessage.SubmittedKey())
            .children(
              h.div.class("flex items-end gap-3").children(
                Input(h, {
                  id: "key-name",
                  label: "Name",
                  value: name,
                  invalid: Attempt.guards.InvalidName(attempt),
                  onUpdate: (value) => SettingsMessage.ChangedName({ value }),
                }).attrs({ autocomplete: "off", placeholder: "What will use it?" }),
                Button(h, { props: { type: "submit", disabled: working } }).children("Create key"),
              ),
              Alert(h, problem(attempt)),
            ),
          Option.match(newKey, { onNone: () => undefined, onSome: (key) => NewKeyCard(h, key) }),
          Answer(h, h.queries.keys, (keys) =>
            keys.length === 0
              ? Empty(h).class("border").children(Empty.Title(h).children("You have no API keys"))
              : h.ul
                  .attr("aria-label", "Your API keys")
                  .class(listClass)
                  .children(
                    keys.map(({ id, name, createdAt, expiresAt }) =>
                      h.li
                        .key(id)
                        .class("flex items-center gap-3 px-4 py-3")
                        .children(
                          h.div
                            .class("flex min-w-0 grow flex-col gap-0.5")
                            .children(
                              h.span.class("truncate font-medium").children(name),
                              h.span
                                .class("text-muted-foreground")
                                .children(
                                  "Created ",
                                  DateText(h, createdAt),
                                  ", expires ",
                                  DateText(h, expiresAt),
                                ),
                            ),
                          ConfirmButton(h, {
                            props: {
                              label: "Delete",
                              accessibleLabel: `Delete ${name}`,
                              title: `Delete “${name}”?`,
                              description:
                                "Whatever uses this key stops working at once. You can't undo this.",
                              disabled: working,
                            },
                            onEmit: {
                              Confirmed: () => SettingsMessage.ConfirmedDelete({ id }),
                            },
                          }),
                        ),
                    ),
                  ),
          ),
        ),
    );
  },
});

export const SettingsPage = SettingsPageNoDeps.pipe(Component.provide(ApiKeysLive));
