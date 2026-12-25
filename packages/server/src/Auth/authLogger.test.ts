import { assert, describe, it } from "@effect/vitest";
import { APIError } from "better-auth/api";
import * as Effect from "effect/Effect";
import * as Logger from "effect/Logger";
import { authLogger } from "./authLogger.ts";

type Log = NonNullable<Effect.Success<typeof authLogger>["log"]>;

/** Runs Better Auth's side of the logger and returns what Effect logged. */
const logged = Effect.fnUntraced(function* (use: (log: Log) => void) {
  const entries: Array<{
    readonly level: string;
    readonly message: unknown;
    readonly annotations: Record<string, unknown>;
  }> = [];
  const capture = Logger.map(Logger.formatStructured, ({ level, message, annotations }) => {
    entries.push({ level, message, annotations });
  });
  const { log } = yield* authLogger.pipe(Effect.provide(Logger.layer([capture])));
  assert.isDefined(log);
  use(log);
  return entries;
});

describe("Better Auth's logger", () => {
  it.effect("keeps the level and message, and drops the details", () =>
    Effect.gen(function* () {
      const entries = yield* logged((log) => {
        log("warn", "User not found", { email: "ada@example.com" });
      });

      assert.deepStrictEqual(entries, [
        {
          level: "WARN",
          message: "User not found",
          annotations: { "log.source": "better-auth" },
        },
      ]);
    }),
  );

  it.effect("says where an error came from, without its message", () =>
    Effect.gen(function* () {
      const entries = yield* logged((log) => {
        log("error", "Failed", new TypeError("ada@example.com\nis taken"));
      });

      assert.strictEqual(entries[0]?.annotations["error.type"], "TypeError");
      assert.include(String(entries[0]?.annotations["error.stack"]), "authLogger.test.ts");
      assert.notInclude(JSON.stringify(entries), "ada@example.com");
      assert.notInclude(JSON.stringify(entries), "is taken");
    }),
  );

  it.effect("drops a message line that looks like a stack line", () =>
    Effect.gen(function* () {
      const entries = yield* logged((log) => {
        log("error", "Failed", new TypeError("taken\n    at ada@example.com"));
      });

      assert.notInclude(JSON.stringify(entries), "ada@example.com");
    }),
  );

  it.effect("drops an old message that the stack still holds", () =>
    Effect.gen(function* () {
      const entries = yield* logged((log) => {
        const error = new TypeError("taken\n    at ada@example.com");
        // Reading the stack fixes its text, so changing the message doesn't change it.
        assert.include(error.stack, "ada@example.com");
        error.message = "changed";
        log("error", "Failed", error);
      });

      assert.notInclude(JSON.stringify(entries), "ada@example.com");
    }),
  );

  it.effect("says where Better Auth's own error came from", () =>
    Effect.gen(function* () {
      const entries = yield* logged((log) => {
        log("error", "Failed", new APIError("INTERNAL_SERVER_ERROR", { message: "is taken" }));
      });

      assert.strictEqual(entries[0]?.annotations["error.type"], "APIError");
      assert.include(String(entries[0]?.annotations["error.stack"]), "authLogger.test.ts");
      assert.notInclude(JSON.stringify(entries), "is taken");
    }),
  );

  it.effect("gives an empty message a text", () =>
    Effect.gen(function* () {
      const entries = yield* logged((log) => {
        log("error", "", new TypeError("x"));
      });

      assert.strictEqual(entries[0]?.message, "Better Auth failed");
      assert.strictEqual(entries[0]?.annotations["error.type"], "TypeError");
    }),
  );

  it.effect("accepts an error in place of the message", () =>
    Effect.gen(function* () {
      const entries = yield* logged((log) => {
        // The types refuse this, and Better Auth's `getSession` does it anyway.
        Reflect.apply(log, undefined, ["error", new TypeError("x")]);
      });

      assert.strictEqual(entries[0]?.message, "Better Auth failed");
      assert.strictEqual(entries[0]?.annotations["error.type"], "TypeError");
    }),
  );
});
