import * as Array from "effect/Array";
import * as Console from "effect/Console";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Record from "effect/Record";
import * as Schema from "effect/Schema";
import { type CommandFailed, type DirtyTree, makeShell } from "./shell.ts";

const Manifest = Schema.fromJsonString(
  Schema.Struct({
    overrides: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  }),
);

export type UpdateError =
  | CommandFailed
  | DirtyTree
  | PlatformError.PlatformError
  | Schema.SchemaError;

/** Moves every dependency and override to its latest version, and commits the result. */
export class Updater extends Context.Service<
  Updater,
  { readonly update: Effect.Effect<void, UpdateError> }
>()("tasks/Updater") {
  /** `cwd` is any directory inside the repository; it defaults to the process's own. */
  static readonly layerNoDeps = (options?: { readonly cwd?: string }) =>
    Layer.effect(
      Updater,
      Effect.gen(function* () {
        // Taken once, when the layer is built, so `update` itself requires nothing.
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const shell = yield* makeShell;

        // `bun update` leaves a version written in `overrides` alone, and an old one holds its package back.
        const updateOverrides = Effect.fn("Updater.updateOverrides")(function* (root: string) {
          const text = yield* fs.readFileString(path.join(root, "package.json"));
          const { overrides = {} } = yield* Schema.decodeEffect(Manifest)(text);
          // `bun update` moves the catalog, and a `catalog:` override follows it.
          const ownVersions = Record.filter(overrides, (found) => !Equal.equals(found, "catalog:"));
          const settings = yield* Effect.forEach(
            Record.keys(ownVersions),
            Effect.fnUntraced(function* (name) {
              const latest = yield* shell.query(root, "bun", ["pm", "view", name, "version"]);
              return `overrides.${name}=${latest}`;
            }),
            { concurrency: 8 },
          );
          if (Array.isReadonlyArrayNonEmpty(settings)) {
            yield* shell.run(root, "bun", ["pm", "pkg", "set", ...settings]);
          }
        });

        const update = Effect.gen(function* () {
          const root = yield* shell.findRoot(options?.cwd);
          yield* shell.requireCleanTree(root);
          yield* updateOverrides(root);
          yield* shell.run(root, "bun", ["update", "--latest"]);

          const changed = yield* shell.changes(root);
          if (Equal.equals(changed, "")) {
            return yield* Console.log("Every dependency is already at its latest version.");
          }
          // Commits these two files only. sync-repos needs a clean tree after this.
          yield* shell.run(root, "git", [
            "commit",
            "--message",
            "Update dependencies",
            "--",
            "package.json",
            "bun.lock",
          ]);
        }).pipe(Effect.withSpan("Updater.update"));

        return Updater.of({ update });
      }),
    );
}
