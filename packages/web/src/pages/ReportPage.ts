import { ReportResult } from "@app/domain/Report/RecordReportResult.command";
import { ReportRequestId } from "@app/domain/Report/ReportRequest.id";
import type { ReportStatus } from "@app/domain/Report/ReportStatus.view";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import { Command, Component, Head, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { GetAppSettings } from "@/AppSettings";
import { Alert, PageTitle } from "@/components/Layout";
import { Answer, Problem, problemOf, problemText, queryProblem } from "@/components/Problem";
import { Button } from "@/components/ui/button";
import { daysText, ProgressBadge } from "@/pages/ReportsPage";
import { Reports } from "@/Reports";
import { AppRoute } from "@/routes";
import { SimulateWebhook } from "@/rpcs";

const ReportPageModel = Schema.Struct({
  simulating: Schema.Boolean,
  problem: Schema.Option(Problem),
});
type ReportPageModel = typeof ReportPageModel.Type;

export const ReportPageMessage = UiSchema.TaggedEnum({
  ClickedSimulate: { result: ReportResult },
  Simulated: {},
  FailedSimulate: { problem: Problem },
});

type Status = (typeof ReportStatus)["State"]["Type"];

const progressDetail = ({ status, reason }: Status) => {
  switch (status) {
    case "requested":
      return "We are waiting for the result. This page updates by itself.";
    case "ready":
      return "The report is ready.";
    case "failed":
      return `The report failed: ${reason ?? "no reason given"}.`;
  }
};

const ReportPageDef = Html.component({
  name: "ReportPage",
  props: Schema.Struct({ reportId: ReportRequestId }),
  model: ReportPageModel,
  message: ReportPageMessage,
  queries: {
    report: { query: Reports.ReportStatus, args: ({ props }) => ({ key: props.reportId }) },
    settings: { query: GetAppSettings, args: () => ({}) },
  },
});

const StatusCard = ReportPageDef.fragment((h, status: Status) =>
  h.section
    .attrs({ "aria-label": "Status", "aria-live": "polite" })
    .class("flex flex-col gap-3 rounded-xl border bg-card p-4")
    .children(
      h.div
        .class("flex items-center gap-3")
        .children(
          h.span.class("font-medium").children(daysText(status.days ?? 0), " of history"),
          h.span.class("ml-auto").children(ProgressBadge(h, status.status)),
        ),
      h.p.class("text-sm text-muted-foreground").children(progressDetail(status)),
    ),
);

const SimulateCard = ReportPageDef.fragment((h, { simulating, problem }: ReportPageModel) => {
  const simulate = (result: ReportResult, label: string) =>
    Button(h, {
      variant: "outline",
      size: "sm",
      props: { disabled: simulating },
      onPress: ReportPageMessage.ClickedSimulate({ result }),
    }).children(label);

  return h.section
    .attr("aria-labelledby", "simulate")
    .class("flex flex-col gap-3 rounded-xl border border-dashed p-4")
    .children(
      h.h2.attr("id", "simulate").class("text-sm font-medium").children("Simulated vendor"),
      h.p
        .class("text-sm text-muted-foreground")
        .children(
          "No real vendor is connected. These send the signed webhook that one would send.",
        ),
      h.div
        .class("flex flex-wrap gap-2")
        .children(
          simulate(ReportResult.cases.Ready.make({}), "Simulate ready"),
          simulate(
            ReportResult.cases.Failed.make({ reason: "simulated failure" }),
            "Simulate failed",
          ),
        ),
      Alert(
        h,
        Option.match(problem, { onNone: () => "", onSome: (problem) => problemText[problem] }),
      ),
    );
});

/** One report, live. */
export const ReportPageNoDeps = ReportPageDef.make({
  init: () => ({ simulating: false, problem: Option.none() }),
  update: {
    ClickedSimulate: ($, { result }) =>
      $.set({ simulating: true, problem: Option.none() }).run(
        SimulateWebhook.make({ reportId: $.props.reportId, result }).pipe(
          Command.match({
            onSuccess: () => ReportPageMessage.Simulated(),
            onFailure: (failure) =>
              ReportPageMessage.FailedSimulate({ problem: problemOf(failure) }),
          }),
        ),
      ),
    Simulated: ($) => $.evolve({ simulating: false }),
    FailedSimulate: ($, { problem }) => $.set({ simulating: false, problem: Option.some(problem) }),
  },
  head: () => [Head.title("Report")],
  view: (h, { simulating, problem }) => {
    const { report, settings } = h.queries;
    const missing = report.pipe(
      AsyncResult.value,
      Option.exists(({ state }) => Option.isNone(state)),
    );
    // The server doesn't tell a member whether someone else's report exists.
    const refused = report.pipe(
      queryProblem,
      Option.exists((problem) => problem === "NotAllowed"),
    );
    const canSimulate = settings.pipe(
      AsyncResult.value,
      Option.exists(({ simulatedWebhooks }) => simulatedWebhooks),
    );

    return h.div.class("flex flex-col gap-8").children(
      h.a
        .attr("href", AppRoute.Home.href())
        .class("-mb-4 w-fit text-sm text-muted-foreground underline-offset-4 hover:underline")
        .children("← All reports"),
      missing || refused
        ? PageTitle(h, "Report not found", "It doesn't exist, or it isn't yours.")
        : [
            PageTitle(h, "Report"),
            Answer(h, report, ({ state }) =>
              Option.match(state, {
                onNone: () => undefined,
                onSome: (status) =>
                  h.div
                    .class("flex flex-col gap-8")
                    .children(
                      StatusCard(h, status),
                      canSimulate &&
                        status.status === "requested" &&
                        SimulateCard(h, { simulating, problem }),
                    ),
              }),
            ),
          ],
    );
  },
});

export const ReportPage = ReportPageNoDeps.pipe(
  Component.provide([Reports.layer, GetAppSettings.layer, SimulateWebhook.layer]),
);
