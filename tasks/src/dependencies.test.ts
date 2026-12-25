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

// A manifest may leave out either list.
const Listed = Versions.pipe(Schema.withDecodingDefaultKey(Effect.succeed({})));

// Read only to refuse them: these private packages have no use for either.
const refused = {
  peerDependencies: Schema.optionalKey(Versions),
  optionalDependencies: Schema.optionalKey(Versions),
};

const Manifest = Schema.fromJsonString(
  Schema.Struct({
    workspaces: Schema.Struct({ packages: Schema.Array(Schema.String), catalog: Versions }),
    dependencies: Listed,
    devDependencies: Listed,
    ...refused,
    overrides: Versions,
    patchedDependencies: Versions.pipe(Schema.withDecodingDefaultKey(Effect.succeed({}))),
  }),
);

const PackageManifest = Schema.fromJsonString(
  Schema.Struct({
    name: Schema.String,
    scripts: Listed,
    dependencies: Listed,
    devDependencies: Listed,
    ...refused,
  }),
);

/** Every workspace package, by folder, with the `@app` packages it may depend on. */
const allowedAppDependencies: Record<string, ReadonlyArray<string>> = {
  tasks: [],
};

// Everything at the root can be imported from every package, so only tools belong there.
const rootPackages = ["@effect/tsgo", "@enfect/oxlint", "oxfmt", "oxlint", "tsrs", "vitest"];

// Temporary: the app is still at the root. Remove this list when it moves into packages.
const appAtRoot = [
  "@alchemy.run/cloudflare",
  "@alchemy.run/frontend-frameworks",
  "@axe-core/playwright",
  "@cloudflare/workers-types",
  "@effect/platform-bun",
  "@effect/platform-node",
  "@effect/ui-devtools",
  "@effect/vitest",
  "@fontsource-variable/inter",
  "@fontsource/ibm-plex-mono",
  "@playwright/test",
  "@tailwindcss/vite",
  "@types/bun",
  "alchemy",
  "cn",
  "effect",
  "tailwindcss",
  "tw-animate-css",
  "vite",
];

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
  const packages = yield* Effect.forEach(
    manifest.workspaces.packages,
    Effect.fnUntraced(function* (folder) {
      const written = yield* fs.readFileString(`${folder}/package.json`);
      const found = yield* Schema.decodeEffect(PackageManifest)(written);
      return { folder, ...found };
    }),
    { concurrency: 1 },
  );
  return { fs, text, manifest, catalog, ownOverrides, packages };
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
      const { manifest, packages } = yield* load;
      const own = [manifest, ...packages].flatMap(({ dependencies, devDependencies }) =>
        Record.keys(
          Record.filter(
            { ...dependencies, ...devDependencies },
            (found) => !["catalog:", "workspace:*"].includes(found),
          ),
        ),
      );
      assert.deepStrictEqual(own, []);
    }),
  );

  it.effect("know every workspace package, and name it after its folder", () =>
    Effect.gen(function* () {
      const { manifest, packages } = yield* load;
      assert.deepStrictEqual(
        manifest.workspaces.packages.toSorted(),
        Record.keys(allowedAppDependencies).toSorted(),
        "List every workspace package in both package.json and allowedAppDependencies.",
      );
      assert.deepStrictEqual(
        packages.map(({ name }) => name),
        packages.map(({ folder }) => `@app/${folder.split("/").at(-1)}`),
      );
    }),
  );

  // `bun run --filter` passes over a package without the script, leaving its files unchecked.
  it.effect("typecheck every workspace package", () =>
    Effect.gen(function* () {
      const { packages } = yield* load;
      const unchecked = packages
        .filter(({ scripts }) => !Equal.equals(scripts["typecheck"], "tsrs --noEmit"))
        .map(({ name }) => name);
      assert.deepStrictEqual(unchecked, [], `Give ${unchecked} the script "tsrs --noEmit".`);
    }),
  );

  it.effect("list no peer or optional dependencies", () =>
    Effect.gen(function* () {
      const { manifest, packages } = yield* load;
      const found = [{ name: "the root", ...manifest }, ...packages].flatMap((listed) =>
        (["peerDependencies", "optionalDependencies"] as const)
          .filter((key) => key in listed)
          .map((key) => `${listed.name}: ${key}`),
      );
      assert.deepStrictEqual(found, [], `Use dependencies or devDependencies: ${found}`);
    }),
  );

  it.effect("keep every package's source in src/", () =>
    Effect.gen(function* () {
      const { fs, packages } = yield* load;
      const found = yield* Effect.forEach(
        packages,
        Effect.fnUntraced(function* ({ folder }) {
          const entries = yield* fs.readDirectory(folder);
          const others = entries.filter(
            (entry) => !["src", "fixtures", "node_modules"].includes(entry),
          );
          const nested = yield* Effect.forEach(
            others,
            Effect.fnUntraced(function* (entry) {
              const { type } = yield* fs.stat(`${folder}/${entry}`);
              if (Equal.equals(type, "Directory")) {
                const inside = yield* fs.readDirectory(`${folder}/${entry}`, { recursive: true });
                return inside.map((file) => `${folder}/${entry}/${file}`);
              }
              return /\.config\.ts$|^alchemy\.run\.ts$/.test(entry) ? [] : [`${folder}/${entry}`];
            }),
            { concurrency: 1 },
          );
          return Array.flatten(nested).filter((file) => file.endsWith(".ts"));
        }),
        { concurrency: 1 },
      );
      const misplaced = Array.flatten(found);
      assert.deepStrictEqual(misplaced, [], `Move into the package's src/: ${misplaced}`);
    }),
  );

  it.effect("only join packages that may depend on each other", () =>
    Effect.gen(function* () {
      const { packages } = yield* load;
      const forbidden = packages.flatMap(({ folder, dependencies, devDependencies }) =>
        Record.keys({ ...dependencies, ...devDependencies })
          .filter((name) => name.startsWith("@app/"))
          .filter((name) => !(allowedAppDependencies[folder] ?? []).includes(name))
          .map((name) => `${folder}: ${name}`),
      );
      assert.deepStrictEqual(forbidden, []);
    }),
  );

  it.effect("put only tools at the root", () =>
    Effect.gen(function* () {
      const { manifest } = yield* load;
      const written = Record.keys({ ...manifest.dependencies, ...manifest.devDependencies });
      const extra = written.filter((name) => ![...rootPackages, ...appAtRoot].includes(name));
      assert.deepStrictEqual(
        extra,
        [],
        extra
          .map(
            (name) =>
              `Add ${name} to the package that uses it. Everything at the root can be imported from every package.`,
          )
          .join("\n"),
      );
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
