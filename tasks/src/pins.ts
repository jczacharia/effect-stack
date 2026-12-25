import * as CliError from "effect/cli/CliError";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

const Dependencies = Schema.Record(Schema.String, Schema.String);

// The parts of package.json we read, decoded straight from its text.
const Manifest = Schema.fromJsonString(
  Schema.Struct({
    workspaces: Schema.optionalKey(Schema.Struct({ catalog: Schema.optionalKey(Dependencies) })),
  }),
);

// 1.2.3, optionally followed by a prerelease such as -beta.88. No ranges (^, ~, >=).
export const exactVersion = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

/** package.json's catalog doesn't pin this package to one exact version. */
// The brand keeps TypeScript from accepting another error class with the same fields.
export class PinError extends Schema.TaggedError<PinError, { readonly brand: unique symbol }>()(
  "PinError",
  { package: Schema.String, found: Schema.String },
) {
  override get message() {
    return `package.json must pin ${this.package} to an exact version in workspaces.catalog, found ${this.found}`;
  }
  // The command line shows this text instead of logging the error with its stack.
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** Reads the exact version package.json's catalog pins `name` to. */
export const readPin = Effect.fn("Pins.readPin")(function* (manifest: string, name: string) {
  const { workspaces } = yield* Schema.decodeEffect(Manifest)(manifest);
  const found = workspaces?.catalog?.[name] ?? "nothing";
  if (!exactVersion.test(found)) {
    // Yielding a tagged error fails the Effect; `return` tells TypeScript nothing runs after it.
    return yield* PinError.make({ package: name, found });
  }
  return found;
});
