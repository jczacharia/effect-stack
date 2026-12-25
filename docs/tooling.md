# Tooling

`mise tasks` lists the commands. The config files say what they do; this page has the reasons, the workarounds, and what to watch when you upgrade.

## How the rules are enforced

`mise run check` is the only place a code rule needs to live:

| Where                            | What it holds                                                                                                                                                                                      |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `oxlint.config.ts`               | Every lint rule: Oxlint's and the Effect rules (`effecttsgo/*`), chosen as Alchemy does. Also which packages may import the platform, and what the UI may import. `mise run lint` checks types too |
| `tasks/src/lint.ts`              | The two rules no tool has. The message says what to write instead                                                                                                                                  |
| `tsconfig.base.json`             | Type rules, and options for the Effect rules                                                                                                                                                       |
| `tasks/src/workers.test.ts`      | Every Worker shares its compatibility and log settings                                                                                                                                             |
| `tasks/src/dependencies.test.ts` | Exact versions, all in the catalog; one version of Effect and one of Alchemy; only tools at the root; `reference-repos/` in step with the catalog                                                  |
| `tasks/src/docs.test.ts`         | Links, and backticked paths under the top folders, exist                                                                                                                                           |

To add a rule, look in this order: Oxlint's own rules (`no-restricted-imports` and `no-restricted-properties` cover most bans), `effecttsgo`, then `tasks/src/lint.ts`. Break the rule on purpose and see lint fail. An unknown rule or a missing Effect patch stops lint by itself, but **three mistakes are silent**: without `typeAware`, no `effecttsgo` rule runs; a rule whose plugin isn't in `plugins` never runs; and some `effecttsgo` rules do nothing until `tsconfig.base.json` gives them options. Write a rule down in `AGENTS.md` only if no tool can check it and agents get it wrong without being told.

## Packages and dependencies

- **One catalog.** `workspaces.catalog` in the root `package.json` holds the exact version of everything a package lists. Packages write `catalog:`, and `workspace:*` for each other. To add a dependency, put its version in the catalog, list it in the package that uses it, and run `bun install`.
- **Isolated installs.** `linker` in `bunfig.toml` gives each package only the dependencies it lists and the root's, so the compiler refuses an import of any other.
- **The root lists only tools**, because every package can import what the root lists.
- **`overrides` hold exact versions only for packages nobody lists**, such as `workerd`. The rest say `catalog:`, so each version is written once.
- **No hand-written declaration files.** `skipLibCheck` skips them, so a `declare module` in one would let a package import something it doesn't list. `moduleDetection` is `force` because a `.ts` file without imports or exports could do the same.
- **`mise run dev`, not `bun run dev`.** `alchemy` is installed in `packages/infra`, and only mise puts it on the PATH.

## Why it is set up this way

- **tsrs, not `typescript`.** [tsrs](https://github.com/oxc-project/tsrs) has no Effect support yet ([#834](https://github.com/oxc-project/tsrs/issues/834)), so the `prepare` script replaces its binary, and Oxlint's, with the patched builds from `@effect/tsgo`. Oxlint reports the Effect diagnostics, so `diagnostics` is off in `tsconfig.base.json`: with it on, they would show twice. Oxlint's type-aware rules run on tsrs, so `oxlint-tsgolint` isn't needed.
- **Vitest, not `bun test`.** `@effect/vitest` needs it. `packages/web/vitest.config.ts` is separate from the Vite config to keep the app's plugins and the DevTools server out of test runs.
- **`reference-repos/` is a plain clone that git ignores**, as in Effect's own `scripts/worktree-setup.sh`. Oxlint, Oxfmt and ripgrep skip what git ignores. To search the source, name the folder: `rg <text> reference-repos/effect`.
- **`CLAUDE.md` loads `AGENTS.md`.** Claude Code stops finding `AGENTS.md` files by itself once a `CLAUDE.md` exists.
- **Dependencies nothing here imports.** `@types/bun` types the Bun and Node.js globals and modules, such as `Bun`, `process` and `node:fs`. Only `packages/infra`, `e2e` and `tasks` list it, so using `Bun` in domain, server or UI code is a type error. The rest are peers of a package listed beside them. Keep them, even though the checks pass without one.
  - `alchemy` in `packages/server`: `@alchemy.run/cloudflare` is built on it.
  - `@effect/platform-node` in `packages/web`: the DevTools server in `vite.config.ts` runs on it.
  - `@effect/platform-bun` and `@effect/platform-node` in `packages/infra`: Alchemy runs on one under Bun and on the other under Node.js.
  - `@alchemy.run/frontend-frameworks` in `packages/infra`: Alchemy loads it for its framework sites, such as `Website.Astro`. `Website.Vite` doesn't use it, so it may be removable: try `mise run dev` without it first.

## Editors

The editor needs two servers from this repo: tsrs (`node_modules/.bin/tsrs --lsp --stdio`) for types, and Oxlint (`node_modules/.bin/oxlint --lsp`) for lint and the Effect diagnostics. Run `mise install` before opening the editor, so the patched binaries exist.

- Zed: install the "TypeScript Language Server" (`tsgo`) and "Oxc" extensions. `.zed/settings.json` points its `typescript-ls` server at the workspace tsrs and turns off vtsls and typescript-language-server for TypeScript, TSX, and JavaScript. Trust the worktree when Zed asks; it starts no language server before that.
- Neovim 0.11+: `.nvim.lua` registers the `tsrs` and `oxlint` servers for this repo and keeps `tsc`, `tsgo`, `ts_ls`, `tsserver`, and `vtsls` off its buffers. Neovim runs it when your init sets `vim.o.exrc = true`; accept the `:trust` prompt the first time. LazyVim gets the same setup from `.lazy.lua`, which lazy.nvim loads without `exrc` and which disables those servers in nvim-lspconfig's `opts.servers`. Start Neovim inside the repo, since both files resolve the repo from the working directory or their own path.
- VS Code: install the recommended extensions and accept the workspace TypeScript version when asked. `.vscode/settings.json` points it at the workspace tsrs, formats with Oxfmt on save, and keeps `reference-repos/` out of search, file watching, and auto-import. On Windows, see the [tsrs editor setup](https://github.com/oxc-project/tsrs/blob/main/docs/LSP.md#editor-setup).

`reference-repos/` has its own Oxlint and Oxfmt configs. The editor settings here turn off nested configs, so those don't apply when you open a file in there. If you use the Oxc extension in another editor, do the same.

### Claude Code

The plugin in `.claude/skills/effect-lsp/` does two things:

- **After each edit**, a hook runs Oxlint with type checking on that file. Claude sees type errors, Effect diagnostics and lint findings in the same turn. It takes about half a second.
- **For navigation**, it starts tsrs, which answers go to definition, hover and find references.

Diagnostics come from a hook, not a language server, because Claude Code uses one server per file type, waits for that server to send diagnostics, and tsrs only answers when asked. The official `typescript-lsp` plugin is off in this project, so it doesn't compete with tsrs.

Claude sees only the errors in the file it edited, and only after its own edit tools, not after shell commands. `mise run check` covers the rest.

The Effect UI DevTools MCP server (`effect-ui` in `.mcp.json`) runs with `mise run dev` and shows Models, messages, and causes. It has no token, so keep credentials and private data out of browser state, and leave `dispatch` off.

## Upgrading

- `mise run update` moves every dependency in the catalog to its latest version, clones the matching source into `reference-repos/`, then runs the checks. It doesn't commit, so read the diff first. It leaves `overrides` alone.
- To choose a version yourself, change it in `workspaces.catalog` in `package.json`, or in `overrides` for a package that has its version there. Run `bun install`, then `mise run sync-repos`.
- Move `tsrs`, `oxlint` and `@effect/tsgo` together: each `@effect/tsgo` release supports specific versions of both. `bun install` must print `Patched`, or `skipped because its hash matches the replacement`, for both tsrs and oxlint. `--skip-missing` lets an unsupported version install anyway; lint then fails with "Unknown plugin". Then restart your editor's language server.
- The `workerd` override is newer than the build Alchemy pins. Check whether it is still needed. `mise run check` starts no Worker, so try it under `mise run dev`.
- After a Playwright upgrade, run `mise run test:e2e:install`.
- Patches: `mise run patch <package>`, then `mise run patch:commit <package>`, and explain it in [patches/README.md](../patches/README.md). A clean install doesn't prove a DevTools patch works; try it in a browser under `mise run dev`.

## AI and durable workflows

No AI or durable-workflow packages are installed. When the product needs them, add `@earendil-works/pi-ai`, `@earendil-works/pi-durable`, or `agents` to the catalog and to `packages/server`. `agents` also needs its MCP peers there (`@modelcontextprotocol/client`, `@modelcontextprotocol/server`, and `@modelcontextprotocol/sdk`). Lint already refuses `agents` in domain, web and e2e.

Define the AI or conversation capability in its owning domain and implement it with Workers AI or pi in `packages/server/src/`. Wrap Promise calls in `Effect.tryPromise`, decode model output with Schema, and make prompting, persistence, and retry policies explicit.

Never import a harness that loads `cloudflare:*` at the top level from a path Alchemy's Bun plan step reaches. Local dev can still call paid remote AI. Reuse idempotency or request IDs across replays where the API supports it, and verify real model calls separately from scripted tests.
