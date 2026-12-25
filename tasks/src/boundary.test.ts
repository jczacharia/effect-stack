import { expect, it } from "@effect/vitest";
import { glob, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Rules about our own files that the compiler doesn't check.

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const web = `${root}/packages/web/src/`;

const sources = async function* (include: (path: string) => boolean) {
  for await (const path of glob("packages/*/src/**/*.ts", { cwd: root })) {
    if (include(path)) yield { path, source: await readFile(resolve(root, path), "utf8") };
  }
};

// Include type-only imports, re-exports, and dynamic imports, which a runtime import scan misses.
const importSpecifiers = (source: string) =>
  Array.from(source.matchAll(/\b(?:from\s*|import\s*(?:\(\s*)?)["']([^"']+)["']/g))
    .map((match) => match[1])
    .filter((specifier) => specifier !== undefined);

// Resolves relative, `@/` and `@app/` specifiers to absolute paths; other packages resolve to
// undefined.
const resolveSpecifier = (path: string, specifier: string) =>
  specifier.startsWith("@/")
    ? resolve(web, specifier.slice(2))
    : specifier.startsWith("@app/")
      ? resolve(root, specifier.replace(/^@app\/([^/]+)\/(.+)$/, "packages/$1/src/$2.ts"))
      : specifier.startsWith(".")
        ? resolve(root, dirname(path), specifier)
        : undefined;

// Tests may wire the real server to the real client; shipped UI code may not.
const sharedWithUi = [
  resolve(root, "packages/domain/src/rpc.ts"),
  resolve(root, "packages/domain/src/model.ts"),
];

it("the UI bundle reaches backend code only through the shared contract and models", async () => {
  const violations: Array<string> = [];
  for await (const { path, source } of sources(
    (path) => path.startsWith("packages/web/") && !path.endsWith(".test.ts"),
  )) {
    for (const specifier of importSpecifiers(source)) {
      const target = resolveSpecifier(path, specifier);
      if (target === undefined) continue;
      if (!target.startsWith(web) && !sharedWithUi.includes(target)) {
        violations.push(`${path}: ${specifier}`);
      }
    }
  }
  expect(violations).toEqual([]);
});

// Tests import components without starting the app, so only entry.ts may mount it.
it("only packages/web/src/entry.ts mounts the UI", async () => {
  const mounting: Array<string> = [];
  for await (const { path, source } of sources((path) => path.startsWith("packages/web/"))) {
    if (source.includes("BrowserHost.mount(")) {
      mounting.push(path);
    }
  }
  expect(mounting).toEqual(["packages/web/src/entry.ts"]);
});

// Matches strings too, and puts them back, because "src/**" would look like the start of a comment.
const withoutComments = (source: string) =>
  source.replace(/("(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/.*/g, "$1");

it("every Worker takes its compatibility and logs from worker.ts", async () => {
  const own: Array<string> = [];
  const declaring: Array<string> = [];
  for await (const { path, source } of sources(
    (path) => /^packages\/(server|infra)\//.test(path) && !path.endsWith("/worker.ts"),
  )) {
    const declaresWorker = /\bCloudflare\.(Worker<|Website\.\w+\()/.test(source);
    if (declaresWorker) declaring.push(path);
    const code = withoutComments(source);
    // Importing a setting isn't using it.
    const body = code.replace(/^import\s[^;]*;/gm, "");
    const usesShared = /^\s+compatibility,$/m.test(body) && /\blogs(,| \})/.test(body);
    if (declaresWorker && !(usesShared && /from "(\.|@app\/server)\/worker(\.ts)?"/.test(code)))
      own.push(path);
  }
  expect(own).toEqual([]);
  expect(
    declaring.toSorted(),
    "List a new Worker's file here. If a listed one is missing, write it as Cloudflare.Worker or Cloudflare.Website, or its settings go unchecked.",
  ).toEqual(["packages/infra/src/stack.ts", "packages/server/src/api.ts"]);
});

// Effect UI's three kinds of test, by the module that runs them.
const uiTests = { Story: "story", HtmlScene: "scene", HtmlPlay: "play" };

it("UI tests are named after the kind of test they hold", async () => {
  const misnamed: Array<string> = [];
  for await (const { path, source } of sources((path) =>
    /^packages\/web\/.*\.test\.ts$/.test(path),
  )) {
    const kinds = Object.entries(uiTests).filter(([module]) => source.includes(`${module}.make(`));
    if (kinds.length > 0 && !kinds.some(([, kind]) => path.endsWith(`.${kind}.test.ts`))) {
      misnamed.push(
        `${path}: name it <Name>.${kinds.map(([, kind]) => kind).join(" or ")}.test.ts`,
      );
    }
  }
  expect(misnamed).toEqual([]);
});
