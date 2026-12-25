# Observability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every unexpected failure, in a Worker or the browser, writes one log at the right level, with its cause and no private data.

**Architecture:** One new module, `packages/server/src/Observability.ts`, decides where the Worker's logs, crashes and spans go. `api.ts` provides it once. Better Auth gets a small adapter that logs through Effect. Features don't change how they log.

**Tech Stack:** Effect 4.2.2 (`Logger`, `ErrorReporter`, `UrlParams`), Alchemy 2.0.0-beta.88 (`alchemy/Telemetry`), Better Auth 1.7.32, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-25-observability-design.md`. The rules are in `agent-patterns/observability.md`.

## Already tried, 2026-12-25, in a throwaway copy

| Question                                                     | Result                                                                                    |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| Tasks 1 and 2 together under `alchemy dev`                   | Works. Levels are right, an HTTP crash is logged once, a wrong password logs `level=WARN` |
| Choosing the output with `ALCHEMY_DEV` inside `Layer.unwrap` | Works in the local Worker                                                                 |
| Unit tests for Tasks 1 and 2                                 | Pass. Not tried: the 503 test, and an error in place of the message                       |
| Browser logger in `entry.ts`                                 | The new browser test fails before (`console.log`) and passes after (`console.error`)      |
| Setting Better Auth's `level`                                | Not run. Its source shows a second log for each refusal                                   |

Not tried: a deploy.

## Global Constraints

- Never touch the git index and never commit. Each task ends with its checks passing, then stops for the user to review and commit.
- Never deploy.
- Fix the code; don't suppress a lint rule or add to an exemption list. The unstable-API entries named below are the only changes allowed in `tsconfig.base.json`.
- Write the test first, and see it fail for the expected reason.
- No new dependency.
- Log with a fixed message, values in annotations, errors as a `Cause`.
- No secret, email address, name or request body in a log, span or error message.
- Choose loggers only in `packages/server/src/Observability.ts` and `packages/web/src/entry.ts`. Never in `packages/domain`.
- Use `mise run test [path]`, never `bun test`. Never run a build and the browser tests at the same time.
- When a task fixes a row in "Known gaps" of `agent-patterns/observability.md`, delete that row in the same task.

## Review Focus

| Condition                                               | Expected                                                    | Task |
| ------------------------------------------------------- | ----------------------------------------------------------- | ---- |
| RPC answers with an expected refusal                    | No error log                                                | 1    |
| Better Auth passes an `Error` as the message, or `""`   | `Better Auth failed`, with the error's type and stack       | 2    |
| An error's message contains an email address            | The address is not in the log, even when it spans two lines | 2    |
| Our hidden parameters replace Effect's own list         | `X-Amz-Signature` is still hidden                           | 1    |
| Better Auth logs before `ObservabilityLive` is in place | Can't happen: `AuthLive` is built on top of it              | 1, 2 |

---

### Task 1: The Worker's logs, crashes and spans

**Files:**

- Create: `packages/server/src/Observability.ts`, `packages/server/src/Observability.test.ts`
- Modify: `packages/server/src/api.ts`, `packages/server/src/worker.ts` (comment only), `tsconfig.base.json`, `README.md:97`, `docs/cloudflare.md:26-28`, `agent-patterns/observability.md`

**Interfaces:**

- Produces, from `Observability.ts`:
  - `loggerLayer: (dev: boolean) => Layer.Layer<never>`
  - `crashReporter: Layer.Layer<never>`
  - `redactedNames: Layer.Layer<never>`
  - `ObservabilityLive`: everything above plus `Cloudflare.Telemetry`

- [ ] **Step 1: Allow the unstable APIs.** Two new entries in `tsconfig.base.json`, after the one for `packages/server/src/Auth/*.ts`:
  - `packages/server/src/Observability.ts`: `effect/ErrorReporter`, `effect/http`
  - `packages/server/src/Observability.test.ts`: `effect/http`, `effect/Effect`, `@effect/vitest`. It needs `effect/Effect` for `Effect.withErrorReporting`. If a narrower name than `effect/Effect` works, use that.
- [ ] **Step 2: Write the tests.** Record console calls by providing `Console.Console` with `log`, `info`, `warn` and `error` replaced.

  | Test                                                                          | Asserts                                                                                                                        |
  | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
  | a deployed Worker writes objects, each through the method for its level       | `loggerLayer(false)`: info, warning, error give methods `["info", "warn", "error"]`; the third value's `message` is `an error` |
  | a local Worker writes one line that names the level                           | `loggerLayer(true)`: same methods; the third value matches `/^[^\n]*level=ERROR[^\n]*message="an error"$/`                     |
  | a crash is logged once, with its cause                                        | `Effect.die("boom")` through `Effect.withErrorReporting`: one entry, `ERROR`, `Unexpected failure`, and a cause with `boom`    |
  | an expected refusal is not logged                                             | `Effect.fail("refused")` the same way: no entries                                                                              |
  | sign-in secrets and cloud signatures are hidden, and other parameters are not | `UrlParams.isRedactedName` is true for `code`, `state`, `token`, `X-Amz-Signature`, and false for `days`                       |

- [ ] **Step 3: Run them.** `mise run test packages/server/src/Observability.test.ts`. Expected: fails because `./Observability.ts` doesn't exist.
- [ ] **Step 4: Write `Observability.ts`.** The guide's "In a Worker" section has the code. Differences:
  - `loggerLayer(dev)` uses `formatJsonRecord` from `alchemy/Util/LogRecord` when `dev` (changed from `Logger.formatLogFmt` after Task 1, so `alchemy dev` shows the real level), otherwise `Logger.formatStructured`, both through `Logger.withLeveledConsole`.
  - `redactedNames` is Effect's own list (`UrlParams.CurrentRedactedNames.defaultValue()`) plus `code`, `state`, `token`.
  - The logger in `ObservabilityLive` is `Layer.unwrap(Effect.map(ALCHEMY_DEV, loggerLayer)).pipe(Layer.orDie)`.
- [ ] **Step 5: Run the tests again.** Expected: 5 pass.
- [ ] **Step 6: Use it in `api.ts`.** Remove `Effect.withSpan("Api.request")`. Replace the last `Effect.provide` with `Effect.provide(Layer.provideMerge(AuthLive, ObservabilityLive))`, and say why in a comment: Better Auth logs with the logger it was built with.
- [ ] **Step 7: Fix the words.**
  - `README.md` and `docs/cloudflare.md`: replace `Api.request` with the automatic request span, named `GET` or `POST`. Name `packages/server/src/Observability.ts` where they name `api.ts` for telemetry or its sampling rate.
  - `worker.ts`: `enable_request_signal` is on by default from 2026-11-17. We set it because our date is earlier.
  - Guide: delete the rows for `console.log` in the Worker, RPC crashes, the query string, and `Api.request`. Change "The Worker does not follow this guide yet" to fit what is left. Make the sample match the new file, and name that file in the table of programs.
- [ ] **Step 8: Verify.** `mise run check`.
- [ ] **Step 9: Stop for review and commit.**

### Task 2: Better Auth's logs

**Files:**

- Create: `packages/server/src/Auth/authLogger.ts`, `packages/server/src/Auth/authLogger.test.ts`, `packages/server/src/Auth/authRoutes.test.ts`
- Modify: `packages/server/src/Auth/Auth.ts`, `packages/server/src/Auth/authRoutes.ts`, `agent-patterns/observability.md`

**Interfaces:**

- Consumes: nothing by name. The logger comes from the context `Auth.layer` is built in, which Task 1 set up.
- Produces: `authLogger`, an Effect that never fails and needs nothing. It gives a value for Better Auth's `logger` option, with only `log` set. `log` captures the context it was made in and runs `Effect.runSyncWith(context)`.

- [ ] **Step 1: Write the logger tests.** Capture entries with `Logger.map(Logger.formatStructured, …)`.

  | Test                                               | Call                                                                                        | Asserts                                                                                                                                  |
  | -------------------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
  | keeps the level and message, and drops the details | `log("warn", "User not found", { email: "ada@example.com" })`                               | Exactly one entry: `WARN`, `User not found`, annotations `{ "log.source": "better-auth" }`                                               |
  | says where an error came from, without its message | `log("error", "Failed", new TypeError("ada@example.com\nis taken"))`                        | `error.type` is `TypeError`; `error.stack` names `authLogger.test.ts`; the whole entry contains neither `ada@example.com` nor `is taken` |
  | gives an empty message a text                      | `log("error", "", new TypeError("x"))`                                                      | Message is `Better Auth failed`, and `error.type` is `TypeError`                                                                         |
  | accepts an error in place of the message           | `Reflect.apply(log, undefined, ["error", new TypeError("x")])`, because the types refuse it | Message is `Better Auth failed`, and `error.type` is set                                                                                 |

- [ ] **Step 2: Write the route test** in `authRoutes.test.ts`: "a failure to create the local user is a 503, and is logged with its cause". Serve `authRoutes` as `signIn.test.ts` does, with `Layer.succeed(Auth, { fetch: new LocalUserFailed({ cause: "no table" }) })` and a capturing logger. Assert status 503, one entry with `ERROR` and message exactly `Couldn't create the local user`, and a `cause` that contains `LocalUserFailed`.
- [ ] **Step 3: Run both.** Expected: the first fails because `./authLogger.ts` doesn't exist. The second fails because `message` is a list and `cause` is empty.
- [ ] **Step 4: Write `authLogger.ts`.** Take the first error among the message and the details. `error.stack` keeps only the stack lines that start with `at ` after trimming.
- [ ] **Step 5: Use it.** `logger: yield* authLogger` in `Auth.ts`, read into a `const` first if lint asks. Leave `level` unset, with a comment: setting it makes Better Auth log each refusal twice. In `authRoutes.ts`, pass `Cause.fail(error)`.
- [ ] **Step 6: Update the guide.** Delete the rows for Better Auth and `authRoutes.ts`. In "Keep private data out", replace "Keep the message and drop the details" with what `authLogger.ts` does.
- [ ] **Step 7: Verify.** `mise run check`.
- [ ] **Step 8: Stop for review and commit.**

### Task 3: One span for each domain operation

**Files:**

- Modify: `packages/domain/src/Report/ReportRequest.aggregate.ts` (two handlers), `ReportStart.policy.ts`, `ReportStatus.view.ts`, `agent-patterns/observability.md`

No new test. Behavior stays the same, and the existing stories cover it. The spans belong to the engine, which has its own tests.

- [ ] **Step 1: Change the four `Effect.fn("…")` handlers to `Effect.fnUntraced`.** Leave `greet` and `authorize` named: the engine doesn't run those.
- [ ] **Step 2: Delete the guide's row.**
- [ ] **Step 3: Verify.** `mise run check`. Expected: the same number of tests as before this task.
- [ ] **Step 4: Stop for review and commit.**

### Task 4: The browser's console

**Files:**

- Create: `e2e/src/logging.spec.ts`
- Modify: `packages/web/src/entry.ts`, `agent-patterns/observability.md`

- [ ] **Step 1: Write the browser test** "an unexpected failure reaches the browser console as an error". Serve the API with `serveApi(page, { info: Layer.succeed(AppInfo, { read: Effect.die("probe crash") }) })`, collect with `collectErrors(page)`, and submit the greeting `Ada`. Wait for `The API didn't answer. Try again.`, then assert exactly one error, containing `Greeting failed unexpectedly`.
- [ ] **Step 2: Run it from `e2e/`:** `node_modules/.bin/playwright test logging`. Expected: fails with 0 errors, because the log went through `console.log`.
- [ ] **Step 3: Provide the logger** in `entry.ts`, in the list of Layers `Main` already has: `Logger.layer([Logger.withLeveledConsole(Logger.formatStructured)])`. Update the comment above `Main`, which lists what the entry module provides.
- [ ] **Step 4: Run it again.** Expected: passes in Chromium and WebKit.
- [ ] **Step 5: Update the guide.** Delete the row for browser errors. If no rows are left, delete the "Known gaps" section.
- [ ] **Step 6: Verify.** `mise run check`, and when it has finished, `mise run test:e2e`.
- [ ] **Step 7: Stop for review and commit.**

### After Task 4: check the real Worker

The controller does this, not a subagent. It changes no files in the repo.

- [ ] In a throwaway copy, add a route that crashes and an RPC handler that crashes. Run `alchemy dev` there with the copy's own `alchemy` first on `PATH`.
- [ ] Request both, then sign in with a wrong password. Expected: two `Unexpected failure` lines labeled `ERROR` with a cause, one `Invalid password` line labeled `WARN`, and no line written by Better Auth itself.
- [ ] Report what was seen, and that a deployed Worker is still unchecked.
