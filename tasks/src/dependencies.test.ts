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
  "packages/domain": [],
  "packages/server": ["@app/domain"],
  "packages/web": ["@app/domain"],
  "packages/infra": ["@app/server", "@app/web"],
  e2e: ["@app/domain", "@app/web"],
  tasks: [],
};

/** The only packages that may use Alchemy, Cloudflare or agents. A new package may not. */
const platformUsers = ["packages/server", "packages/infra"];
// `@alchemy.run/domain` is the model library, which any package may use.
const platformPackage = /^(alchemy|agents|@alchemy\.run\/(?!domain$).+|@cloudflare\/.+)$/;

// Everything at the root can be imported from every package, so only tools belong there.
const rootPackages = ["@effect/tsgo", "@enfect/oxlint", "oxfmt", "oxlint", "tsrs", "vitest"];

const typecheck = "tsrs --noEmit --project .";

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
  // `packages/*` stands for every folder in packages/.
  const folders = yield* Effect.forEach(
    manifest.workspaces.packages,
    Effect.fnUntraced(function* (entry) {
      if (!entry.endsWith("/*")) {
        return [entry];
      }
      const parent = entry.slice(0, -2);
      const names = yield* fs.readDirectory(parent);
      return names.map((name) => `${parent}/${name}`);
    }),
    { concurrency: 1 },
  );
  const all = Array.flatten(folders);
  // Kept apart, so that one such folder fails one test instead of all of them.
  const withoutManifest = yield* Effect.filter(
    all,
    (folder) => fs.exists(`${folder}/package.json`).pipe(Effect.map((exists) => !exists)),
    { concurrency: 1 },
  );
  const packages = yield* Effect.forEach(
    Array.difference(all, withoutManifest),
    Effect.fnUntraced(function* (folder) {
      const written = yield* fs.readFileString(`${folder}/package.json`);
      const found = yield* Schema.decodeEffect(PackageManifest)(written);
      return { folder, ...found };
    }),
    { concurrency: 1 },
  );
  return { fs, text, manifest, catalog, ownOverrides, packages, withoutManifest };
});

/** The packages in `versions` that match `name` but aren't at `version`. */
const strays = (versions: Record<string, string>, name: RegExp, version: string | undefined) =>
  Record.keys(
    Record.filter(versions, (found, key) => name.test(key) && !Equal.equals(found, version)),
  );

const effectFamily = /^(effect|@effect\/(platform-\w+|platform-node-shared|vitest|ui-devtools))$/;
const alchemyFamily = /^(alchemy|@alchemy\.run\/.+)$/;

layer(NodeServices.layer)("dependencies", (it) => {
  it.effect("have a package.json in every package folder", () =>
    Effect.gen(function* () {
      const { fs, withoutManifest } = yield* load;
      const problems = yield* Effect.forEach(
        withoutManifest,
        Effect.fnUntraced(function* (folder) {
          const entries = yield* fs.readDirectory(folder);
          // Git leaves ignored files behind when a package is deleted.
          return entries.every((entry) => ["node_modules", "dist"].includes(entry))
            ? `${folder} is left over from a deleted package. Trash the folder.`
            : `${folder} has files but no package.json. Write one, as docs/architecture.md says under "When to add a package".`;
        }),
        { concurrency: 1 },
      );
      assert.deepStrictEqual(problems, [], problems.join("\n"));
    }),
  );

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
      assert.deepStrictEqual(
        own,
        [],
        `Put the version of ${own.join(", ")} in workspaces.catalog in the root package.json, and write "catalog:" in the package. For our own packages write "workspace:*".`,
      );
    }),
  );

  it.effect("know every workspace package, and name it after its folder", () =>
    Effect.gen(function* () {
      const { packages } = yield* load;
      assert.deepStrictEqual(
        packages.map(({ folder }) => folder).toSorted(),
        Record.keys(allowedAppDependencies).toSorted(),
        "List every workspace package in both package.json and allowedAppDependencies.",
      );
      assert.deepStrictEqual(
        packages.map(({ name }) => name),
        packages.map(({ folder }) => `@app/${folder.split("/").at(-1)}`),
      );
    }),
  );

  // `bun run --filter` passes over a package without the script, and without `--project .` a package
  // that has no tsconfig.json passes on the root's. Either way its files go unchecked.
  it.effect("typecheck every workspace package", () =>
    Effect.gen(function* () {
      const { packages } = yield* load;
      const unchecked = packages
        .filter(({ scripts }) => !Equal.equals(scripts["typecheck"], typecheck))
        .map(({ name }) => name);
      assert.deepStrictEqual(
        unchecked,
        [],
        `Give ${unchecked.join(", ")} the typecheck script "${typecheck}".`,
      );
    }),
  );

  // Without the base, a package loses the strict types and every Effect rule, and still passes.
  it.effect("share one TypeScript configuration", () =>
    Effect.gen(function* () {
      const { fs, packages } = yield* load;
      const read = Effect.fnUntraced(function* (file: string) {
        const text = yield* fs.readFileString(file);
        return text.replace(/^\s*\/\/.*$/gm, "");
      });
      const configs = yield* Effect.forEach(
        packages,
        Effect.fnUntraced(function* ({ folder }) {
          const config = yield* read(`${folder}/tsconfig.json`).pipe(
            Effect.orElseSucceed(() => ""),
          );
          const base = `${"../".repeat(folder.split("/").length)}tsconfig.base.json`;
          return { folder, config, base };
        }),
        { concurrency: 1 },
      );
      const apart = configs
        .filter(({ config, base }) => !config.includes(`"extends": "${base}"`))
        .map(({ folder, base }) => `${folder}/tsconfig.json must have "extends": "${base}".`);
      assert.deepStrictEqual(apart, [], apart.join("\n"));
      const ownRoot = configs
        .filter(({ config }) => config.includes('"rootDir":'))
        .map(({ folder }) => folder);
      assert.deepStrictEqual(
        ownRoot,
        [],
        "Don't set rootDir. It would let a package import another's files by path.",
      );
      const shared = yield* read("tsconfig.base.json");
      const guards = ['"moduleDetection": "force"', '"rootDir": "${configDir}"'];
      const missing = guards.filter((setting) => !shared.includes(setting));
      assert.deepStrictEqual(missing, [], `Put back in tsconfig.base.json: ${missing.join(", ")}`);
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
      assert.deepStrictEqual(found, [], `Use dependencies or devDependencies: ${found.join(", ")}`);
    }),
  );

  it.effect("keep every package's source in src/", () =>
    Effect.gen(function* () {
      const { fs, packages } = yield* load;
      const found = yield* Effect.forEach(
        packages,
        Effect.fnUntraced(function* ({ folder }) {
          const entries = yield* fs.readDirectory(folder);
          const others = entries.filter((entry) => !["src", "node_modules"].includes(entry));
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
      assert.deepStrictEqual(
        misplaced,
        [],
        `Move into the package's src/: ${misplaced.join(", ")}`,
      );
    }),
  );

  // skipLibCheck skips them, so one could declare a package that isn't listed.
  it.effect("write no declaration files", () =>
    Effect.gen(function* () {
      const { fs, packages } = yield* load;
      const found = yield* Effect.forEach(
        packages,
        Effect.fnUntraced(function* ({ folder }) {
          const files = yield* fs.readDirectory(folder, { recursive: true });
          return (
            files
              .filter((file) => !/^(node_modules|dist)\//.test(file))
              // `x.d.ts`, `x.d.mts`, `x.d.cts` and `x.d.css.ts`
              .filter((file) => /\.d\.([^/]+\.)?[cm]?ts$/.test(file))
              .map((file) => `${folder}/${file}`)
          );
        }),
        { concurrency: 1 },
      );
      const written = Array.flatten(found);
      assert.deepStrictEqual(
        written,
        [],
        `Declaration files aren't checked. Write the types in a .ts file: ${written.join(", ")}`,
      );
    }),
  );

  it.effect("keep code out of the root", () =>
    Effect.gen(function* () {
      const { fs } = yield* load;
      const entries = yield* fs.readDirectory(".");
      const misplaced = entries.filter(
        (entry) =>
          Equal.equals(entry, "src") || (entry.endsWith(".ts") && !entry.endsWith(".config.ts")),
      );
      assert.deepStrictEqual(misplaced, [], `Move into a package: ${misplaced.join(", ")}`);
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
      assert.deepStrictEqual(
        forbidden,
        [],
        `allowedAppDependencies refuses ${forbidden.join(", ")}. Move what both packages need into one that both may use. Change allowedAppDependencies only if the packages themselves should depend on each other.`,
      );
    }),
  );

  it.effect("keep the platform in the packages that may use it", () =>
    Effect.gen(function* () {
      const { packages } = yield* load;
      const forbidden = packages
        .filter(({ folder }) => !platformUsers.includes(folder))
        .flatMap(({ folder, ...listed }) =>
          Record.keys({
            ...listed.dependencies,
            ...listed.devDependencies,
            ...listed.peerDependencies,
            ...listed.optionalDependencies,
          })
            .filter((name) => platformPackage.test(name))
            .map((name) => `${folder}: ${name}`),
        );
      assert.deepStrictEqual(
        forbidden,
        [],
        forbidden
          .map(
            (found) =>
              `${found} is a platform package. Put the code that needs it in packages/server, or in packages/infra if it declares resources.`,
          )
          .join("\n"),
      );
    }),
  );

  it.effect("put only tools at the root", () =>
    Effect.gen(function* () {
      const { manifest } = yield* load;
      const written = Record.keys({ ...manifest.dependencies, ...manifest.devDependencies });
      const extra = written.filter((name) => !rootPackages.includes(name));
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
      assert.deepStrictEqual(manifest.dependencies, {});
      assert.deepStrictEqual(
        Record.keys(manifest.devDependencies).toSorted(),
        rootPackages.toSorted(),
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
