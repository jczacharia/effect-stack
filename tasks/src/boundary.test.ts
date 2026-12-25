import { expect, it } from "@effect/vitest";
import { glob, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// The `no-restricted-imports` overrides in oxlint.config.ts mirror these checks for fast editor
// feedback. This test stays authoritative: it resolves paths exactly, including the UI's `@/`
// alias, and scans backend code for Cloudflare globals.

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const web = `${root}/packages/web/src/`;
const platform = [`${root}/packages/server/src/`, `${root}/packages/infra/src/`];
const backendOnlyPackage = /^(alchemy|@alchemy\.run\/|cloudflare:|@cloudflare\/|agents(?:\/|$))/;

const sources = async function* (include: (path: string) => boolean) {
  for await (const path of glob("{packages/*,e2e}/src/**/*.ts", { cwd: root })) {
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

const importViolations = (path: string, source: string) =>
  importSpecifiers(source)
    .filter(
      (specifier) =>
        backendOnlyPackage.test(specifier) ||
        platform.some((folder) => resolveSpecifier(path, specifier)?.startsWith(folder)),
    )
    .map((specifier) => `${path}: ${specifier}`);

it("backend domains don't depend on platform adapters, SDKs, or Cloudflare globals", async () => {
  const violations: Array<string> = [];
  for await (const { path, source } of sources((path) => path.startsWith("packages/domain/"))) {
    violations.push(...importViolations(path, source));
    const globals =
      source.match(
        /\b(?:DurableObjectStorage|DurableObjectState|D1Database|Ai|ExecutionContext|SqlStorage)\b/g,
      ) ?? [];
    violations.push(...globals.map((name) => `${path}: ${name}`));
  }
  expect(violations).toEqual([]);
});

it("the UI doesn't depend on platform adapters or backend-only SDKs", async () => {
  const violations: Array<string> = [];
  for await (const { path, source } of sources((path) => path.startsWith("packages/web/"))) {
    violations.push(...importViolations(path, source));
  }
  expect(violations).toEqual([]);
});

// Browser tests answer the UI with the portable routes in packages/domain/src/api.ts, never the Workers.
it("browser tests don't depend on platform adapters or backend-only SDKs", async () => {
  const violations: Array<string> = [];
  for await (const { path, source } of sources((path) => path.startsWith("e2e/"))) {
    violations.push(...importViolations(path, source));
  }
  expect(violations).toEqual([]);
});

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

it("every Worker takes its compatibility and logs from worker.ts", async () => {
  const own: Array<string> = [];
  for await (const { path, source } of sources(
    (path) => /^packages\/(server|infra)\//.test(path) && !path.endsWith("/worker.ts"),
  )) {
    const declaresWorker = /\bCloudflare\.(Worker<|Website\.\w+\()/.test(source);
    const usesShared = /^\s+compatibility,$/m.test(source) && /\blogs\b(,| \})/.test(source);
    if (declaresWorker && !(usesShared && /from "(\.|@app\/server)\/worker(\.ts)?"/.test(source)))
      own.push(path);
  }
  expect(own).toEqual([]);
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
