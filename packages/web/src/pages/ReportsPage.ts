import { SignedInUser } from "@app/domain/model";
import { ReportRequestId } from "@app/domain/Report/ReportRequest.id";
import type { ReportProgress } from "@app/domain/Report/ReportStatus.view";
import { ReportDays } from "@app/domain/Report/RequestReport.command";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { Command, Component, Head, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Alert, DateText, listClass, PageTitle } from "@/components/Layout";
import { Answer, Problem, problemOf, problemText } from "@/components/Problem";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Reports } from "@/Reports";
import { AppRoute } from "@/routes";

const decodeDays = Schema.decodeOption(Schema.FiniteFromString.pipe(Schema.decodeTo(ReportDays)));

// MODEL

const NewReport = Schema.Struct({ reportId: ReportRequestId, days: ReportDays });
type NewReport = typeof NewReport.Type;

const Attempt = UiSchema.TaggedEnum({
  Idle: {},
  InvalidDays: {},
  Sending: {},
  Failed: { problem: Problem },
  /** No answer, so it may have worked. Sending the same again can't make a second report. */
  Unanswered: { report: NewReport, commandId: Schema.String },
});
type Attempt = typeof Attempt.Type;

// MESSAGE

export const ReportsPageMessage = UiSchema.TaggedEnum({
  ChangedDays: { value: Schema.String },
  Submitted: {},
  PickedId: { report: NewReport },
  Requested: { report: NewReport },
  FailedRequest: { report: NewReport, failure: Reports.RequestReport.error },
});

// COMMAND

/** Here and not in `update`, which must give the same answer each time. */
const PickId = Command.make("PickId", { args: { days: ReportDays } }, ({ days }) =>
  Effect.sync(() => SecureRandom.uuidV4Unsafe()).pipe(
    Effect.map((id) =>
      ReportsPageMessage.PickedId({ report: { reportId: ReportRequestId.make(id), days } }),
    ),
  ),
);

const request = (report: NewReport, commandId?: string) =>
  Reports.RequestReport.make({ input: report, commandId }).pipe(
    Command.match({
      onSuccess: () => ReportsPageMessage.Requested({ report }),
      onFailure: (failure) => ReportsPageMessage.FailedRequest({ report, failure }),
    }),
  );

const openReport = ({ reportId }: NewReport) =>
  Router.push(AppRoute, AppRoute.Report({ params: { reportId } })).pipe(Command.asNoop);

// VIEW

export const progressText: Record<ReportProgress, string> = {
  requested: "In progress",
  ready: "Ready",
  failed: "Failed",
};

const progressVariant: Record<ReportProgress, BadgeVariant> = {
  requested: "secondary",
  ready: "default",
  failed: "destructive",
};

export const ProgressBadge = <M>(h: Html.H<M>, progress: ReportProgress) =>
  Badge(h, { variant: progressVariant[progress] }).children(progressText[progress]);

export const daysText = (days: number) => (days === 1 ? "1 day" : `${days} days`);

const problem = (attempt: Attempt) =>
  Attempt.match(attempt, {
    Idle: () => "",
    InvalidDays: () => "Enter a whole number from 1 to 730.",
    Sending: () => "",
    Failed: ({ problem }) => problemText[problem],
    Unanswered: () => problemText.Unavailable,
  });

/** Ask for a report, and see the ones you asked for. */
export const ReportsPageNoDeps = Html.component({
  name: "ReportsPage",
  props: Schema.Struct({ user: SignedInUser }),
  model: Schema.Struct({ days: Schema.String, attempt: Attempt }),
  message: ReportsPageMessage,
  queries: {
    list: { query: Reports.ReportList, args: ({ props }) => ({ key: props.user.id }) },
  },
}).make({
  init: () => ({ days: "90", attempt: Attempt.Idle() }),
  update: {
    ChangedDays: ($, { value }) => $.evolve({ days: value }),
    Submitted: ($) => {
      const { days: text, attempt } = $.model;
      if (Attempt.guards.Sending(attempt)) return $.model;
      const days = decodeDays(text);
      if (Option.isNone(days)) return $.evolve({ attempt: Attempt.InvalidDays() });
      const sending = $.evolve({ attempt: Attempt.Sending() });
      return Attempt.guards.Unanswered(attempt) && attempt.report.days === days.value
        ? sending.run(request(attempt.report, attempt.commandId))
        : sending.run(PickId.make({ days: days.value }));
    },
    PickedId: ($, { report }) => $.run(request(report)),
    Requested: ($, { report }) => $.evolve({ attempt: Attempt.Idle() }).run(openReport(report)),
    FailedRequest: ($, { report, failure }) => {
      switch (failure._tag) {
        case "Unknown":
          return $.evolve({
            attempt: Attempt.Unanswered({ report, commandId: failure.commandId }),
          });
        // It was requested, and only the page about it is late.
        case "TimedOut":
          return $.evolve({ attempt: Attempt.Idle() }).run(openReport(report));
        default:
          return $.evolve({ attempt: Attempt.Failed({ problem: problemOf(failure) }) });
      }
    },
  },
  head: () => [Head.title("Reports")],
  view: (h, { days, attempt }) =>
    h.div.class("flex flex-col gap-8").children(
      PageTitle(h, "Reports", "Request a report, and follow it until it is ready."),
      h.form
        .attr("aria-label", "New report")
        .class("flex flex-col gap-3 rounded-xl border bg-card p-4")
        .on("submit", ReportsPageMessage.Submitted())
        .children(
          h.div.class("flex items-end gap-3").children(
            Input(h, {
              id: "days",
              label: "Days of history",
              value: days,
              invalid: Attempt.guards.InvalidDays(attempt),
              onUpdate: (value) => ReportsPageMessage.ChangedDays({ value }),
            }).attrs({ inputmode: "numeric", autocomplete: "off" }),
            Button(h, {
              props: { type: "submit", disabled: Attempt.guards.Sending(attempt) },
            }).children(Attempt.guards.Sending(attempt) ? "Requesting…" : "Request report"),
          ),
          Alert(h, problem(attempt)),
        ),
      h.section
        .attr("aria-labelledby", "your-reports")
        .class("flex flex-col gap-3")
        .children(
          h.h2.attr("id", "your-reports").class("font-medium").children("Your reports"),
          Answer(h, h.queries.list, ({ state }) => {
            // Someone who never asked for a report has no list.
            const reports = Option.match(state, {
              onNone: () => [],
              onSome: ({ reports }) => reports,
            });
            return reports.length === 0
              ? Empty(h)
                  .class("border")
                  .children(
                    Empty.Header(h).children(
                      Empty.Title(h).children("No reports yet"),
                      Empty.Description(h).children("The ones you request show up here."),
                    ),
                  )
              : h.ul.class(listClass).children(
                  reports.map(({ reportId, days, status, requestedAt }) =>
                    h.li.key(reportId).children(
                      h.a
                        .attr("href", AppRoute.Report.href({ params: { reportId } }))
                        .class(
                          "flex items-center gap-3 px-4 py-3 outline-none transition-colors hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset",
                        )
                        .children(
                          h.span.class("font-medium").children(daysText(days)),
                          h.span
                            .class("text-muted-foreground")
                            .children(DateText(h, requestedAt, "short")),
                          h.span.class("ml-auto").children(ProgressBadge(h, status)),
                        ),
                    ),
                  ),
                );
          }),
        ),
    ),
});

export const ReportsPage = ReportsPageNoDeps.pipe(Component.provide(Reports.layer));
