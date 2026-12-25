import type { BetterAuthOptions } from "better-auth";
import * as Array from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as String from "effect/String";

type AuthLogger = NonNullable<BetterAuthOptions["logger"]>;

const SEVERITY = { debug: "Debug", info: "Info", warn: "Warn", error: "Error" } as const;

/** A stack line that ends in a source position, which a line of a message rarely does. */
const SOURCE_LINE = /^\s*at .*:\d+:\d+\)?$/;

/** The source lines of a stack, without the error's message, which can hold private data. */
const sourceLines = (error: Error, stack: unknown) =>
  (Predicate.isString(stack) ? stack : "")
    .replace(error.message, "")
    .split("\n")
    .filter((line) => SOURCE_LINE.test(line))
    .join("\n");

/** Where the error happened. */
const stackLines = (error: Error) => {
  const lines = sourceLines(error, error.stack);
  if (String.isNonEmpty(lines) || !Predicate.hasProperty(error, "errorStack")) return lines;
  // Better Auth's `APIError` has no source lines in `stack`. It keeps them in `errorStack`.
  return sourceLines(error, error.errorStack);
};

/** Better Auth's `logger` option, so its logs go through Effect's logger. Details are dropped. */
export const authLogger = Effect.map(Effect.context<never>(), (context): AuthLogger => ({
  log: (level, message, ...details) => {
    // The types say `message` is text, but Better Auth also passes an error there.
    const text =
      Predicate.isString(message) && String.isNonEmpty(message) ? message : "Better Auth failed";
    const error = Array.findFirst([message, ...details], Predicate.isError);
    const annotations = {
      "log.source": "better-auth",
      ...Option.match(error, {
        onNone: () => ({}),
        onSome: (found) => ({ "error.type": found.name, "error.stack": stackLines(found) }),
      }),
    };
    Effect.runSyncWith(context)(
      Effect.logWithLevel(SEVERITY[level])(text).pipe(Effect.annotateLogs(annotations)),
    );
  },
}));
