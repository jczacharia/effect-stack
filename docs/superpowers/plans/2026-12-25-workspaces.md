# Move to workspaces Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans or superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split the app into Bun workspace packages so the compiler enforces its boundaries, with no change in what the app does.

**Architecture:** Four shipped packages (`domain`, `server`, `web`, `infra`) plus `e2e` and `tasks`. Isolated installs hide undeclared packages. Versions live in one root catalog. The first task changes how packages are installed, before any code moves.

**Tech Stack:** Bun 1.5.0 workspaces, catalogs and isolated linker; tsrs 7.1.0 with `@effect/tsgo` 0.80.0; Vitest 5.1.2 projects; Alchemy 2.0.0-beta.88.

**Spec:** `docs/superpowers/specs/2026-12-23-effect-cloudflare-template-design.md`, section "Workspaces"

## Already tried, 2026-12-25, in throwaway copies

| Question                                          | Result                                                                                           |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Isolated installs with today's code               | Types, lint, 107 tests and the build pass. The Effect diagnostics still report                   |
| `bun patch` and `bun patch --commit`              | Work                                                                                             |
| `alchemy dev`                                     | Both Workers start, and `/api/health` answers through each                                       |
| Website in one folder, its Worker file in another | Works with `rootDir` and `main` as absolute paths. State stays in the root `.alchemy/`           |
| The package files below                           | One copy each of `effect`, `vitest`, `vite`, `alchemy`, `workerd`                                |
| One Vitest run over all packages                  | Works, and tests still run with the repo root as their working folder                            |
| Effect rule overrides in a base tsconfig          | Their paths count from the base file, so one file can hold all of them                           |
| `bun update --latest`                             | Updates the catalog. An override set to `catalog:` follows it; one with its own version does not |
| Forbidden imports in `web`                        | `alchemy` and `@app/server/x`: TS2307. `../../server/src/x`: TS6059. `D1Database`: TS2552        |
| Forbidden globals in `domain`                     | `document`: TS2584. `D1Database`: TS2552                                                         |

Not tried: a deploy, and CI.

## Global Constraints

- No behavior change. Resource ids (`Api`, `App`), the stack name `project-starter`, routes, headers and UI text stay as they are.
- Edit moved files only where a path or import must change.
- Never touch the git index and never commit. Each task ends with its checks passing, then stops for the user to review and commit.
- Never deploy.
- Every package keeps its source and tests in `src/`. Beside it are only configuration and files a tool expects there: `index.html`, `public/`, `alchemy.run.ts`, and the lint fixtures in `tasks/fixtures/`.
- Package names are `@app/<folder>`. Every external version is exact and in the root catalog.
- Root `devDependencies`: `@effect/tsgo`, `@enfect/oxlint`, `oxfmt`, `oxlint`, `tsrs`, `vitest`. Nothing else, and no `dependencies`.
- Remove an old rule only after the compiler has been seen to catch the same mistake.
- If something in the table above turns out not to hold, stop and ask. Don't fall back to hoisted installs.
- Never build and run e2e at the same time.

## Review Focus

| Condition                                                | Expected                                            | Task |
| -------------------------------------------------------- | --------------------------------------------------- | ---- |
| A package imports something it didn't declare            | `mise run typecheck` fails                          | 4    |
| Someone adds `alchemy` to `domain`, or a library to root | `dependencies.test.ts` fails and says where it goes | 2, 3 |
| `BASE_PATH=/app/` in the root `.env`                     | `dev` and `build` still serve the UI under `/app/`  | 3    |
| `mise run test <file>` from the root                     | Runs that file only                                 | 2    |
| `mise run update` once versions are in the catalog       | Moves the catalog and the override-only versions    | 1    |

## Package contents

| Package | `@app` deps | Other dependencies                                                                                                                                    | `lib`, `types`                               |
| ------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| domain  | none        | `effect`                                                                                                                                              | `ESNext`, `WebWorker`; none                  |
| server  | domain      | `effect`, `alchemy`, `@alchemy.run/cloudflare`; dev `@cloudflare/workers-types`                                                                       | `ESNext`; `@cloudflare/workers-types`        |
| web     | domain      | `effect`, `cn`, `tailwindcss`, `tw-animate-css`, both `@fontsource` packages; dev `vite`, `@tailwindcss/vite`, `@effect/ui-devtools`                  | `ESNext`, `DOM`; `vite/client`               |
| infra   | server, web | `effect`, `alchemy`, `@alchemy.run/cloudflare`, `@alchemy.run/frontend-frameworks`, `@effect/platform-bun`; dev `@effect/platform-node`, `@types/bun` | `ESNext`; `@cloudflare/workers-types`, `bun` |
| e2e     | domain, web | dev `effect`, `@playwright/test`, `@axe-core/playwright`, `@types/bun`                                                                                | `ESNext`, `DOM`; `bun`                       |
| tasks   | none        | `effect`, `@effect/platform-bun`, `effect-oxlint`; dev `@effect/platform-node`, `@types/bun`                                                          | `ESNext`; `bun`                              |

Every package but `e2e` also has `vitest` and `@effect/vitest` as dev dependencies. `infra` also needs `@cloudflare/workers-types` for its `types`. `domain` and `server` have `"exports": { "./*": "./src/*.ts" }`.

---

### Task 1: Isolated installs and one catalog

No code moves. The app stays at the root and its dependencies become `catalog:`.

**Files:**

- Modify: `bunfig.toml`, `package.json`, `bun.lock`, `tasks/pins.ts`, `tasks/update.ts`
- Test: `tasks/pins.test.ts`, `tasks/vendor.test.ts`, `tasks/update.test.ts`, `tasks/dependencies.test.ts`

**Interfaces:**

- Produces: `readPin(manifest, name)` keeps its signature and `PinError`, but reads `workspaces.catalog`.

- [ ] **Step 1: Change the tests, and see them fail**
  - `pins.test.ts`: the manifests become `{ "workspaces": { "catalog": { … } } }`. Same cases, except "works without either dependency key" becomes "works without a catalog", and "reads devDependencies" goes.
  - `vendor.test.ts`: its `manifest(version)` helper writes a catalog too.
  - `update.test.ts`: add "leaves an override that follows the catalog": with `{ "other": "catalog:", "@scope/held-back": "1.0.0" }`, only `@scope/held-back` becomes `2.0.0`, and `other` stays `catalog:`.
  - `dependencies.test.ts`: every catalog entry is an exact version; every dependency is `catalog:` or `workspace:*`; the Effect and Alchemy families are checked over the catalog and the overrides' own versions.
- [ ] **Step 2: Move every version into the root `workspaces.catalog`**, with `"packages": []` for now. Overrides also in the catalog (`effect`, `@effect/platform-bun`, `@effect/platform-node`) become `catalog:`. `@effect/platform-node-shared` and `workerd` keep their own versions, because `bun update` skips a catalog entry no package uses.
- [ ] **Step 3: Add `[install] linker = "isolated"`** to `bunfig.toml`, move `node_modules` to the trash, and run `bun install`. Expected: `Patched tsrs`, or `tsrs skipped because its hash matches the replacement`.
- [ ] **Step 4: Update `readPin` and `updateOverrides`.** The updater skips overrides whose value is `catalog:`.
- [ ] **Step 5: Verify.** `mise run check`, then `mise run build`. `bun install --frozen-lockfile` reports no changes.
- [ ] **Step 6: Stop for review and commit.**

### Task 2: `tasks` becomes a package

**Files:**

- Create: `tsconfig.base.json`, `tasks/{package.json,tsconfig.json,vitest.config.ts}`
- Move: `tasks/*.ts` to `tasks/src/`, and every path to them in `mise.toml`, `bunfig.toml`, `oxlint.config.ts`, the Claude Code plugin and the docs
- Modify: `package.json`, `tsconfig.json`, `vitest.config.ts`, `tasks/fixtures/tsconfig.json`, `tasks/src/gates.test.ts`, `tasks/src/dependencies.test.ts`

**Interfaces:**

- Produces: `tsconfig.base.json`, with every shared compiler option and the whole Effect plugin block, but no `lib`, `types`, `paths` or `include`. Root scripts `typecheck` = `tsrs --noEmit && bun run --filter '*' typecheck` and `test` = `vitest run`. Each package has a `typecheck` script, `tsrs --noEmit`.

- [ ] **Step 1: Write the failing test** in `dependencies.test.ts`: read every workspace's `package.json` and compare with two tables in the test, one of allowed `@app` dependencies and one of root packages, both from this plan. The message for an extra root package: `Add <name> to the package that uses it. Everything at the root can be imported from every package.` Leave app packages out of the root table until Task 3 by listing them as a temporary exception there.
- [ ] **Step 2: Create the base tsconfig and the `tasks` package.** Use `rootDir: "."`, and exclude `fixtures`. The fixture config extends the base and sets the `lib` and `types` it has today. `gates.test.ts` reads the enabled rules from `tsconfig.base.json`.
- [ ] **Step 3: Make the root `vitest.config.ts` list projects**: the root app for now, and `tasks`.
- [ ] **Step 4: Verify.** `mise run check`. `mise run test tasks/src/pins.test.ts` runs one file. Break a type in `tasks/src/pins.ts`, see `mise run typecheck` exit non-zero, and undo it. `bun tasks/src/main.ts --help` works.
- [ ] **Step 5: Stop for review and commit.**

### Task 3: Move the app

One task, because half-moved code would need temporary imports between the root and the packages.

**Files:** move with plain `mv`.

| From                                                             | To                                                              |
| ---------------------------------------------------------------- | --------------------------------------------------------------- |
| `src/{model,rpc,service,api}.ts`, `src/api.test.ts`              | `packages/domain/src/`                                          |
| `src/rpc.test.ts`                                                | `packages/web/src/rpc.test.ts`, because it uses the UI's client |
| `src/ui/**`                                                      | `packages/web/src/`                                             |
| `index.html`, `public/`, `vite.config.ts`                        | `packages/web/`                                                 |
| `src/platform/cloudflare/{api,edge,worker}.ts`, `worker.test.ts` | `packages/server/src/`                                          |
| `src/platform/cloudflare/stack.ts`, `stack.test.ts`              | `packages/infra/src/`                                           |
| `src/platform/boundary.test.ts`                                  | `tasks/src/boundary.test.ts`                                    |
| `playwright.config.ts`                                           | `e2e/`                                                          |
| root `alchemy.run.ts`, which only re-exports the stack           | `packages/infra/alchemy.run.ts`                                 |
| `e2e/*.ts`                                                       | `e2e/src/`                                                      |

- Create: `package.json` and `tsconfig.json` in all five, `vitest.config.ts` in all but `e2e`.
- Modify: root `package.json`, `tsconfig.json`, `tsconfig.base.json` (paths of the per-file overrides), `vitest.config.ts`, `oxlint.config.ts` (paths), `mise.toml`, `tasks/src/lint.ts` (path in one message), `.github/workflows/ci.yml` (artifact paths), `e2e/src/page.ts`.

**Interfaces:**

- `packages/server/src/edge.ts` exports `interface EdgeEnv { readonly API: Pick<Fetcher, "fetch">; readonly BASE_PATH: string }` and uses it in place of `AppEnv`, because `server` can't import `infra`. `packages/infra/src/stack.ts` keeps `AppEnv` and has a type-only check that it is assignable to `EdgeEnv`.
- `@/` keeps meaning the UI's source folder, now `packages/web/src/`.

- [ ] **Step 1: Record today's behavior** for comparison: the list of built files with sizes from `mise run build`, and status, headers and body of `/`, `/api/health`, an unknown API route and one `Greet` call from the Website under `mise run dev`.
- [ ] **Step 2: Remove the temporary exception** from the dependency test and add the five packages. See it fail.
- [ ] **Step 3: Move the files and create the package files.** Across packages, import `@app/domain/model`, without `.ts`.
- [ ] **Step 4: Fix the paths that aren't imports**

  | Where                        | Change                                                                                                                                                                                                         |
  | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | Website in the stack         | `rootDir` is `packages/web`, absolute and built from `import.meta`. `main` is `../server/src/edge.ts`, relative to it: Alchemy compares `main` between deploys, so an absolute path would redeploy per machine |
  | Website `memo`               | Paths count from `packages/web`. Keep `lockfile: true`, and add the edge and `worker.ts`. `domain` is hashed by the `workspaces: "auto"` default. Keep the root `patches/**`                                   |
  | `mise.toml`                  | `_.path` also lists `packages/infra/node_modules/.bin`, so `alchemy` is still a command                                                                                                                        |
  | Root scripts                 | `dev` and `deploy` add `--config packages/infra/alchemy.run.ts`. `build` and `test:e2e*` use `bun run --cwd <package>`                                                                                         |
  | `styles.css`, `index.html`   | `@source` and the entry script path                                                                                                                                                                            |
  | `vite.config.ts`, Vitest     | The `@/` alias, `optimizeDeps.entries`, and the ignored `reference-repos/` path                                                                                                                                |
  | `playwright.config.ts`       | Each preview server runs in `packages/web`. Results stay in `e2e/`                                                                                                                                             |
  | `e2e/src/page.ts`            | `../../packages/web/public/_headers`                                                                                                                                                                           |
  | `tasks/src/boundary.test.ts` | Folders only. Its rules change in Task 4                                                                                                                                                                       |

- [ ] **Step 5: Verify, one after the other.** `mise run check` with the same number of tests or more; `mise run build`; `mise run test:e2e`. No file is left in `src/`.
- [ ] **Step 6: Compare with Step 1** under `mise run dev`, once plain and once with `BASE_PATH=/app/` in the root `.env` (put the user's own `.env` back if there is one). State is written to the root `.alchemy/`. Editing a file in `packages/domain` reloads both the API and the page.
- [ ] **Step 7: Stop for review and commit.**

### Task 4: Let the compiler replace the old rules

**Files:**

- Modify: `oxlint.config.ts`, `tasks/src/boundary.test.ts`

- [ ] **Step 1: Try each forbidden import** in a scratch file, run `mise run typecheck`, and record the error. All must fail:

  | In       | Import or global                                                                                                  |
  | -------- | ----------------------------------------------------------------------------------------------------------------- |
  | `domain` | `alchemy`, `@alchemy.run/cloudflare`, `cloudflare:workers`, `agents`, `@app/server/api`, `D1Database`, `document` |
  | `web`    | the same except `document`, plus `../../server/src/api.ts`                                                        |
  | `e2e`    | `alchemy`, `@app/server/api`, `../packages/server/src/api.ts`                                                     |

- [ ] **Step 2: Delete what is now covered.** In `oxlint.config.ts`: `backendOnlyPackages`, `platformPaths` and the three overrides that use them. In `boundary.test.ts`: the tests for domains, the UI and browser tests. If one import in Step 1 is not caught, keep its rule and say so.
- [ ] **Step 3: Keep what the compiler can't see**, and check each still fails when broken:
  - The UI ships only `@app/domain/model` and `@app/domain/rpc`; its tests may import more.
  - Only `packages/web/src/entry.ts` mounts the UI.
  - Every Worker takes its settings from `worker.ts`. This now covers `packages/server` and `packages/infra`.
  - UI tests are named after their kind.
  - No imports from `reference-repos/` (lint).
- [ ] **Step 4: Verify** with `mise run check`. `gates.test.ts` still passes.
- [ ] **Step 5: Stop for review and commit.**

### Task 5: Docs and editors

**Files:**

- Modify: `README.md`, `AGENTS.md`, `docs/{architecture,cloudflare,guardrails,tooling}.md`, `patches/README.md`, `tasks/src/docs.test.ts`

- [ ] **Step 1: Make `docs.test.ts` check paths starting with `packages/`.** Remove `src` from its list, and fail on any `src/…` path that isn't inside a package. See it list the stale ones.
- [ ] **Step 2: Update the docs** until it passes. `architecture.md` replaces "platform folder" with the packages, and says when to add one. `tooling.md` covers the catalog, isolated installs, and why the root holds only tools. `AGENTS.md` gets one line: list a new dependency in the package that uses it, and its version in the root catalog.
- [ ] **Step 3: Check the editor setup.** An error in a `packages/web` file and one in a `tasks` file both reach Claude Code after an edit. Ask the user to check VS Code.
- [ ] **Step 4: Rehearse in a fresh clone**: `bun install --frozen-lockfile`, all checks, the build, then e2e. This is what CI runs.
- [ ] **Step 5: Stop for review and commit.** CI itself is proven only once the user pushes.

## Not in this part

- Domain, kind-suffixed file names, new features, or rewriting starter code. Part 3 starts the model.
