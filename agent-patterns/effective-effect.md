# Effective Effect

Rules for agents writing Effect 4 code in this repo. Checked against Effect 4.2.1.

Precedence when sources disagree: root `AGENTS.md`, this file, `LLMS.md` in the Effect repo, the website docs, `effect-solutions` guides.

Each rule names its source:

- `[llms]`: `LLMS.md` and `ai-docs/` in the Effect repo
- `[agents]`: `.agents/` in the Effect repo, its contributor rules
- `[docs]`: effect.website v4 docs
- `[jsdoc]`: comments in Effect's source
- `[tsgo]`: a rule documented by `@effect/tsgo`; some are off by default
- `[repo]`: a rule of this repo, not of Effect

## Quick reference

| Prefer                                             | Not                                             | Source     |
| -------------------------------------------------- | ----------------------------------------------- | ---------- |
| `Equal.equals(a, b)`                               | `a === b`, `a == b`                             | docs       |
| `Equal.equals(text, "")` or `String.isEmpty(text)` | `text === ""`, `text.length === 0`              | repo       |
| `import * as Effect from "effect/Effect"`          | `import { Effect } from "effect"`               | repo       |
| `Effect.fn("Orders.find")(function* (id) {})`      | `(id) => Effect.gen(function* () {})`           | llms       |
| `Effect.fn("name")(body, Effect.scoped)`           | `Effect.fn("name")(body).pipe(...)`             | llms       |
| `return yield* new NotFound({ id })`               | `yield* new NotFound({ id })`                   | llms, tsgo |
| `const x = yield* load; use(x)`                    | `use(yield* load)`                              | tsgo       |
| `Schema.TaggedError`                               | `new Error()`, `throw`                          | llms, repo |
| `Schema.fromJsonString(Shape)`                     | `JSON.parse(text)`                              | llms, tsgo |
| `Predicate.isString(x)`                            | `typeof x === "string"`, own `isString`         | llms       |
| `Effect.tryPromise({ try, catch })`                | `Effect.promise` on a Promise that can reject   | jsdoc      |
| `Effect.catchTag("NotFound", (e) => ...)`          | `Effect.catch` with a check on `_tag`           | llms, tsgo |
| `Effect.map((x) => f(x))`                          | `Effect.map(f)`, `flow`                         | docs       |
| `DateTime.now`, `Clock`                            | `new Date()`, `Date.now()`                      | llms       |
| `Config.String("PORT")`                            | `process.env.PORT`                              | tsgo       |
| `Effect.log`, `Console.log` from Effect            | global `console.log`                            | tsgo       |
| `assert` from `@effect/vitest`                     | `expect`                                        | agents     |
| `it.effect`                                        | `Effect.runSync`, `Effect.runPromise` in a test | agents     |

## Equality

Use `Equal.equals` to compare values. `[docs]` "In Effect it's advisable to stop using JavaScript's `===` and `==` operators and instead rely on the `Equal.equals` function."

```ts
import * as Equal from "effect/Equal";

const saved = { id: 1, tags: ["a"] };
const loaded = { id: 1, tags: ["a"] };

export const wrong = saved === loaded; // false: compares references
export const right = Equal.equals(saved, loaded); // true: compares contents
```

Keep `===` in one case: when TypeScript must narrow a type and no Effect guard exists. `Equal.equals` returns a plain `boolean`, so it never narrows. Prefer a guard: `Predicate.isNotUndefined`, `Predicate.isNotNull`, `Option.isSome`, `Predicate.isTagged`.

```ts
import * as Predicate from "effect/Predicate";

export const shout = (name: string | undefined) => {
  // Equal.equals(name, undefined) would leave `name` as string | undefined below.
  if (Predicate.isUndefined(name)) {
    return "";
  }
  return name.toUpperCase();
};
```

Gotchas:

- `Equal.equals` accepts two unrelated types. `Equal.equals(1, "1")` compiles and is always `false`; `1 === "1"` is a compile error. Check that both sides have the same type.
- Never mutate an object after comparing it. Results are cached per object pair. `[jsdoc]`
- Every enumerable field counts, including timestamps and request IDs. Compare the ID when that is the question.
- `Set` and `Map` compare object keys by reference. Use `HashSet` and `HashMap` for object keys.
- `NaN` equals `NaN`.
- `Equal.equals` compares two `Redacted` values without unwrapping them, for example a password and its confirmation field. `[llms]` It is not constant-time: never use it to check a token, API key or signature.

Note: Effect's own source and examples use `===` on primitives. Do not copy that here; this repo follows the docs.

## Functions

A function that returns an Effect is an `Effect.fn`. Do not write a function that only wraps `Effect.gen`. `[llms]`

```ts
import * as Effect from "effect/Effect";

// Not this
export const loadBefore = (id: string) =>
  Effect.gen(function* () {
    yield* Effect.log("loading", id);
    return id;
  });

// This: adds a tracing span and better stack traces
export const load = Effect.fn("Orders.load")(function* (id: string) {
  yield* Effect.log("loading", id);
  return id;
});
```

- Name the span `"Module.operation"`. `[repo]`
- Use `Effect.fnUntraced` for small internal helpers and hot paths. `[llms]`
- Pass extra behavior as later arguments: `Effect.fn("x")(body, Effect.scoped)`. Do not call `.pipe` on it. `[llms]`
- Use `Effect.gen` for a value that takes no arguments, such as a layer body.

## Errors

Expected failures are `Schema.TaggedError` classes and appear in the type. Bugs are defects and do not.

```ts
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

// The brand stops TypeScript from accepting another class with the same fields.
export class NotFound extends Schema.TaggedError<NotFound, { readonly brand: unique symbol }>()(
  "NotFound",
  { id: Schema.String },
) {
  override get message() {
    return `No order ${this.id}`;
  }
}

export const find = Effect.fn("Orders.find")(function* (id: string) {
  if (id.startsWith("x")) {
    // `return` tells TypeScript that nothing runs after this line.
    return yield* new NotFound({ id });
  }
  return { id };
});

export const findOrDefault = Effect.fn("Orders.findOrDefault")(function* (id: string) {
  return yield* find(id).pipe(
    Effect.catchTag("NotFound", (error) => Effect.succeed({ id: error.id })),
  );
});
```

Gotchas:

- `Effect.sync` and `Effect.promise` turn a throw or rejection into a defect. Use `Effect.try` and `Effect.tryPromise` when it can fail. `[jsdoc]`
- `Effect.catch`, `catchTag`, `retry` and `ignore` skip a cause that contains a defect. `[jsdoc]`
- A throw inside a `catch` mapper is a defect. Return the error instead. `[jsdoc]`
- Do not name an error field `name`. It hides the error's own name in logs. `[tsgo]`
- `Schedule.recurs(3)` allows 3 retries after the first try, so 4 runs. `[jsdoc]`

## Data

Decode everything that comes from outside with Schema: bodies, files, storage, config, model output.

```ts
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

const OrderId = Schema.String.pipe(Schema.brand("OrderId"));

export const Order = Schema.Struct({ id: OrderId, total: Schema.Finite });
export type Order = typeof Order.Type;

const OrderJson = Schema.fromJsonString(Order);

// Fails with SchemaError on bad JSON or a wrong shape
export const parseOrder = Effect.fn("Orders.parse")(function* (text: string) {
  return yield* Schema.decodeEffect(OrderJson)(text);
});
```

- Give the schema and its type the same name.
- Brand IDs so an `OrderId` cannot be passed as a `UserId`. `[docs]`
- No `any`, `as` or `!`. Decode or narrow instead. `[repo]`

## Services and layers

A service says what it can do. A layer builds it. Callers never see what the layer needed.

```ts
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import type * as PlatformError from "effect/PlatformError";

export class Notes extends Context.Service<
  Notes,
  { readonly read: (file: string) => Effect.Effect<string, PlatformError.PlatformError> }
>()("app/notes/Notes") {
  static readonly layerNoDeps = Layer.effect(
    Notes,
    Effect.gen(function* () {
      // Taken once, when the layer is built. `read` requires nothing.
      const fs = yield* FileSystem.FileSystem;

      const read = Effect.fn("Notes.read")(function* (file: string) {
        return yield* fs.readFileString(file);
      });

      return Notes.of({ read });
    }),
  );
}
```

- The identifier is the package name plus the path to the service file: `"app/notes/Notes"`. `[llms]` For code in `tasks/`, start with `tasks/`. `[repo]`
- `layer` has its dependencies provided. `layerNoDeps` still requires them. `layerTest` or `layerMemory` is a fake. `[llms]`
- Return the implementation through `Notes.of({ ... })`.
- Do not list dependencies in a method's type. That leaks them to every caller. `[tsgo]`
- `Layer.provide` hides the dependency. `Layer.provideMerge` also exposes it, which tests often need. `[llms]`
- `Layer.mergeAll` builds in parallel. Do not merge layers that depend on each other. `[tsgo]`
- Provide layers once, at the entry point or test. Do not chain `Effect.provide` calls. `[tsgo]`
- Keep mutable state in `Ref`, not `let`.

## Resources and concurrency

- Pair every acquire with its release: `Effect.acquireRelease(open, close)`. `[llms]`
- Use the scoped variants, such as `makeTempDirectoryScoped`, so cleanup also runs on failure.
- `Effect.all` and `Effect.forEach` run one at a time by default. Set `{ concurrency: n }` for parallel work, and never leave it unbounded over user input.
- Interrupting a Promise only stops it if it uses the `AbortSignal` it is given. `[jsdoc]`
- `spawner.string` and `spawner.lines` ignore the exit code. Spawn the command and check `exitCode` when failure matters.

## Running

Only an entry point runs an Effect: `BunRuntime.runMain`, `NodeRuntime.runMain` or `Layer.launch`. `runMain` interrupts fibers and runs finalizers on Ctrl+C; `Effect.runPromise` does not. `[docs]`

## Files

One main thing per file. Support for this in Effect:

- The official app layout has "one Query per file" and "one file per route". `[llms]`
- "A test sits next to the file it tests." `[llms]`
- 120 of the 150 top-level modules in `packages/effect/src` have a test file with the same name.

What counts as one thing: a service with its errors and layers, a schema with its type, one component, one query. Do not split a service from its own errors, and do not make a file per function.

```text
src/orders/
  Order.ts          schema, type, brand
  Order.test.ts     decoding: valid, malformed, both sides of each limit
  Orders.ts         service, its errors, its layers
  Orders.test.ts    behavior through the service, using layerTest
```

- Name a folder after its service or domain type. Never `shared/`, `core/` or `utils/`. `[llms]`
- Keep small apps flat under `src/` until a second responsibility appears. `[repo]`
- File names: this repo has lowercase files (`model.ts`, `pins.ts`); Effect uses the module name (`Notes.ts`). Follow the files already in the folder.

## Tests

Order of work. Effect has no official TDD rule; this is ours. Its contributor guide does ask that a type regression test be seen to fail first.

1. Create `Orders.test.ts` with one test for one behavior.
2. Run `mise run test src/orders/Orders.test.ts`. It must fail for the reason you expect.
3. Write the least code that passes.
4. Repeat for the next behavior, including each typed failure.
5. Refactor with tests green, then run `mise run check`.

Never run `bun test`. It is a different runner.

```ts
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";

class NotFound extends Schema.TaggedError<NotFound, { readonly brand: unique symbol }>()(
  "NotFound",
  { id: Schema.String },
) {}

const find = Effect.fn("Orders.find")(function* (id: string) {
  return yield* new NotFound({ id });
});

describe("Orders", () => {
  it.effect("fails when the order is missing", () =>
    Effect.gen(function* () {
      // flip moves the error into the success channel, so it can be asserted
      const error = yield* Effect.flip(find("x1"));
      assert.strictEqual(error._tag, "NotFound");
      assert.strictEqual(error.id, "x1");
    }),
  );

  it.effect("waits a minute without waiting", () =>
    Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(Effect.sleep("1 minute").pipe(Effect.as("done")));
      yield* TestClock.adjust("1 minute");
      const result = yield* Fiber.join(fiber);
      assert.strictEqual(result, "done");
    }),
  );
});
```

- `it.effect` for Effects, `it` for synchronous code, `it.live` only for real time. `[agents]`
- Plain `it` does not run an Effect it is given. The test passes and checks nothing. `[tsgo]`
- `it.effect` closes the test's scope. Do not add `Effect.scoped` around the body. `[agents]`
- Under `it.effect`, time stands still. `Effect.sleep` hangs until `TestClock.adjust`.
- Effect UI's `play.expect` is a different API. Keep using it in Play tests.
- `assert.strictEqual` for primitives, `assert.deepStrictEqual` for structures.
- `layer(L)("name", (it) => ...)` builds `L` once for the block, so state carries over between its tests. Provide the layer inside each test when tests must be isolated. `[llms]`
- Replace a dependency with a test layer. Never mock a module. `[repo]`
- Never assert inside an `if`. It passes silently when the condition is false.

## Before finishing

1. No `===` left except where it narrows a type.
2. Every function returning an Effect is an `Effect.fn` or `Effect.fnUntraced`. Test callbacks such as `it.effect("...", () => Effect.gen(...))` are exempt.
3. Every raised error is `return yield*`.
4. No `yield*` inside a call's arguments.
5. Every new file with behavior has its own test, and each typed failure is tested. Files with only data or types, and entry points, need none.
6. `mise run check` passes.
