# Logs, traces and metrics

Read this before you add or change a log, a span, a metric, or code that handles an error. It tells you what to record, how to record it, and what to leave out.

Checked against Effect 4.2.2 and Alchemy 2.0.0-beta.88. Each rule names its source:

- `[tested]`: we ran it in this project, in a local Worker or a unit test
- `[effect]`, `[alchemy]`, `[cloudflare]`: that project's documentation, source or tests
- `[ours]`: a decision for this project

## The rules in short

1. Log with `Effect.log*`, never with `console`.
2. Put a fixed sentence in the message. Put the values in annotations.
3. Pass an error as a `Cause`.
4. Log an unexpected failure once, where you handle it. Don't log an expected refusal as an error.
5. Name a span after the operation. Never put an id in the name.
6. Never record secrets, personal data or request bodies.
7. Choose loggers and exporters where the program starts, never inside a feature.
8. Test the logs and spans that people will rely on.

## Known gaps

Parts of the app do not follow this guide yet. Until a row is fixed, don't assume the behavior on the right. Delete the row when you fix it.

| Today                                                                           | What it should do                              |
| ------------------------------------------------------------------------------- | ---------------------------------------------- |
| Handlers in the domain model have named spans, which repeat the engine's spans. | Use `Effect.fnUntraced`.                       |
| Browser errors go through `console.log`.                                        | Use the console method that matches the level. |

## Choose what to record

| You want to know                                        | Use                                       |
| ------------------------------------------------------- | ----------------------------------------- |
| What happened, and why it failed                        | A log                                     |
| Where the time went, and what caused what               | A span                                    |
| A fact about the current operation, such as its outcome | An attribute on the current span          |
| How often or how fast, over many requests               | A metric. Read [Metrics](#metrics) first. |

Don't log that a request arrived or finished. Cloudflare logs each request, and Alchemy starts a span for it. `[cloudflare]` `[tested]`

## Write a log

```ts
yield *
  Effect.logError("Vendor call failed", Cause.fail(error)).pipe(
    Effect.annotateLogs({ "report.id": reportId, "vendor.status": status }),
  );
```

- **Keep the message fixed.** Cloudflare can search and group on fields, but can only match text inside a sentence. `[cloudflare]`
- **Use annotations for values.** An object passed as a second message turns `message` into a list. Some Effect examples do this; we don't. `[tested]` `[ours]`
- **Name fields `noun.detail`,** such as `report.id`. Use the same name in logs and spans. `[ours]`
- **Pass errors as a `Cause`:** `Cause.fail(error)` for an expected error, `Cause.die(defect)` for a crash. The logger then fills the `cause` field, with the stack. A plain error becomes part of the message instead. `[tested]`
- **Annotate a whole operation once.** `Effect.annotateLogs` around an effect applies to every log inside it. `[effect]`

Choose the level by what the reader must do: `[ours]`

| Level        | Use it when                                                                                             |
| ------------ | ------------------------------------------------------------------------------------------------------- |
| `logError`   | Something failed that should not, and someone must look at it.                                          |
| `logWarning` | Something unexpected happened, and the program dealt with it.                                           |
| `logInfo`    | A rare event worth knowing about, such as a setting chosen at start-up.                                 |
| `logDebug`   | You need it only while investigating. A Worker hides it unless the `DEBUG` variable is set. `[alchemy]` |

## Handle a failure

First decide which kind it is.

**An expected refusal** is an answer, such as `Forbidden` or `ReservedName`. Return it as a typed error. Don't log it as an error. In the domain model, its span ends normally and records the refusal in `domain.outcome`. `[alchemy]`

**An unexpected failure** is a crash, or an error the caller can't act on. Log it once:

- If you replace it with another result, such as a 503 page, log it there. Nobody else will see it.
- If you pass it on, don't log it. The code that handles it will.

```ts
Effect.catchTag("LocalUserFailed", (error) =>
  Effect.logError("Couldn't create the local user", Cause.fail(error)).pipe(
    Effect.as(HttpServerResponse.empty({ status: 503 })),
  ),
);
```

A crash that nobody handles reaches the edge of the Worker. What happens next depends on the route: `[tested]`

| Route | No `ErrorReporter`                 | With an `ErrorReporter`                       |
| ----- | ---------------------------------- | --------------------------------------------- |
| HTTP  | Alchemy logs `HTTP handler failed` | Only your reporter runs                       |
| RPC   | Nothing is logged                  | Your reporter runs, for expected refusals too |

So a reporter must log each crash itself, and must skip expected refusals. Skip them before `ErrorReporter.make` sees the cause: it marks each error object, and would drop one that was refused first and crashed later. On an HTTP route, a typed error that nobody handles is a crash too, unless Effect answers it as a client error, such as a 404. `[effect]` See [Set up each program once](#set-up-each-program-once).

RPC sends a crash's message to the caller. Cloudflare's trace view shows the message of a failed span. Never put private data in an error message. `[tested]` `[alchemy]`

## Add a span

```ts
const findReport = Effect.fn("Reports.find")(function* (id: ReportId) {
  yield* Effect.annotateCurrentSpan("report.id", id);
  // ...
});
```

- **Use `Effect.fn("Module.operation")`** for an operation worth timing. It creates the span, so don't add `Effect.withSpan` as well. `[effect]`
- **Use `Effect.fnUntraced`** for small helpers and code that runs very often. `[effect]`
- **Use `Effect.withSpan`** for one step that has no function of its own.
- **Keep names fixed.** `Reports.find` groups every call. `Reports.find r-123` makes a new group for each report. `[ours]`
- **Record the outcome** as an attribute when an operation can end in several normal ways. `[alchemy]`

`Cloudflare.Telemetry()` sends our spans to Cloudflare, with these limits: `[alchemy]`

- It keeps text, number and true/false attributes. It drops objects, span events and links.
- A log does not appear on its span. If the trace must show a fact, make it an attribute.
- Each call to a Worker or Durable Object starts a new trace. To follow one flow across them, search for `domain.correlation_id`.

Don't treat every failed span as a fault. RPC marks its span as failed for an expected refusal too. `[tested]`

## Work in the domain model

The model already records a span for every command, view, policy, saga, projection and query. It also gives their logs the same `domain.*` fields. `[alchemy]`

- **Use `Effect.fnUntraced` for handlers.** `Effect.fn` with a name adds a second span inside the engine's span. Alchemy's documentation uses an unnamed `Effect.fn`, which our lint rule refuses.
- **Annotate what you need.** The model records nothing from a command, an event or a query unless a handler asks:

  ```ts
  RequestReport: Effect.fnUntraced(function* (report, command) {
    yield* Effect.annotateCurrentSpan("report.days", command.days);
    // ...
  }),
  ```

- **Don't choose a logger or exporter in `packages/domain`.** The Worker that hosts the model does that.
- If views create too many spans, turn them off where you host the model: `{ telemetry: { views: false } }`.

## Keep private data out

Never record these in a log, a span, a metric or an error message:

- passwords, API keys, session tokens, cookies, or sign-in codes
- names, email addresses, or anything else about a person. Record their id instead. `[ours]`
- request bodies, response bodies, or whole commands and events

Then make mistakes harder:

- **Declare secret fields as `Schema.Redacted(...)`** and unwrap them only where you use them. A logger prints `<redacted>`. `[tested]`
- **Don't put secrets in a URL.** Effect's request span records the full address. By default it hides only a few cloud-signature parameters. `[tested]`
- **List any secret parameter you can't avoid** in `UrlParams.CurrentRedactedNames`, such as `code` in a Google sign-in. Your list replaces the default list. `[tested]`
- **Remember Cloudflare's own request log.** It also records the address, and Effect's list does not change it. Cloudflare has a `redactQueryString` setting, but Alchemy has no option for it yet. `[cloudflare]` `[alchemy]`
- **Don't turn on header capture** (`TracerHeaderFilter`) without a reason. It is off by default. `[effect]`
- **Treat a library's log details as private.** Better Auth can pass database query values to its logger. `authLogger.ts` keeps the message and drops the details, except an error's name and where it happened.

The automatic request span also records the visitor's IP address and browser. That is personal data, so remember it when you choose how long to keep traces. `[tested]`

## Set up each program once

A feature only calls `Effect.log*` and `Effect.fn`. The program that runs it decides where the output goes.

| Program            | Where to set it up                     | Output                                                            |
| ------------------ | -------------------------------------- | ----------------------------------------------------------------- |
| Worker, deployed   | `packages/server/src/Observability.ts` | One object per log, through the console method for its level      |
| Worker, local      | The same place                         | One line per log, in Alchemy's own format                         |
| Browser            | `packages/web/src/entry.ts`            | The visitor's own console. We never see these logs.               |
| Command-line tasks | `tasks/src/`                           | Standard error, if another program reads the task's normal output |

### In a Worker

```ts
/**
 * One log per console call, through the method for its level. Cloudflare reads the level from that
 * method. `alchemy dev` doesn't: it calls every line `INFO`, unless the line is in its own format.
 */
const loggerLayer = (dev: boolean) =>
  Logger.layer([
    dev
      ? Logger.withLeveledConsole(formatJsonRecord)
      : Logger.withLeveledConsole(Logger.formatStructured),
  ]);

const logEach = ErrorReporter.make(({ error, fiber }) => {
  Effect.runSyncWith(fiber.context)(Effect.logError("Unexpected failure", Cause.die(error)));
});

// Only crashes are logged, because RPC reports expected refusals here too. An unhandled typed error
// on an HTTP route counts as one, unless it is a client error: Effect adds a defect to its cause.
// The check comes before `logEach`, which marks every error it sees and would drop it when it came
// back as a crash.
const crashReporter = ErrorReporter.layer([
  {
    ...logEach,
    report: (options) => {
      if (Cause.hasDies(options.cause)) logEach.report(options);
    },
  },
]);

/** Query parameters that spans hide. Our list replaces Effect's, so it starts from it. */
const redactedNames = Layer.succeed(UrlParams.CurrentRedactedNames, [
  ...UrlParams.CurrentRedactedNames.defaultValue(),
  "code",
  "state",
  "token",
]);

const LoggerLive = Layer.unwrap(Effect.map(ALCHEMY_DEV, loggerLayer)).pipe(Layer.orDie);

const ObservabilityLive = Layer.mergeAll(
  Cloudflare.Telemetry({ headSamplingRate: 1, persist: true }),
  // The logger is provided twice because each way alone misses some logs: `Telemetry.layer` reaches
  // routes, RPC handlers and Durable Objects, but `HttpApi` handlers keep the one they were built with.
  LoggerLive,
  Telemetry.layer(Layer.mergeAll(LoggerLive, crashReporter, redactedNames)),
);
```

`Telemetry` comes from `alchemy/Telemetry`, and `ALCHEMY_DEV` from `alchemy`. `ErrorReporter` and `UrlParams` are unstable, so allow them for that file in `tsconfig.base.json`.

- **Provide the logger twice, as shown.** `Telemetry.layer` reaches routes, RPC handlers and Durable Objects. `HttpApi` handlers keep the logger they were built with, so they need the plain Layer. Each one alone misses some logs. `[tested]`
- **Keep `Cloudflare.Telemetry()`.** It provides the tracer. Effect allows only one, so don't send traces to a second service from the Worker. Let Cloudflare export them. `[alchemy]`
- **Don't write one setting in two ways.** If the Worker's `observability` and `Cloudflare.Telemetry()` disagree on a field, the deploy fails. `[alchemy]`
- **Never call `provideProcessTelemetry` in a Durable Object.** Its timer keeps the object awake, and Cloudflare charges for that. `[alchemy]`
- **Never let a logger throw.** It runs inside the code that logs, so it would crash that code. `[effect]`

### In `alchemy dev`

Alchemy prints `INFO` in front of every line a Worker writes, even a warning. It ignores the console method. The one exception is a line in Alchemy's own log format, which keeps its level. `[tested]`

So the local logger uses `formatJsonRecord` from `alchemy/Util/LogRecord`. That file is an Alchemy internal, so an update can change it. A test in `Observability.test.ts` checks that the level still survives.

A deployed Worker has no `alchemy dev` in between. Cloudflare takes the level from the console method, so `formatStructured` is right there. `[cloudflare]`

## Metrics

Don't add a metric yet. `Cloudflare.Telemetry()` sends no metrics, so nobody would see it. `[alchemy]` Until we have a service that receives metrics, count log fields or span attributes in Cloudflare.

When we have one:

- Start with the metrics the domain model already records. `domain.lag` shows whether background work keeps up. `[alchemy]`
- Use only attributes with a few possible values, such as an outcome. Each new combination creates a new series, so never use an id. `[effect]`

## Traces from the browser

These are not set up. Cloudflare can't store them, so they need an outside service. `[alchemy]` When we add one:

- Send them through our Worker with `Telemetry.relay`, so the service's key never reaches a browser.
- Accept them only from signed-in people. The relay is a public endpoint, and anyone could fill our storage.

## Test it

Capture entries with your own logger. Compare fields, not printed text, times or fiber ids.

```ts
it.effect("logs the failure with the report it belongs to", () =>
  Effect.gen(function* () {
    const entries: Array<unknown> = [];
    const capture = Logger.map(Logger.formatStructured, ({ level, message, annotations }) => {
      entries.push({ level, message, annotations });
    });

    yield* Effect.logError("Vendor call failed", Cause.fail("timeout")).pipe(
      Effect.annotateLogs({ "report.id": "r-1", "vendor.key": Redacted.make("hunter2") }),
      Effect.provide(Logger.layer([capture])),
    );

    assert.deepStrictEqual(entries, [
      {
        level: "ERROR",
        message: "Vendor call failed",
        annotations: { "report.id": "r-1", "vendor.key": "<redacted>" },
      },
    ]);
  }),
);
```

Capture spans with your own tracer:

```ts
const spans: Array<Tracer.Span> = [];
const recording = Tracer.make({
  span: (options) => {
    const span = new Tracer.NativeSpan(options);
    spans.push(span);
    return span;
  },
});
// Provide it with Effect.provideService(Tracer.Tracer, recording), then read
// each span's `name` and `attributes`.
```

Test these:

- a failure that you log and then replace with another result
- a secret that passes near a log or a span
- an attribute that a search or an alert depends on

Don't test the wording of debug logs, or the spans Effect and Alchemy create.

Unit tests can't show what a Worker prints. After you change the setup:

1. Run `mise run dev` and make one request that works and one that fails.
2. Open the newest file in `.alchemy/log`. Lines with `"kind":"output"` come from a Worker. `console.warn` and `console.error` have `"stream":"stderr"`; `console.log` has `"stream":"stdout"`.

This shows which console method ran. Only a deployed Worker shows the level in Cloudflare.

## Before you finish

- [ ] Each unexpected failure is logged once, with a `Cause`.
- [ ] No expected refusal is logged as an error.
- [ ] Messages and span names contain no ids or values.
- [ ] No secret or personal data can reach a log, span or error message.
- [ ] A test covers each log or span that someone will rely on.

## Read more

| Topic                          | File                                                                                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Effect logging                 | `reference-repos/effect/ai-docs/src/08_observability/10_logging.ts`                                                                        |
| Loggers, and how to test them  | `reference-repos/effect/packages/effect/src/Logger.ts`, `reference-repos/effect/packages/effect/test/Logger.test.ts`                       |
| Reporting crashes              | `reference-repos/effect/packages/effect/src/ErrorReporter.ts`                                                                              |
| Alchemy telemetry              | `reference-repos/alchemy/website/src/content/docs/infrastructure-as-effects/telemetry.mdx`                                                 |
| Spans in Cloudflare            | `reference-repos/alchemy/website/src/content/docs/cloudflare/observability/workers-tracing.mdx`                                            |
| Telemetry in the domain model  | `reference-repos/alchemy/website/src/content/docs/domain/observability.mdx`                                                                |
| Alchemy's Worker logger        | [Issue 1954](https://github.com/alchemy-run/alchemy/issues/1954) and [pull request 3046](https://github.com/alchemy-run/alchemy/pull/3046) |
| `HttpApi` handlers and loggers | [Issue 1956](https://github.com/alchemy-run/alchemy/issues/1956)                                                                           |
