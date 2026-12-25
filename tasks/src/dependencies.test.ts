import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Record from "effect/Record";
import * as Schema from "effect/Schema";

const Versions = Schema.Record(Schema.String, Schema.String);
const Listed = Versions.pipe(Schema.withDecodingDefaultKey(Effect.succeed({})));

const Manifest = Schema.fromJsonString(
  Schema.Struct({ dependencies: Listed, devDependencies: Listed }),
);
const RootManifest = Schema.fromJsonString(
  Schema.Struct({
    workspaces: Schema.Struct({ catalog: Versions }),
    dependencies: Listed,
    devDependencies: Listed,
  }),
);
const Source = Schema.fromJsonString(Schema.Struct({ version: Schema.String }));

const load = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const text = yield* fs.readFileString("package.json");
  const root = yield* Schema.decodeEffect(RootManifest)(text);
  return { fs, root, catalog: root.workspaces.catalog };
});

// 1.2.3, optionally with a prerelease such as -beta.88. No ranges.
const exactVersion = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

layer(NodeServices.layer)("dependencies", (it) => {
  it.effect("have one exact version, in the catalog", () =>
    Effect.gen(function* () {
      const { fs, catalog } = yield* load;
      assert.deepStrictEqual(
        Record.filter(catalog, (version) => !exactVersion.test(version)),
        {},
      );
      const folders = yield* fs.readDirectory("packages");
      const packages = [".", "e2e", "tasks", ...folders.map((folder) => `packages/${folder}`)];
      const own = yield* Effect.forEach(
        packages,
        Effect.fnUntraced(function* (folder) {
          const text = yield* fs.readFileString(`${folder}/package.json`);
          const { dependencies, devDependencies } = yield* Schema.decodeEffect(Manifest)(text);
          return Object.entries({ ...dependencies, ...devDependencies })
            .filter(([, version]) => !["catalog:", "workspace:*"].includes(version))
            .map(([name]) => `${folder}: ${name}`);
        }),
        { concurrency: 8 },
      );
      assert.deepStrictEqual(
        own.flat(),
        [],
        'Put the version in workspaces.catalog in the root package.json, and write "catalog:" here.',
      );
    }),
  );

  // Two versions of either family install side by side, and services from one don't match the other.
  it.effect("keep Effect on one version, and Alchemy on one version", () =>
    Effect.gen(function* () {
      const { catalog } = yield* load;
      const effect = /^(effect|@effect\/(platform-\w+|vitest|ui-devtools))$/;
      const alchemy = /^(alchemy|@alchemy\.run\/.+)$/;
      const strays = Record.filter(
        catalog,
        (version, name) =>
          (effect.test(name) && version !== catalog["effect"]) ||
          (alchemy.test(name) && version !== catalog["alchemy"]),
      );
      assert.deepStrictEqual(strays, {});
    }),
  );

  it.effect(
    "are only tools at the root, because every package can import what the root lists",
    () =>
      Effect.gen(function* () {
        const { root } = yield* load;
        assert.deepStrictEqual(Record.keys({ ...root.dependencies, ...root.devDependencies }), [
          "@effect/tsgo",
          "oxfmt",
          "oxlint",
          "tsrs",
          "vitest",
        ]);
      }),
  );

  it.effect("match the source in reference-repos/, where it is cloned", () =>
    Effect.gen(function* () {
      const { fs, catalog } = yield* load;
      const names = yield* Effect.filter(["effect", "alchemy"], (name) =>
        fs.exists(`reference-repos/${name}`),
      );
      const cloned = yield* Effect.forEach(
        names,
        Effect.fnUntraced(function* (name) {
          const text = yield* fs.readFileString(
            `reference-repos/${name}/packages/${name}/package.json`,
          );
          const { version } = yield* Schema.decodeEffect(Source)(text);
          return [name, version] as const;
        }),
        { concurrency: 2 },
      );
      assert.deepStrictEqual(
        cloned,
        names.map((name) => [name, catalog[name] ?? ""] as const),
        "Run `mise run sync-repos`.",
      );
    }),
  );
});
