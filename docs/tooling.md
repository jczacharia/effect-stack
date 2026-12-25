# Tooling

`mise tasks` lists the commands. The config files say what they do; this page has the reasons, the workarounds, and what to watch when you upgrade.

## How the rules are enforced

`mise run check` is the only place a code rule needs to live:

| Where                            | What it holds                                                                                                                |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `tsconfig.base.json`             | Type rules and the Effect language service. All its findings fail the check                                                  |
| `oxlint.config.ts`               | Lint rules from Oxlint and `@enfect/oxlint`, platform paths, and starter exemptions                                          |
| `tasks/src/lint.ts`              | Our own lint rules, written in Effect. The message says what to write instead                                                |
| `tasks/src/boundary.test.ts`     | What the UI ships and mounts, shared Worker settings, and UI test names                                                      |
| `tasks/src/dependencies.test.ts` | What each package may list, where versions and source files go, documented patches, `reference-repos/` in step with the pins |
| `tasks/src/docs.test.ts`         | Links, and backticked paths under the top folders, exist. Source paths name their package                                    |
| `tasks/src/gates.test.ts`        | Every rule we turn on still fires, checked against `tasks/fixtures/violations.ts`                                            |

To add a rule, add a line that breaks it to the fixture, see `tasks/src/gates.test.ts` fail, then turn the rule on. Write it down in `AGENTS.md` only if no tool can check it and agents get it wrong without being told.

## Packages and dependencies

- **One catalog.** `workspaces.catalog` in the root `package.json` holds the exact version of everything a package lists. Packages write `catalog:`, and `workspace:*` for each other. To add a dependency, put its version in the catalog, list it in the package that uses it, and run `bun install`.
- **Isolated installs.** `linker` in `bunfig.toml` gives each package only the dependencies it lists and the root's, so the compiler refuses an import of any other.
- **The root lists only tools**, because every package can import what the root lists.
- **`overrides` hold exact versions only for packages nobody lists**, such as `workerd`. The rest say `catalog:`, so each version is written once.
- **No hand-written declaration files.** `skipLibCheck` skips them, so a `declare module` in one would let a package import something it doesn't list. `moduleDetection` is `force` because a `.ts` file without imports or exports could do the same.
- **`mise run dev`, not `bun run dev`.** `alchemy` is installed in `packages/infra`, and only mise puts it on the PATH.

## Why it is set up this way

- **tsrs, not `typescript`.** [tsrs](https://github.com/oxc-project/tsrs) has no Effect support yet ([#834](https://github.com/oxc-project/tsrs/issues/834)), so the `prepare` script replaces its binary with the patched build from `@effect/tsgo`. The `@effect/tsgo` Oxlint presets stay off, because they would report the same findings twice.
- **Vitest, not `bun test`.** `@effect/vitest` needs it. `packages/web/vitest.config.ts` is separate from the Vite config to keep the app's plugins and the DevTools server out of test runs.
- **Unstable Effect modules are allowed per file** in `tsconfig.base.json`. Add a narrow override when you use another. An override replaces the list above it, so repeat what still applies.
- **`reference-repos/` is committed**, so each tool has its own setting to skip it. ripgrep doesn't: add `-g '!reference-repos'`. `reference-repos/` also has Oxlint and Oxfmt configs that would replace ours, which is why the scripts pass `--disable-nested-config`.
- **`CLAUDE.md` loads `AGENTS.md`.** Claude Code stops finding `AGENTS.md` files by itself once a `CLAUDE.md` exists.
- **Dependencies nothing here imports.** `@types/bun` types the Bun and Node.js globals and modules, such as `Bun`, `process` and `node:fs`. Only `packages/infra`, `e2e` and `tasks` list it, so using `Bun` in domain, server or UI code is a type error. The rest are peers of a package listed beside them. Keep them, even though the checks pass without one.
  - `alchemy` in `packages/server`: `@alchemy.run/cloudflare` is built on it.
  - `@effect/platform-node` in `packages/web`: the DevTools server in `vite.config.ts` runs on it.
  - `@effect/platform-bun` and `@effect/platform-node` in `packages/infra`: Alchemy runs on one under Bun and on the other under Node.js.
  - `@alchemy.run/frontend-frameworks` in `packages/infra`: Alchemy loads it for its framework sites, such as `Website.Astro`. `Website.Vite` doesn't use it, so it may be removable: try `mise run dev` without it first.

## Editors

The editor's TypeScript server must be the workspace tsrs (`node_modules/.bin/tsrs --lsp --stdio`) so it reports the Effect diagnostics `mise run typecheck` does. Other TypeScript servers, such as vtsls, typescript-language-server, or a global TypeScript 7 `tsc`, check without them. Run `mise install` before opening the editor, so the patched binary exists.

- Zed: install the "TypeScript Language Server" extension (`tsgo`). `.zed/settings.json` points its `typescript-ls` server at the workspace tsrs and turns off vtsls and typescript-language-server for TypeScript, TSX, and JavaScript. Trust the worktree when Zed asks; it starts no language server before that.
- Neovim 0.11+: `.nvim.lua` registers a `tsrs` server for this repo and keeps `tsc`, `tsgo`, `ts_ls`, `tsserver`, and `vtsls` off its buffers. Neovim runs it when your init sets `vim.o.exrc = true`; accept the `:trust` prompt the first time. LazyVim gets the same setup from `.lazy.lua`, which lazy.nvim loads without `exrc` and which disables those servers in nvim-lspconfig's `opts.servers`. Start Neovim inside the repo, since both files resolve the repo from the working directory or their own path.
- VS Code: install the recommended extensions and accept the workspace TypeScript version when asked. `.vscode/settings.json` points it at the workspace tsrs, formats with Oxfmt on save, and keeps `reference-repos/` out of search, file watching, and auto-import. On Windows, see the [tsrs editor setup](https://github.com/oxc-project/tsrs/blob/main/docs/LSP.md#editor-setup).

`reference-repos/` has its own Oxlint and Oxfmt configs. The package scripts ignore them with `--disable-nested-config`, and `.vscode/settings.json` does the same for VS Code. If you use the Oxc extension in another editor, turn off nested configs there too.

### Claude Code

The plugin in `.claude/skills/effect-lsp/` gives Claude the same TypeScript and Effect diagnostics as the editors. The official `typescript-lsp` plugin is off in this project, because its server checks without the Effect diagnostics. Two workarounds make the diagnostics arrive:

| Workaround                                            | Why                                                                                                                                                     | Remove it when                                                                                                                                                                                                                                                                                    |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The relay, `tasks/src/relay.ts`                       | tsrs reports a file's errors only when asked. Claude Code never asks; it waits to be sent them. The relay asks after each edit and passes the answer on | Either [Claude Code asks](https://github.com/anthropics/claude-code/issues/101041) or [TypeScript sends](https://github.com/microsoft/TypeScript/pull/63921) and tsrs has picked it up. Then start `tsrs --lsp --stdio` from the plugin and delete `relay.ts`, `frames.ts`, and the `lsp` command |
| `sleep 1` after each edit, in `.claude/settings.json` | Claude Code doesn't wait for diagnostics, so without the pause they arrive a message late, or never if you exit first                                   | Claude Code waits for them. Test it: remove the pause, have Claude make one edit that breaks a type, and see whether it mentions the error in the same answer                                                                                                                                     |

In this repo the diagnostics take up to half a second. If they start arriving a message late as the project grows, make the pause longer.

Claude sees only the errors in the file it edited, and only after its own edit tools, not after shell commands. `mise run check` covers the rest.

The Effect UI DevTools MCP server (`effect-ui` in `.mcp.json`) runs with `mise run dev` and shows Models, messages, and causes. It has no token, so keep credentials and private data out of browser state, and leave `dispatch` off.

## Upgrading

- `mise run update` moves every dependency and override to its latest version and commits, copies the matching source into `reference-repos/`, then runs the checks. The commits stay local, and are there even if the checks fail, so fix what broke before you push.
- To choose a version yourself, change it in `workspaces.catalog` in `package.json`, or in `overrides` for a package that has its version there. Run `bun install`, commit, then run `mise run sync-repos`.
- Move `tsrs` and `@effect/tsgo` together: each `@effect/tsgo` release supports specific tsrs versions. `bun install` must print `Patched tsrs` or `tsrs skipped because its hash matches the replacement`. Then restart your editor's language server.
- `@enfect/oxlint` depends on an older exact Effect version, so the `overrides` keep a single one. The `workerd` override is newer than the build Alchemy pins. Check whether both are still needed. `mise run check` starts no Worker, so try both under `mise run dev`.
- After a Playwright upgrade, run `mise run test:e2e:install`.
- Patches: `mise run patch <package>`, then `mise run patch:commit <package>`, and explain it in [patches/README.md](../patches/README.md). A clean install doesn't prove a DevTools patch works; try it in a browser under `mise run dev`.

## AI and durable workflows

No AI or durable-workflow packages are installed. When the product needs them, add `@earendil-works/pi-ai`, `@earendil-works/pi-durable`, or `agents` to the catalog and to `packages/server`. `agents` also needs its MCP peers there (`@modelcontextprotocol/client`, `@modelcontextprotocol/server`, and `@modelcontextprotocol/sdk`). `tasks/src/dependencies.test.ts` already keeps `agents` inside `packages/server/` and `packages/infra/`.

Define the AI or conversation capability in its owning domain and implement it with Workers AI or pi in `packages/server/src/`. Wrap Promise calls in `Effect.tryPromise`, decode model output with Schema, and make prompting, persistence, and retry policies explicit.

Never import a harness that loads `cloudflare:*` at the top level from a path Alchemy's Bun plan step reaches. Local dev can still call paid remote AI. Reuse idempotency or request IDs across replays where the API supports it, and verify real model calls separately from scripted tests.
