# Logs and traces: design

Make the app follow [`agent-patterns/observability.md`](../../../agent-patterns/observability.md). The guide holds the rules and the reasons. This page holds what to build.

## Goal

When something goes wrong in a Worker or in the browser, one log says so, at the right level, with its cause, and without private data.

## What changes

| Where           | Today                                                               | After                                                                                                                                   |
| --------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Worker logs     | Every level goes through `console.log`                              | Each level uses its own console method. Deployed: an object. Local: one line in Alchemy's format, so `alchemy dev` shows the real level |
| RPC crashes     | Nothing is logged                                                   | Logged once, as `Unexpected failure`, with the cause. Expected refusals are not                                                         |
| HTTP crashes    | Alchemy logs `HTTP handler failed`                                  | The same log as an RPC crash                                                                                                            |
| Request spans   | Record a sign-in `code`, `state` or `token` in the address          | Those values are hidden, as well as the ones Effect hides by default                                                                    |
| Request spans   | Our `Api.request` repeats the automatic span and takes `http.route` | Only the automatic span                                                                                                                 |
| Better Auth     | Writes to `console` itself                                          | Logs through Effect, at Better Auth's own level, marked `log.source: "better-auth"`                                                     |
| `authRoutes.ts` | Passes its error as part of the message                             | Passes a `Cause`                                                                                                                        |
| Domain handlers | Four named spans, each inside a span the engine already made        | No spans of their own                                                                                                                   |
| Browser logs    | Every level goes through `console.log`                              | Each level uses its own console method                                                                                                  |

## Better Auth's logs

Better Auth calls its logger with a message and any details. Details can hold an email address or database values, so they are dropped, with one exception. When a detail is an error, the log keeps:

- `error.type`: the error's name
- `error.stack`: only the lines that say where it happened, never the error's message

Without these, a crash inside Better Auth would log a sentence such as "Failed to create user" and nothing to act on.

- **Leave Better Auth's `level` option unset.** It then logs warnings and errors. Setting it also makes Better Auth log every refusal a second time.
- **The message may be an `Error`, or empty.** Its types say it is text, but `getSession` passes an error. Log `Better Auth failed` instead.
- **Some messages contain a value,** such as `Invalid origin: https://…`, or `Invalid callbackURL: …` with the whole address the caller sent. For some database errors, such as a missing table, the message is the error's own text. We keep Better Auth's text as it is.

## Not in this work

- Metrics, browser traces and an outside telemetry service. Nothing would receive them yet.
- Hiding the query string in Cloudflare's own request log. Alchemy has no option for it.
- The message of a crash still reaches an RPC caller. The reporter logs it but doesn't change the answer.
- The "Base URL is not set" warning. Step 2 of the identity plan fixes it.

## How we know it works

- Unit tests cover the console method for each level, crash and refusal, the hidden parameters, and Better Auth's details.
- A browser test covers the browser's console.
- One run of `alchemy dev` covers the wiring, which unit tests can't.
- Not covered until a first deploy: the level in Cloudflare's dashboard, and hidden parameters in Cloudflare's traces.
