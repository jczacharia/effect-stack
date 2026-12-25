import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, layer } from "@effect/vitest";
import * as Array from "effect/Array";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as FileSystem from "effect/FileSystem";
import * as Record from "effect/Record";
import * as Schema from "effect/Schema";
import { exactVersion, readPin } from "./pins.ts";
import { repos } from "./repos.ts";

const Versions = Schema.Record(Schema.String, Schema.String);

const Manifest = Schema.fromJsonString(
  Schema.Struct({
    workspaces: Schema.Struct({ catalog: Versions }),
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
  const { catalog } = manifest.workspaces;
  // An override that says `catalog:` has no version of its own.
  const ownOverrides = Record.filter(
    manifest.overrides,
    (found) => !Equal.equals(found, "catalog:"),
  );
  return { fs, text, manifest, catalog, ownOverrides };
});

/** The packages in `versions` that match `name` but aren't at `version`. */
const strays = (versions: Record<string, string>, name: RegExp, version: string | undefined) =>
  Record.keys(
    Record.filter(versions, (found, key) => name.test(key) && !Equal.equals(found, version)),
  );

const effectFamily = /^(effect|@effect\/(platform-\w+|platform-node-shared|vitest|ui-devtools))$/;
const alchemyFamily = /^(alchemy|@alchemy\.run\/.+)$/;

layer(NodeServices.layer)("dependencies", (it) => {
  it.effect("are pinned to exact versions in the catalog", () =>
    Effect.gen(function* () {
      const { text, catalog } = yield* load;
      yield* Effect.forEach(Record.keys(catalog), (name) => readPin(text, name), {
        concurrency: 1,
        discard: true,
      });
    }),
  );

  it.effect("take their versions from the catalog or the workspace", () =>
    Effect.gen(function* () {
      const { manifest } = yield* load;
      const written = { ...manifest.dependencies, ...manifest.devDependencies };
      const own = Record.filter(written, (found) => !["catalog:", "workspace:*"].includes(found));
      assert.deepStrictEqual(own, {});
    }),
  );

  it.effect("write an exact version in every override of their own", () =>
    Effect.gen(function* () {
      const { ownOverrides } = yield* load;
      const inexact = Record.filter(ownOverrides, (found) => !exactVersion.test(found));
      assert.deepStrictEqual(inexact, {});
    }),
  );

  it.effect("keep every Effect package, and its overrides, on one version", () =>
    Effect.gen(function* () {
      const { catalog, ownOverrides } = yield* load;
      assert.deepStrictEqual(strays(catalog, effectFamily, catalog["effect"]), []);
      assert.deepStrictEqual(strays(ownOverrides, effectFamily, catalog["effect"]), []);
    }),
  );

  it.effect("keep every Alchemy package on one version", () =>
    Effect.gen(function* () {
      const { catalog, ownOverrides } = yield* load;
      assert.deepStrictEqual(strays(catalog, alchemyFamily, catalog["alchemy"]), []);
      assert.deepStrictEqual(strays(ownOverrides, alchemyFamily, catalog["alchemy"]), []);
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
