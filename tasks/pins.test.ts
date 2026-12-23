import { assert, it } from "@effect/vitest";
import * as CliError from "effect/cli/CliError";
import * as Effect from "effect/Effect";
import { PinError, readPin } from "./pins.ts";

const manifest = JSON.stringify({
  dependencies: { effect: "4.2.1", alchemy: "2.0.0-beta.88" },
  devDependencies: { vitest: "5.1.2", ranged: "^4.2.1" },
});

it.effect("reads an exact version", () =>
  Effect.gen(function* () {
    const version = yield* readPin(manifest, "effect");
    assert.strictEqual(version, "4.2.1");
  }),
);

it.effect("reads a prerelease", () =>
  Effect.gen(function* () {
    const version = yield* readPin(manifest, "alchemy");
    assert.strictEqual(version, "2.0.0-beta.88");
  }),
);

it.effect("reads devDependencies", () =>
  Effect.gen(function* () {
    const version = yield* readPin(manifest, "vitest");
    assert.strictEqual(version, "5.1.2");
  }),
);

it.effect("rejects a range", () =>
  Effect.gen(function* () {
    const error = yield* Effect.flip(readPin(manifest, "ranged"));
    assert.instanceOf(error, PinError);
    assert.deepInclude(error, {
      package: "ranged",
      found: "^4.2.1",
      message: "package.json must pin ranged to an exact version, found ^4.2.1",
    });
    assert.strictEqual(error[CliError.userMessage], error.message);
  }),
);

it.effect("rejects a missing package", () =>
  Effect.gen(function* () {
    const error = yield* Effect.flip(readPin(manifest, "nope"));
    assert.instanceOf(error, PinError);
    assert.deepInclude(error, { package: "nope", found: "nothing" });
  }),
);

it.effect("works without either dependency key", () =>
  Effect.gen(function* () {
    const error = yield* Effect.flip(readPin("{}", "effect"));
    assert.instanceOf(error, PinError);
  }),
);

it.effect("rejects a manifest that isn't JSON", () =>
  Effect.gen(function* () {
    const error = yield* Effect.flip(readPin("not json", "effect"));
    assert.strictEqual(error._tag, "SchemaError");
  }),
);
