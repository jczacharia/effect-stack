import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, layer } from "@effect/vitest";
import * as Array from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

/** Everything people and agents are told to read. docs/superpowers/ records past plans. */
const documents = [
  "AGENTS.md",
  "README.md",
  "docs/architecture.md",
  "docs/cloudflare.md",
  "docs/guardrails.md",
  "docs/tooling.md",
  "patches/README.md",
];

// [text](relative/path#anchor)
const links = /\]\((?!https?:|#)([^)#\s]+)/g;
// `docs/tooling.md`, `tasks/`: a path from the repo root, without globs or placeholders.
const paths =
  /`((?:packages|tasks|e2e|docs|public|patches|reference-repos|node_modules|\.claude|\.vscode|\.github)\/[\w./@-]*)`/g;

// `src/api.ts`, `src/**`: could be in any package.
const unplaced = /`(src\/[^`\n]*)`/g;

const capture = (text: string, pattern: RegExp) =>
  Array.fromIterable(text.matchAll(pattern)).flatMap(([, found]) => (found ? [found] : []));

layer(NodeServices.layer)("documents", (it) => {
  it.effect("only name files that exist", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const hasVendored = yield* fs.exists("reference-repos");
      const missing = yield* Effect.forEach(
        documents,
        Effect.fnUntraced(function* (document) {
          const text = yield* fs.readFileString(document);
          const targets = [
            ...capture(text, links).map((link) => path.join(path.dirname(document), link)),
            // reference-repos/ is missing until the first `mise run sync-repos`.
            ...capture(text, paths).filter(
              (found) => hasVendored || !found.startsWith("reference-repos/"),
            ),
          ];
          return yield* Effect.filter(
            targets,
            (target) => fs.exists(target).pipe(Effect.map((exists) => !exists)),
            { concurrency: 8 },
          );
        }),
        { concurrency: 1 },
      );
      assert.deepStrictEqual(Array.flatten(missing), []);
    }),
  );

  it.effect("name the package of every source path", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const found = yield* Effect.forEach(
        documents,
        Effect.fnUntraced(function* (document) {
          const text = yield* fs.readFileString(document);
          return capture(text, unplaced).map((source) => `${document}: ${source}`);
        }),
        { concurrency: 1 },
      );
      const stale = Array.flatten(found);
      assert.deepStrictEqual(
        stale,
        [],
        `Start with the package, as in packages/web/src/: ${stale.join(", ")}`,
      );
    }),
  );

  // Links into reference-repos/ dangle until the first `mise run sync-repos`.
  it.effect("reach the vendored skill from both agent folders", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const hasVendored = yield* fs.exists("reference-repos/alchemy");
      for (const folder of [".agents", ".claude"]) {
        const found = yield* fs.exists(`${folder}/skills/alchemy-domain/SKILL.md`);
        assert.strictEqual(found, hasVendored, folder);
      }
    }),
  );
});
