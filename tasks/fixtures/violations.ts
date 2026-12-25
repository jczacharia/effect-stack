// Code that breaks this repo's rules on purpose. gates.test.ts checks that each line under an
// `expect:` comment is reported by exactly those rules, and that no other line is reported.
// expect: effect(nodeBuiltinImport)
import { readFileSync } from "node:fs";
import * as Cause from "effect/Cause";
import * as Config from "effect/Config";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as FileSystem from "effect/FileSystem";
// expect: effect(prefer-namespace-imports)
import { map } from "effect/Array";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Layer from "effect/Layer";
import * as Context from "effect/Context";
import * as Option from "effect/Option";
import { BrowserHost } from "effect/ui/html";
import { vi } from "vitest";
import * as Schema from "effect/Schema";
// expect: effect(no-barrel-imports)
import { pipe } from "effect";
// expect: repo(no-expect)
import { assert, expect, it } from "@effect/vitest";
// expect: TS2307, eslint(no-restricted-imports)
import * as Vendored from "../../reference-repos/nothing/index.ts";

export const used = [pipe, expect, Vendored, map, readFileSync];

export class NotFound extends Schema.TaggedError<NotFound, { readonly brand: unique symbol }>()(
  "NotFound",
  { id: Schema.String },
) {}
// expect: effect(errorPayloadShadowsName), effect(schemaClassMissingBrand)
export class Unbranded extends Schema.TaggedError<Unbranded>()("Unbranded", {
  name: Schema.String,
}) {}
// expect: effect(extendsNativeError)
export class Native extends Error {}

// Equality
// expect: repo(no-strict-equality)
export const strict = (a: string, b: string) => a === b;
export const structural = (a: string, b: string) => Equal.equals(a, b);
// expect: repo(no-strict-equality), effect(no-length-comparison)
export const empty = (a: string) => a.length === 0;
// expect: repo(no-strict-equality), effect(prefer-effect-is)
export const text = (a: string | number) => typeof a === "string";

// Functions
// expect: repo(prefer-effect-fn)
export const generator = (id: string) =>
  Effect.gen(function* () {
    yield* Effect.log(id);
    return id;
  });
// expect: repo(prefer-effect-fn)
export function piped(id: string) {
  return Effect.gen(function* () {
    yield* Effect.log(id);
    return id;
  }).pipe(Effect.asVoid);
}
export const inlineHandler = (found: Option.Option<string>) =>
  Option.match(found, {
    onNone: () =>
      Effect.gen(function* () {
        yield* Effect.log("none");
        yield* Effect.log("still none");
      }),
    onSome: Effect.log,
  });
// expect: repo(effect-fn-span-name)
export const badSpan = Effect.fn("load")(function* (id: string) {
  yield* Effect.log(id);
});
// expect: repo(effect-fn-span-name)
export const noSpan = Effect.fn(function* (id: string) {
  yield* Effect.log(id);
});
export const find = Effect.fn("Orders.find")(function* (id: string) {
  yield* Effect.log(id);
  return yield* new NotFound({ id });
});
export const forgotReturn = Effect.fn("Orders.forgotReturn")(function* (id: string) {
  // expect: effect(missingReturnYieldStar)
  yield* new NotFound({ id });
});
export const inArgument = Effect.fn("Orders.inArgument")(function* (id: string) {
  // expect: effect(yieldInCallArgument)
  return structural(yield* Effect.succeed(id), id);
});
export const throws = Effect.fn("Orders.throws")(function* (id: string) {
  yield* Effect.log(id);
  // expect: repo(no-throw), effect(avoid-untagged-errors)
  throw new Error(id);
});

// Errors
// expect: effect(effect-promise-vs-trypromise)
export const promise = Effect.promise(() => Promise.resolve(1));
// expect: effect(effectTryWithoutCatch)
export const tryPromise = Effect.tryPromise(() => Promise.resolve(1));
// expect: effect(catchToOrElseSucceed), effect(effect-catchall-default)
export const swallowed = find("x").pipe(Effect.catch(() => Effect.succeed("none")));
// expect: repo(no-strict-equality), effect(avoid-direct-tag-checks)
export const tagCheck = (error: NotFound | Unbranded) => error._tag === "NotFound";

// expect: repo(no-or-die)
export const hidden = find("x").pipe(Effect.orDie);

// Data and environment
// expect: eslint(no-restricted-properties)
export const parsed: string = JSON.parse("1");
declare const storage: {
  readonly get: <T = unknown>(key: string) => T;
  readonly exec: <T>(query: string) => ReadonlyArray<T>;
  readonly run: <T>(query: string) => ReadonlyArray<T>;
  readonly sql: <T>(query: TemplateStringsArray) => ReadonlyArray<T>;
};
// expect: repo(no-asserted-read)
export const room = storage.get<{ readonly name: string }>("room");
// expect: repo(no-asserted-read)
export const rows = storage.exec<{ readonly total: number }>("SELECT total FROM orders");
// expect: repo(no-asserted-read)
export const ran = storage.run<{ readonly total: number }>("SELECT total FROM orders");
// expect: repo(no-asserted-read)
export const tagged = storage.sql<{ readonly total: number }>`SELECT total FROM orders`;
export const unread = storage.get<unknown>("room");
export const untyped = storage.get("room");
// expect: typescript(no-explicit-any)
export const anything = (value: any) => value;
// expect: typescript(consistent-type-assertions)
export const cast = (value: string) => value as "a";
// expect: effect(avoid-non-null-assertion)
export const bang = (value?: string) => value!;
// expect: effect(avoid-schema-suffix), effect(require-schema-type-alias)
export const OrderSchema = Schema.Struct({
  // expect: effect(schemaNumber)
  total: Schema.Number,
});
// expect: effect(globalDate)
export const now = () => new Date();
// expect: effect(processEnv)
export const port = () => process.env["PORT"];
// expect: effect(globalConsole)
export const print = () => console.log("x");
// expect: effect(prefer-redacted-config)
export const secret = Config.String("API_KEY");

// Platform APIs that Effect replaces, outside and inside an Effect
// expect: effect(globalFetch)
export const fetched = () => fetch("/");
// expect: effect(globalRandom)
export const random = () => Math.random();
// expect: effect(globalTimers)
export const timer = () => setTimeout(() => {}, 1);
// expect: effect(cryptoRandomUUID)
export const uuid = () => crypto.randomUUID();
// expect: effect(newPromise)
export const promised = () => new Promise<void>((resolve) => resolve());
export const inEffect = Effect.fn("Orders.inEffect")(function* () {
  yield* Effect.log("start");
  // expect: effect(globalConsoleInEffect)
  console.log("x");
  // expect: effect(globalDateInEffect)
  const date = new Date();
  // expect: effect(globalFetchInEffect)
  const response = fetch("/");
  // expect: effect(globalRandomInEffect)
  const number = Math.random();
  // expect: effect(globalTimersInEffect)
  setTimeout(() => {}, 1);
  // expect: effect(cryptoRandomUUIDInEffect)
  const id = crypto.randomUUID();
  // expect: effect(processEnvInEffect)
  const env = process.env["PORT"];
  return [date, response, number, id, env];
});
export const nested = Effect.fn("Orders.nested")(function* () {
  yield* Effect.log("start");
  // expect: effect(nestedEffectGenYield)
  return yield* Effect.gen(function* () {
    yield* Effect.log("one");
    return yield* Effect.succeed(1);
  });
});
// expect: effect(preferSchemaTaggedError)
export class Plain extends Data.TaggedError("Plain")<{ readonly id: string }> {}
// expect: effect(instanceOfSchema)
export const isNotFound = (error: unknown) => error instanceof NotFound;
export const caught = () => {
  // expect: effect(avoid-try-catch)
  try {
    return used.length;
  } catch {
    return 0;
  }
};
// expect: effect(avoid-option-getorthrow)
export const unwrapped = (found: Option.Option<string>) => Option.getOrThrow(found);
// expect: effect(prefer-duration-constructors)
export const milliseconds = Effect.sleep(5000);
export const seconds = Effect.sleep("5 seconds");
// expect: typescript(ban-ts-comment)
// @ts-expect-error the types are wrong
export const silenced: number = "x";
declare const untypedError: Effect.Effect<string, unknown>;
// expect: effect(anyUnknownInErrorContext)
export const passesUnknown = untypedError.pipe(Effect.map((value) => value));
// expect: typescript(consistent-type-assertions), effect(no-chained-type-assertions)
export const chained = (value: string) => value as unknown as number;
class Counter extends Context.Service<Counter, { readonly next: Effect.Effect<number> }>()(
  "Counter",
) {}
export const counterLayer = Layer.effect(
  Counter,
  Effect.gen(function* () {
    yield* Effect.log("start");
    // expect: effect(avoid-mutable-state)
    let count = 0;
    return { next: Effect.sync(() => ++count) };
  }),
);
// expect: eslint(no-unused-vars)
const unused = 1;
export const failure = (cause: Cause.Cause<string>) =>
  // expect: effect(unstableApiUsage), effect(no-cause-in-http-response)
  HttpServerResponse.text(Cause.pretty(cause), { status: 500 });
export const temporary = Effect.fn("Files.temporary")(function* () {
  const fs = yield* FileSystem.FileSystem;
  // expect: effect(use-temp-file-scoped)
  return yield* fs.makeTempFile();
});
// expect: effect(no-module-mocking)
vi.mock("./service.ts");
// expect: effect(experimentalApiUsage)
export const mount = BrowserHost.mount;

// Running and concurrency
// expect: effect(missingConcurrencyOption)
export const all = Effect.all([find("a"), find("b")]);
// expect: effect(effect-run-in-body)
export const run = () => Effect.runPromise(Effect.log("x"));

// Styles
// expect: repo(no-raw-color)
export const raw = "rounded-md bg-red-500";
// expect: repo(no-raw-color)
export const template = `hover:text-white ${raw}`;
// expect: repo(no-raw-color)
export const important = "!bg-red-500";
// expect: repo(no-raw-color)
export const side = "border-t-red-500";
// expect: repo(no-raw-color)
export const offset = "ring-offset-white";
// expect: repo(no-raw-color)
export const functional = "bg-[rgb(1,2,3)]";
// expect: repo(no-raw-color)
export const newer = "placeholder-mauve-500";
export const token = "bg-card text-muted-foreground border-transparent border-t-2 bg-[url(/a.svg)]";
export const derived = "bg-[oklch(from_var(--primary)_0.9_c_h)]";
// expect: effect(no-unsupported-tailwind-spacing)
export const spacing = "p-1.125";

// Tests
// expect: effect(unstableApiUsage), vitest(expect-expect)
it("does nothing", () =>
  // expect: effect(floatingEffectInVitest)
  Effect.gen(function* () {
    yield* Effect.log("one");
    yield* Effect.log("two");
  }));
// expect: effect(unstableApiUsage)
it("may check nothing", () => {
  // expect: vitest(no-conditional-in-test)
  if (used.length > 5) {
    assert.isTrue(true);
  }
});
