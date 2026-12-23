import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { PinError, readPin } from "./pins.ts";

const manifest = JSON.stringify({
  dependencies: { effect: "4.2.1", alchemy: "2.0.0-beta.88" },
  devDependencies: { vitest: "5.1.2", ranged: "^4.2.1" },
});

it.effect("reads an exact version", () =>
  Effect.gen(function* () {
    expect(yield* readPin(manifest, "effect")).toBe("4.2.1");
  }),
);

it.effect("reads a prerelease", () =>
  Effect.gen(function* () {
    expect(yield* readPin(manifest, "alchemy")).toBe("2.0.0-beta.88");
  }),
);

it.effect("reads devDependencies", () =>
  Effect.gen(function* () {
    expect(yield* readPin(manifest, "vitest")).toBe("5.1.2");
  }),
);

it.effect("rejects a range", () =>
  Effect.gen(function* () {
    const error = yield* Effect.flip(readPin(manifest, "ranged"));
    expect(error).toBeInstanceOf(PinError);
    expect(error).toMatchObject({
      package: "ranged",
      found: "^4.2.1",
      message: "package.json must pin ranged to an exact version, found ^4.2.1",
    });
  }),
);

it.effect("rejects a missing package", () =>
  Effect.gen(function* () {
    const error = yield* Effect.flip(readPin(manifest, "nope"));
    expect(error).toBeInstanceOf(PinError);
    expect(error).toMatchObject({ package: "nope", found: "nothing" });
  }),
);

it.effect("works without either dependency key", () =>
  Effect.gen(function* () {
    const error = yield* Effect.flip(readPin("{}", "effect"));
    expect(error).toBeInstanceOf(PinError);
  }),
);

it.effect("rejects a manifest that isn't JSON", () =>
  Effect.gen(function* () {
    const error = yield* Effect.flip(readPin("not json", "effect"));
    expect(error._tag).toBe("SchemaError");
  }),
);
