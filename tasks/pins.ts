import * as CliError from "effect/cli/CliError";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

const Dependencies = Schema.Record(Schema.String, Schema.String);

// The parts of package.json we read, decoded straight from its text.
const Manifest = Schema.fromJsonString(
  Schema.Struct({
    dependencies: Schema.optionalKey(Dependencies),
    devDependencies: Schema.optionalKey(Dependencies),
  }),
);

// 1.2.3, optionally followed by a prerelease such as -beta.88. No ranges (^, ~, >=).
const exactVersion = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

/** package.json doesn't pin this package to one exact version. */
// The brand keeps TypeScript from accepting another error class with the same fields.
export class PinError extends Schema.TaggedError<PinError, { readonly brand: unique symbol }>()(
  "PinError",
  { package: Schema.String, found: Schema.String },
) {
  override get message() {
    return `package.json must pin ${this.package} to an exact version, found ${this.found}`;
  }
  // The command line shows this text instead of logging the error with its stack.
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** Reads the exact version package.json pins `name` to. */
export const readPin = Effect.fn("Pins.readPin")(function* (manifest: string, name: string) {
  const { dependencies, devDependencies } = yield* Schema.decodeEffect(Manifest)(manifest);
  // A package listed in both takes its devDependencies version.
  const pins = { ...dependencies, ...devDependencies };
  const found = pins[name] ?? "nothing";
  if (!exactVersion.test(found)) {
    // Yielding a tagged error fails the Effect; `return` tells TypeScript nothing runs after it.
    return yield* new PinError({ package: name, found });
  }
  return found;
});
