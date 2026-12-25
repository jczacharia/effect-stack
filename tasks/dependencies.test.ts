import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, layer } from "@effect/vitest";
import * as Array from "effect/Array";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as FileSystem from "effect/FileSystem";
import * as Record from "effect/Record";
import * as Schema from "effect/Schema";
import { readPin } from "./pins.ts";
import { repos } from "./repos.ts";

const Versions = Schema.Record(Schema.String, Schema.String);

const Manifest = Schema.fromJsonString(
  Schema.Struct({
    dependencies: Versions,
    devDependencies: Versions,
    overrides: Versions,
    patchedDependencies: Versions.pipe(Schema.withDecodingDefaultKey(Effect.succeed({}))),
  }),
);

const Vendored = Schema.fromJsonString(Schema.Struct({ version: Schema.String }));

const load = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const text = yield* fs.readFileString("package.json");
  const manifest = yield* Schema.decodeEffect(Manifest)(text);
  const installed = { ...manifest.dependencies, ...manifest.devDependencies };
  return { fs, text, manifest, installed };
});

/** The packages in `versions` that match `name` but aren't at `version`. */
const strays = (versions: Record<string, string>, name: RegExp, version: string | undefined) =>
  Record.keys(
    Record.filter(versions, (found, key) => name.test(key) && !Equal.equals(found, version)),
  );

const effectFamily = /^(effect|@effect\/(platform-\w+|platform-node-shared|vitest|ui-devtools))$/;
const alchemyFamily = /^(alchemy|@alchemy\.run\/.+)$/;

layer(NodeServices.layer)("dependencies", (it) => {
  it.effect("are pinned to exact versions", () =>
    Effect.gen(function* () {
      const { text, installed } = yield* load;
      yield* Effect.forEach(Record.keys(installed), (name) => readPin(text, name), {
        concurrency: 1,
        discard: true,
      });
    }),
  );

  it.effect("keep every Effect package, and its overrides, on one version", () =>
    Effect.gen(function* () {
      const { installed, manifest } = yield* load;
      const all = { ...manifest.overrides, ...installed };
      assert.deepStrictEqual(strays(all, effectFamily, installed["effect"]), []);
      assert.deepStrictEqual(strays(manifest.overrides, effectFamily, installed["effect"]), []);
    }),
  );

  it.effect("keep every Alchemy package on one version", () =>
    Effect.gen(function* () {
      const { installed } = yield* load;
      assert.deepStrictEqual(strays(installed, alchemyFamily, installed["alchemy"]), []);
    }),
  );

  it.effect("have each patch explained in patches/README.md", () =>
    Effect.gen(function* () {
      const { fs, manifest } = yield* load;
      const readme = yield* fs.readFileString("patches/README.md");
      const active = readme.split("## Retired")[0] ?? "";
      const patched = Record.keys(manifest.patchedDependencies);
      assert.deepStrictEqual(
        patched.filter((name) => !active.includes(name)),
        [],
      );
    }),
  );

  // reference-repos/ is missing until the first `mise run sync-repos`, which is fine.
  it.effect("match the source in reference-repos/", () =>
    Effect.gen(function* () {
      const { fs, text } = yield* load;
      const outdated = yield* Effect.forEach(
        repos,
        Effect.fnUntraced(function* (repo) {
          const exists = yield* fs.exists(`reference-repos/${repo.name}`);
          if (!exists) {
            return [];
          }
          const file = `reference-repos/${repo.name}/packages/${repo.package}/package.json`;
          const vendoredText = yield* fs.readFileString(file);
          const { version } = yield* Schema.decodeEffect(Vendored)(vendoredText);
          const pin = yield* readPin(text, repo.package);
          return Equal.equals(version, pin)
            ? []
            : [`${repo.name}: reference-repos/ has ${version}, pinned ${pin}`];
        }),
        { concurrency: 1 },
      );
      assert.deepStrictEqual(
        Array.flatten(outdated),
        [],
        "reference-repos/ is out of date. Don't edit it: ask the user to commit and run `mise run sync-repos`, which makes commits.",
      );
    }),
  );
});
