// Code that breaks this repo's rules on purpose. gates.test.ts checks that each line under an
// `expect:` comment is reported by exactly those rules, and that no other line is reported.
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Schema from "effect/Schema";
// expect: effect(no-barrel-imports)
import { pipe } from "effect";
// expect: repo(no-expect)
import { assert, expect, it } from "@effect/vitest";
// expect: eslint(no-restricted-imports), TS2307
import * as Vendored from "../../repos/nothing/index.ts";

export const used = [pipe, expect, Vendored];

export class NotFound extends Schema.TaggedError<NotFound, { readonly brand: unique symbol }>()(
  "NotFound",
  { id: Schema.String },
) {}
// expect: effect(schemaClassMissingBrand), effect(errorPayloadShadowsName)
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
// expect: effect(prefer-effect-is), repo(no-strict-equality)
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
// expect: effect(effect-catchall-default), effect(catchToOrElseSucceed)
export const swallowed = find("x").pipe(Effect.catch(() => Effect.succeed("none")));
// expect: effect(avoid-direct-tag-checks), repo(no-strict-equality)
export const tagCheck = (error: NotFound | Unbranded) => error._tag === "NotFound";

// expect: repo(no-or-die)
export const hidden = find("x").pipe(Effect.orDie);

// Data and environment
// expect: eslint(no-restricted-properties)
export const parsed: string = JSON.parse("1");
declare const storage: {
  readonly get: <T = unknown>(key: string) => T;
  readonly exec: <T>(query: string) => ReadonlyArray<T>;
};
// expect: repo(no-asserted-read)
export const room = storage.get<{ readonly name: string }>("room");
// expect: repo(no-asserted-read)
export const rows = storage.exec<{ readonly total: number }>("SELECT total FROM orders");
export const unread = storage.get<unknown>("room");
export const untyped = storage.get("room");
// expect: typescript(no-explicit-any)
export const anything = (value: any) => value;
// expect: typescript(consistent-type-assertions)
export const cast = (value: string) => value as "a";
// expect: effect(avoid-non-null-assertion)
export const bang = (value?: string) => value!;
// expect: effect(require-schema-type-alias), effect(avoid-schema-suffix)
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
export const token = "bg-card text-muted-foreground border-transparent";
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
