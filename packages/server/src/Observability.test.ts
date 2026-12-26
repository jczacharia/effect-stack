import { assert, describe, it } from "@effect/vitest";
import { logChildLine } from "alchemy/Util/LogRecord";
import * as Cause from "effect/Cause";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as UrlParams from "effect/http/UrlParams";
import * as Layer from "effect/Layer";
import * as Predicate from "effect/Predicate";
import { crashReporter, loggerLayer, redactedNames, workerObservability } from "./Observability.ts";

type Entry = { readonly method: string; readonly value: unknown };

/** Runs an effect and returns what it wrote to the console, and through which method. */
const consoleCalls = Effect.fnUntraced(function* <A, E, R>(effect: Effect.Effect<A, E, R>) {
  const entries: Array<Entry> = [];
  const record = (method: string) => (value: unknown) => {
    entries.push({ method, value });
  };
  const console = yield* Console.Console;
  yield* effect.pipe(
    Effect.exit,
    Effect.provideService(
      Console.Console,
      // Inherits the methods it doesn't replace.
      Object.assign(Object.create(console), {
        log: record("log"),
        info: record("info"),
        warn: record("warn"),
        error: record("error"),
      }),
    ),
  );
  return entries;
});

const threeLevels = Effect.logInfo("a note").pipe(
  Effect.andThen(Effect.logWarning("a warning")),
  Effect.andThen(Effect.logError("an error")),
);

/** Fails the way a route or an RPC handler does, with the Worker's logger and reporter. */
const reported = <E>(effect: Effect.Effect<never, E>) =>
  consoleCalls(
    effect.pipe(
      Effect.withErrorReporting,
      Effect.provide(Layer.merge(crashReporter, loggerLayer(false))),
    ),
  );

describe("observability", () => {
  it.effect("a deployed Worker writes objects, each through the method for its level", () =>
    Effect.gen(function* () {
      const entries = yield* consoleCalls(threeLevels.pipe(Effect.provide(loggerLayer(false))));

      assert.deepStrictEqual(
        entries.map((entry) => entry.method),
        ["info", "warn", "error"],
      );
      assert.nestedPropertyVal(entries[2], "value.message", "an error");
    }),
  );

  it.effect("a local Worker writes lines that `alchemy dev` shows at their own level", () =>
    Effect.gen(function* () {
      const entries = yield* consoleCalls(threeLevels.pipe(Effect.provide(loggerLayer(true))));

      assert.deepStrictEqual(
        entries.map((entry) => entry.method),
        ["info", "warn", "error"],
      );
      const line = entries[2]?.value;
      assert.isTrue(Predicate.isString(line));
      // `alchemy dev` reads each line with this function, and logs what it finds.
      const shown = yield* consoleCalls(
        logChildLine(String(line), { stream: "stderr" }).pipe(Effect.provide(loggerLayer(false))),
      );
      assert.lengthOf(shown, 1);
      assert.nestedPropertyVal(shown[0], "value.level", "ERROR");
      assert.nestedPropertyVal(shown[0], "value.message", "an error");
    }),
  );

  it.effect("a crash is logged once, with its cause", () =>
    Effect.gen(function* () {
      const entries = yield* reported(Effect.die("boom"));

      assert.lengthOf(entries, 1);
      assert.nestedPropertyVal(entries[0], "value.level", "ERROR");
      assert.nestedPropertyVal(entries[0], "value.message", "Unexpected failure");
      assert.match(
        String(Predicate.hasProperty(entries[0]?.value, "cause") && entries[0].value.cause),
        /boom/,
      );
    }),
  );

  it.effect("an expected refusal is not logged", () =>
    Effect.gen(function* () {
      const entries = yield* reported(Effect.fail("refused"));

      assert.deepStrictEqual(entries, []);
    }),
  );

  it.effect("a crash is logged after the same error object was refused", () =>
    Effect.gen(function* () {
      // HttpApi does this when a response fails to encode.
      const error = { reason: "encode" };
      const entries = yield* reported(
        Effect.fail(error).pipe(
          Effect.withErrorReporting,
          Effect.catch(() => Effect.die(error)),
        ),
      );

      assert.lengthOf(entries, 1);
    }),
  );

  it.effect("a cause with a failure and a crash logs both", () =>
    Effect.gen(function* () {
      const cause = Cause.combine(Cause.fail("refused"), Cause.die("boom"));
      const entries = yield* cause.pipe(Effect.failCause, reported);

      assert.lengthOf(entries, 2);
    }),
  );

  it.effect("sign-in secrets and cloud signatures are hidden, and other parameters are not", () =>
    Effect.gen(function* () {
      const names = yield* UrlParams.CurrentRedactedNames.pipe(Effect.provide(redactedNames));

      for (const name of ["code", "state", "token", "X-Amz-Signature"]) {
        assert.isTrue(UrlParams.isRedactedName(name, names), name);
      }
      assert.isFalse(UrlParams.isRedactedName("days", names));
    }),
  );
});

describe("workerObservability", () => {
  const read = (env: Record<string, string>) =>
    workerObservability.parse(ConfigProvider.fromUnknown(env));

  it.effect("keeps logs and traces, with query strings unless told to drop them", () =>
    Effect.gen(function* () {
      const byDefault = yield* read({});
      assert.deepStrictEqual(byDefault, {
        redactQueryString: false,
        logs: { enabled: true, invocationLogs: true },
        traces: { enabled: true },
      });
      const redacted = yield* read({ REDACT_QUERY_STRINGS: "true" });
      assert.deepStrictEqual(redacted, { ...byDefault, redactQueryString: true });
    }),
  );

  it.effect("refuses a value that is neither true nor false", () =>
    Effect.gen(function* () {
      const error = yield* read({ REDACT_QUERY_STRINGS: "maybe" }).pipe(Effect.flip);
      assert.include(error.message, "REDACT_QUERY_STRINGS");
    }),
  );
});
