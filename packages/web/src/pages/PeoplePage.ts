import { UserId } from "@app/domain/Identity/User.id";
import { SignedInUser } from "@app/domain/model";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { Command, Component, Head, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ConfirmButton } from "@/components/ConfirmButton";
import { Alert, DateText, listClass, PageTitle } from "@/components/Layout";
import { Answer, Problem, problemOf, problemText } from "@/components/Problem";
import { Badge } from "@/components/ui/badge";
import { personMay } from "@/lib/permissions";
import { ListPeople, RemoveAccess } from "@/rpcs";

export const PeoplePageMessage = UiSchema.TaggedEnum({
  ConfirmedRemove: { userId: UserId },
  RemovedAccess: {},
  FailedRemove: { problem: Problem },
});

/** For admins: everyone who signed in, and a way to end their access. */
export const PeoplePageNoDeps = Html.component({
  name: "PeoplePage",
  props: Schema.Struct({ user: SignedInUser }),
  model: Schema.Struct({ removing: Schema.Boolean, problem: Schema.Option(Problem) }),
  message: PeoplePageMessage,
  queries: { people: { query: ListPeople, args: () => ({}) } },
}).make({
  init: () => ({ removing: false, problem: Option.none() }),
  update: {
    ConfirmedRemove: ($, { userId }) =>
      $.set({ removing: true, problem: Option.none() }).run(
        RemoveAccess.make({ userId }).pipe(
          Command.match({
            onSuccess: () => PeoplePageMessage.RemovedAccess(),
            onFailure: (failure) => PeoplePageMessage.FailedRemove({ problem: problemOf(failure) }),
          }),
        ),
      ),
    RemovedAccess: ($) => $.evolve({ removing: false }),
    FailedRemove: ($, { problem }) => $.set({ removing: false, problem: Option.some(problem) }),
  },
  head: () => [Head.title("People")],
  view: (h, { removing, problem }) =>
    h.div.class("flex flex-col gap-8").children(
      PageTitle(h, "People", "Everyone who has signed in, newest first."),
      Alert(
        h,
        Option.match(problem, { onNone: () => "", onSome: (problem) => problemText[problem] }),
      ),
      Answer(h, h.queries.people, ({ people, more }) =>
        h.div.class("flex flex-col gap-3").children(
          h.ul
            .attr("aria-label", "People")
            .class(listClass)
            .children(
              people.map(({ id, name, email, role, hasAccess, joinedAt }) =>
                h.li
                  .key(id)
                  .class("flex flex-wrap items-center gap-3 px-4 py-3")
                  .children(
                    h.div
                      .class("flex min-w-0 grow basis-48 flex-col gap-0.5")
                      .children(
                        h.span
                          .class("flex items-center gap-2 font-medium")
                          .children(
                            h.span.class("truncate").children(name),
                            role === "admin" && Badge(h, { variant: "outline" }).children("Admin"),
                          ),
                        h.span.class("truncate text-muted-foreground").children(email),
                      ),
                    h.span
                      .class("text-muted-foreground")
                      .children("Joined ", DateText(h, joinedAt)),
                    !hasAccess && Badge(h, { variant: "secondary" }).children("No access"),
                    hasAccess &&
                      personMay(h.props.user, { _tag: "RemoveAccess", userId: id }) &&
                      ConfirmButton(h, {
                        props: {
                          label: "Remove access",
                          accessibleLabel: `Remove access for ${name}`,
                          title: `Remove access for ${name}?`,
                          description:
                            "They are logged out everywhere, and their API keys stop working. The app has no way to give access back.",
                          disabled: removing,
                        },
                        onEmit: {
                          Confirmed: () => PeoplePageMessage.ConfirmedRemove({ userId: id }),
                        },
                      }),
                  ),
              ),
            ),
          more &&
            h.p
              .class("text-sm text-muted-foreground")
              .children(`Only the newest ${people.length} people are shown.`),
        ),
      ),
    ),
});

export const PeoplePage = PeoplePageNoDeps.pipe(
  Component.provide([ListPeople.layer, RemoveAccess.layer]),
);
