import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { ReloadPage } from "@/browser";
import { Loading } from "@/components/Layout";
import { Button } from "@/components/ui/button";

/** Why something couldn't be shown or done, as far as the person can do something about it. */
export const Problem = Schema.Literals(["LoggedOut", "NotAllowed", "Unavailable"]);
export type Problem = typeof Problem.Type;

export const problemText: Record<Problem, string> = {
  LoggedOut: "You're logged out. Reload the page to log in again.",
  NotAllowed: "You don't have access to this.",
  Unavailable: "The server didn't answer. Try again.",
};

interface Tagged {
  readonly _tag: string;
}
type Failure = Tagged | { readonly error: Tagged } | { readonly rejection: Tagged };

/** The model wraps a refusal in `Rejected` or `Denied`. Everything else fails with the refusal. */
const causeOf = (failure: Failure): Tagged => {
  if ("error" in failure) return failure.error;
  if ("rejection" in failure) return failure.rejection;
  return failure;
};

/** What to tell people about any failed call. */
export const problemOf = (failure: Failure): Problem => {
  switch (causeOf(failure)._tag) {
    case "Unauthorized":
    case "LoggedOut":
      return "LoggedOut";
    case "Forbidden":
      return "NotAllowed";
    default:
      return "Unavailable";
  }
};

/** Why a query has no answer, or stopped being up to date. A defect has no error to look at. */
export const queryProblem = <A>(
  result: AsyncResult.AsyncResult<A, Failure>,
): Option.Option<Problem> =>
  AsyncResult.isFailure(result)
    ? result.pipe(
        AsyncResult.error,
        Option.match({ onNone: () => "Unavailable" as const, onSome: problemOf }),
        Option.some,
      )
    : Option.none();

const LoadProblemMessage = UiSchema.TaggedEnum({ ClickedReload: {} });

/** Takes the place of something that couldn't load. `Root` provides `ReloadPage`. */
export const LoadProblem = Html.component({
  name: "LoadProblem",
  props: Schema.Struct({ problem: Problem }),
  model: Schema.Struct({}),
  message: LoadProblemMessage,
}).make({
  init: () => ({}),
  update: { ClickedReload: ($) => $.run(ReloadPage.make()) },
  view: (h) =>
    h.div
      .class("flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4 text-sm")
      .children(
        h.p.class("grow").attr("role", "alert").children(problemText[h.props.problem]),
        h.props.problem !== "NotAllowed" &&
          Button(h, { onPress: LoadProblemMessage.ClickedReload(), variant: "outline" }).children(
            "Reload the page",
          ),
      ),
});

/**
 * Shows what a query answered, or why it has no answer. An answer stays on the page when it can no
 * longer be kept up to date, below the reason.
 */
export const Answer = <M, A, C extends View.Children<M>[number]>(
  h: Html.H<M>,
  result: AsyncResult.AsyncResult<A, Failure>,
  show: (answer: A) => C,
) =>
  h.div.class("flex flex-col gap-4").children(
    result.pipe(
      queryProblem,
      Option.match({
        onNone: () => undefined,
        onSome: (problem) => LoadProblem(h, { props: { problem } }),
      }),
    ),
    result.pipe(
      AsyncResult.value,
      Option.match({ onNone: () => AsyncResult.isInitial(result) && Loading(h), onSome: show }),
    ),
  );
