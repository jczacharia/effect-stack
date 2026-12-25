# Template part 1: dev and AI tooling Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A new repo, made from cafe-stack, where people and agents have working type checks, language servers, vendored Effect and Alchemy source, skills and instructions before any app code is written.

**Architecture:** Start from cafe-stack unchanged and prove its checks pass. Make every tool ignore `repos/`, then add a small `effect/cli` program in `tasks/` whose `sync-repos` command vendors source with `git subtree`. Editor, language-server, skill and instruction files come last because they point at the vendored source.

**Tech Stack:** Bun 1.5.0, Node 26.15.1 and mise; Effect 4.2.1 (`effect/cli`, `effect/process`); tsrs 7.1.0 with `@effect/tsgo` 0.79.0; Vitest 5.1.2; Oxlint 1.98.0; Oxfmt 0.83.0.

**Spec:** `docs/superpowers/specs/2026-12-23-effect-cloudflare-template-design.md`, sections "Starting point" and "Repo tooling"

## Global Constraints

- New repo: `/mnt/data/scratches/effect-stack`. The name is a placeholder; nothing depends on it. All paths below are relative to it.
- Source: `/mnt/data/src/github.com/just-be-dev/cafe-stack` at `2905294`. Keep every version it pins.
- Never touch the git index or commit. Each task ends with **Stop for review**: the user reads `git diff`, stages and commits. `sync-repos` does commit, so the user runs it.
- The user runs anything that changes the machine outside the repo, such as `mise trust` and `mise install`.
- Delete with `trash-put -f --`, not `rm`.
- App code in `src/` stays as it is, except two build settings in Task 2.
- cafe-stack's lint rules apply to `tasks/`: no `any`, no `as`, no `!`, no module mocking.
- Import Effect modules directly: `import * as Effect from "effect/Effect"`.
- Before Effect code, read `node_modules/effect/AGENTS.md` and `node_modules/effect/ai-docs/src/70_cli/` and `60_child-process/`.
- If a canonical fix is blocked, stop and ask. No workarounds.
- Do not publish the repo until cafe-stack's author has given it a license.

## Review Focus

| Condition                                                           | Expected                                                           | Test   |
| ------------------------------------------------------------------- | ------------------------------------------------------------------ | ------ |
| Uncommitted changes when syncing                                    | Stops before fetching and says to commit first                     | Task 4 |
| `repos/effect` exists but its subtree commit is not in this history | Explains the cause and the fix, not git's "was never added"        | Task 4 |
| Package missing from `package.json`, or pinned as `^4.2.1`          | Error names the package and what it found; never guesses a version | Task 3 |
| Command run from a subdirectory                                     | Writes to `repos/` at the repo root                                | Task 4 |
| One of several repos fails                                          | Stops there, exits non-zero, and does not start the next           | Task 5 |

## Files

| File                                                           | Responsibility                            | Task |
| -------------------------------------------------------------- | ----------------------------------------- | ---- |
| `tasks/repos.ts`                                               | The typed list of vendored repos          | 3    |
| `tasks/pins.ts`                                                | Read an exact version from `package.json` | 3    |
| `tasks/vendor.ts`                                              | `Vendor` service: runs git                | 4    |
| `tasks/cli.ts`, `tasks/main.ts`                                | Arguments and help; process entry point   | 5    |
| `oxfmt.config.ts`, `oxlint.config.ts`, `tsconfig.json`, others | Ignore `repos/`, include `tasks/`         | 2, 3 |
| `.vscode/settings.json`, `.claude/skills/effect-lsp/`          | tsrs as the only TypeScript server        | 7    |
| `.claude/settings.json`                                        | Claude project settings                   | 7, 8 |
| `AGENTS.md`, `CLAUDE.md`, `src/ui/CLAUDE.md`, `docs/*`, skills | Agent instructions                        | 8    |

---

### Task 1: Create the repo and prove the baseline

**Files:** Create everything from cafe-stack, plus `docs/superpowers/`.

- [ ] **Step 1: Copy cafe-stack at the reviewed commit**

```sh
mkdir /mnt/data/scratches/effect-stack
git -C /mnt/data/src/github.com/just-be-dev/cafe-stack archive 2905294 | tar -x -C /mnt/data/scratches/effect-stack
git -C /mnt/data/scratches/effect-stack init -b main
```

- [ ] **Step 2: User installs the tools**

The user runs `cd /mnt/data/scratches/effect-stack && mise trust && mise install`.
Expected: Bun and Node install, then `Patched tsrs`.

- [ ] **Step 3: Run cafe-stack's own checks, unchanged**

Run: `mise run check`, `mise run build`, `mise run test:e2e:install`, `mise run test:e2e`
Expected: all pass. If a browser cannot start on Arch, stop and report the missing libraries. Do not skip it.

- [ ] **Step 4: Copy the spec and this plan to the same `docs/superpowers/` paths, then format**

Run: `mise run format && mise run format:check`
Expected: pass, with only the two copied files changed.

- [ ] **Step 5: Stop for review.** Suggest two commits: cafe-stack unchanged, then the documents.

---

### Task 2: Make every tool ignore `repos/`

`repos/` will be tracked, so tools that skipped it through `.gitignore` need their own rule. Two are easy to miss: Tailwind scans all tracked files for class names, and Alchemy hashes all of them to decide whether to rebuild the site.

**Files:**

- Create: `oxfmt.config.ts`
- Modify: `.gitignore`, `oxlint.config.ts`, `src/ui/styles.css`, `src/platform/cloudflare/stack.ts`
- Delete: `.ignore`

- [ ] **Step 1: Make `repos/` visible to git and ripgrep**

Remove the `repos/` line from `.gitignore`. Trash `.ignore`, which holds nothing else.

- [ ] **Step 2: Add decoys that each tool would trip on**

Create `repos/decoy/bad.ts`:

```ts
const unused: number = "tw-decoy bg-[#abc123]";
```

Create `repos/decoy/bad.test.ts`:

```ts
import { expect, it } from "vitest";
it("must not run", () => expect(1).toBe(2));
```

- [ ] **Step 3: See which tools fail**

Run: `mise run lint`, `mise run format:check`, `mise run typecheck`, `mise run test`, then `mise run build && grep -rl abc123 dist`
Expected: lint and format fail on `repos/decoy`, and `grep` finds a CSS file. Typecheck and tests pass, because they already use include lists.

- [ ] **Step 4: Add the exclusions**

| File                               | Change                                                                                                                                  |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `oxfmt.config.ts`                  | `{ "ignorePatterns": ["repos/**"] }`                                                                                                    |
| `oxlint.config.ts`                 | Top-level `ignorePatterns: ["repos/**"]`                                                                                                |
| `src/ui/styles.css`                | `@source not "../../repos";` after the imports                                                                                          |
| `src/platform/cloudflare/stack.ts` | On `App`: `memo: { include: ["src/**", "public/**", "index.html", "package.json", "tsconfig.json", "vite.config.ts"], lockfile: true }` |

`lockfile: true` is needed because setting `include` turns lockfile hashing off. Vite and Vitest already ignore `repos/` when watching.

- [ ] **Step 5: Run Step 3 again**

Expected: all pass, and `grep` finds nothing. The `memo` setting is only type-checked here; a deploy in a later part proves it.

- [ ] **Step 6: Trash `repos/decoy`, then stop for review**

---

### Task 3: List the repos and read their versions

**Files:**

- Create: `tasks/repos.ts`, `tasks/pins.ts`
- Modify: `tsconfig.json`, `vitest.config.ts`
- Test: `tasks/pins.test.ts`

**Interfaces:**

- Produces:
  - `interface Repo { readonly name: string; readonly url: string; readonly package: string; readonly tagPrefix: string }`
  - `const repos: ReadonlyArray<Repo>`
  - `class PinError`, a `Schema.TaggedError` with `package: string` and `found: string` (`"nothing"` when missing)
  - `readPin: (manifest: string, name: string) => Effect.Effect<string, PinError | Schema.SchemaError>`

- [ ] **Step 1: Include `tasks/` in the checks**

- `tsconfig.json`: add `"tasks/**/*.ts"` to `include`. Add an override for `tasks/**/*.ts` allowing the unstable `effect/cli` and `effect/process`, then one for `tasks/**/*.test.ts` allowing those and `@effect/vitest`.
- `vitest.config.ts`: `include: ["src/**/*.test.ts", "tasks/**/*.test.ts"]`.

- [ ] **Step 2: Write the failing tests in `tasks/pins.test.ts`**

```ts
const manifest = JSON.stringify({
  dependencies: { effect: "4.2.1", alchemy: "2.0.0-beta.88" },
  devDependencies: { vitest: "5.1.2", ranged: "^4.2.1" },
});
```

| Test                                | Assertion                                                              |
| ----------------------------------- | ---------------------------------------------------------------------- |
| reads an exact version              | `readPin(manifest, "effect")` is `"4.2.1"`                             |
| reads a prerelease                  | `alchemy` is `"2.0.0-beta.88"`                                         |
| reads devDependencies               | `vitest` is `"5.1.2"`                                                  |
| rejects a range                     | `Effect.flip` gives `PinError`, `package: "ranged"`, `found: "^4.2.1"` |
| rejects a missing package           | `PinError`, `package: "nope"`, `found: "nothing"`                      |
| works without either dependency key | `readPin("{}", "effect")` fails with `PinError`                        |

- [ ] **Step 3: Run `mise run test tasks/pins.test.ts`**

Expected: FAIL, cannot find `./pins.ts`.

- [ ] **Step 4: Write `tasks/pins.ts` and `tasks/repos.ts`**

`readPin` decodes the JSON with Schema. Exact means `1.2.3` with an optional `-prerelease`. The error's `message` getter reads: `package.json must pin <package> to an exact version, found <found>`.

| name      | url                                          | package   | tagPrefix |
| --------- | -------------------------------------------- | --------- | --------- |
| `effect`  | `https://github.com/Effect-TS/effect.git`    | `effect`  | `effect@` |
| `alchemy` | `https://github.com/alchemy-run/alchemy.git` | `alchemy` | `v`       |

- [ ] **Step 5: Run `mise run check`**

Expected: PASS, six new tests.

- [ ] **Step 6: Stop for review.** Points to audit: Schema decoding instead of `JSON.parse`, and a typed error instead of a thrown one.

---

### Task 4: The `Vendor` service

jrepo's version is `/mnt/data/scratches/jrepo/apps/vendor/src/Vendor.ts`. Changes: the version comes from `readPin`, two checks run before git writes anything, and tests use real git in temporary repos instead of a fake process spawner.

**Files:**

- Create: `tasks/vendor.ts`
- Test: `tasks/vendor.test.ts`

**Interfaces:**

- Consumes: `Repo`, `readPin`, `PinError`
- Produces:
  - `class CommandFailed` with `command: string`, `exitCode: number`
  - `class DirtyTree` with no fields
  - `class UnknownSubtree` with `prefix: string`
  - `type VendorError = CommandFailed | DirtyTree | UnknownSubtree | PinError | PlatformError | Schema.SchemaError`
  - `class Vendor extends Context.Service`, id `tasks/Vendor`, with `sync: (repo: Repo) => Effect.Effect<void, VendorError>`
  - `Vendor.layer: (options?: { readonly cwd?: string }) => Layer<Vendor, never, FileSystem | Path | ChildProcessSpawner>`

- [ ] **Step 1: Write the test fixture**

A scoped effect, run with `NodeServices.layer`, that makes two temporary git repos:

- `upstream`: `file.txt` containing `one` tagged `v1.0.0`, then `two` tagged `v2.0.0`.
- `project`: a committed `package.json` pinning `{ "dependencies": { "up": "1.0.0" } }`, and an empty-looking `sub/` directory with a committed `.gitkeep`.

Set `user.name`, `user.email` and `commit.gpgsign false` in each repo's local config, because CI has no git identity. The `Repo` under test is `{ name: "up", url: <upstream path>, package: "up", tagPrefix: "v" }`.

- [ ] **Step 2: Write the failing tests in `tasks/vendor.test.ts`**

| Test                                   | Assertion                                                                                          |
| -------------------------------------- | -------------------------------------------------------------------------------------------------- |
| adds a missing repo at the pinned tag  | `repos/up/file.txt` is `one`; last commit subject is `Sync repos/up to v1.0.0`                     |
| pulls after the pin changes            | Commit the pin as `2.0.0`, sync, file is `two`                                                     |
| does nothing when already at the tag   | A second sync leaves `git rev-parse HEAD` unchanged                                                |
| refuses uncommitted changes            | Edit `package.json` without committing: `DirtyTree`, and `repos/` does not exist                   |
| refuses a copy from another history    | Commit a hand-made `repos/up/file.txt`: `UnknownSubtree` with `prefix: "repos/up"`, HEAD unchanged |
| uses the repo root from a subdirectory | Layer with `cwd: <project>/sub`: `repos/up` is at the root, and `sub/repos` does not exist         |
| reports a missing tag                  | Pin `9.9.9`: `CommandFailed`, and `repos/` does not exist                                          |

- [ ] **Step 3: Run `mise run test tasks/vendor.test.ts`**

Expected: FAIL, cannot find `./vendor.ts`.

- [ ] **Step 4: Implement `Vendor`**

`sync` does these in order:

1. Root: `git rev-parse --show-toplevel`, run in `cwd`. Later commands run at the root.
2. Tag: `tagPrefix` plus `readPin` of the root `package.json`.
3. `git status --porcelain --untracked-files=no` prints anything: fail with `DirtyTree`.
4. If `repos/<name>` exists, `git log -1 --format=%H --grep=^git-subtree-dir: repos/<name>$` prints nothing: fail with `UnknownSubtree`.
5. `git subtree <pull|add> --prefix=repos/<name> <url> <tag> --squash -m "Sync repos/<name> to <tag>"`, with output shown to the user. `pull` when the directory exists, otherwise `add`.

Error messages:

- `DirtyTree`: `Commit or stash your changes first. git subtree makes its own commits and needs a clean tree.`
- `UnknownSubtree`: `<prefix> was not added by git subtree in this repository's history. This happens in a repository made from a template. Remove <prefix>, commit, and run sync-repos again.`
- `CommandFailed`: the command and its exit code.

- [ ] **Step 5: Run `mise run check`**

Expected: PASS, seven new tests.

- [ ] **Step 6: Stop for review.** Points to audit: what belongs in a service, how `Layer.effect` captures dependencies once, and which failures are typed.

---

### Task 5: The command line

**Files:**

- Create: `tasks/cli.ts`, `tasks/main.ts`
- Modify: `mise.toml`
- Test: `tasks/cli.test.ts`

**Interfaces:**

- Consumes: `repos`, `Vendor`, `CommandFailed`
- Produces: `cli`, the root `Command` named `tasks`, with subcommand `sync-repos [repo...]`. `setup` and `send-webhook` will be added beside it in later parts.

- [ ] **Step 1: Write the failing tests in `tasks/cli.test.ts`**

Run `Command.runWith(cli, { version: "0.0.0" })(args)` with a `Vendor` layer that records repo names.

| Test                        | Assertion                                                                                                |
| --------------------------- | -------------------------------------------------------------------------------------------------------- |
| syncs every repo by default | `["sync-repos"]` records `["effect", "alchemy"]`                                                         |
| syncs only the named repo   | `["sync-repos", "alchemy"]` records `["alchemy"]`                                                        |
| syncs a repeated name once  | `["sync-repos", "effect", "effect"]` records `["effect"]`                                                |
| rejects an unknown name     | `["sync-repos", "nope"]` fails and records `[]`                                                          |
| stops at the first failure  | `Vendor` fails with `CommandFailed` on `effect`: the command fails with it and records only `["effect"]` |

- [ ] **Step 2: Run `mise run test tasks/cli.test.ts`**

Expected: FAIL, cannot find `./cli.ts`.

- [ ] **Step 3: Implement `tasks/cli.ts` and `tasks/main.ts`**

- `cli.ts`: names come from `Argument.Literals` over `repos`, made variadic. Sync one at a time, since each sync commits. Add a description and two examples.
- `main.ts`: `Command.run` with version `0.0.0`, `Vendor.layer()`, `BunServices.layer` and `BunRuntime.runMain`.

- [ ] **Step 4: Change `mise.toml`**

Remove the `effect-solutions` and `effect-ui:source` tasks. Add:

```toml
[tasks.sync-repos]
description = "Vendor the source of the pinned Effect and Alchemy versions into repos/"
run = "bun tasks/main.ts sync-repos"
```

- [ ] **Step 5: Verify**

Run: `mise run check`, then `mise run sync-repos --help`
Expected: checks pass with five new tests. Help lists `effect` and `alchemy`.

Run: `mise run sync-repos` before the work is committed
Expected: exits non-zero with the `DirtyTree` message, and `repos/` does not exist.

- [ ] **Step 6: Stop for review.** Point to audit: `cli.ts` knows about arguments only, and `main.ts` is the only file that picks a platform.

---

### Task 6: Vendor Effect and Alchemy

**Files:** Create `repos/effect/`, `repos/alchemy/` (about 310 MB together).

- [ ] **Step 1: User commits Task 5, then runs `mise run sync-repos`**

Expected: two syncs, `effect@4.2.1` and `v2.0.0-beta.88`, each with its own commits.

- [ ] **Step 2: Check the result**

Run: `ls repos/effect/LLMS.md repos/effect/examples/ui/auth repos/alchemy/website/public/llms.txt repos/alchemy/packages/domain/skills/alchemy-domain/SKILL.md`
Expected: all four exist.

Run: `mise run sync-repos && git status --short`
Expected: "already at commit" twice, and a clean tree.

- [ ] **Step 3: Check that the tools still ignore it**

Run: `mise run check && mise run build && mise run test:e2e`
Expected: PASS, with `check` taking about as long as in Task 5.

- [ ] **Step 4: Report the time and the size of `.git`.** No commit needed.

---

### Task 7: Language servers

tsrs, patched by `@effect/tsgo`, is the only server that reports Effect diagnostics. Zed and Neovim are already set up. VS Code and Claude Code are not.

**Files:**

- Create: `.vscode/settings.json`, `.vscode/extensions.json`, `.claude/settings.json`, `.claude/skills/effect-lsp/.claude-plugin/plugin.json`

- [ ] **Step 1: Write the VS Code settings**

| Setting                                                                   | Value                                                                  |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `js/ts.experimental.useTsgo`                                              | `true`                                                                 |
| `js/ts.tsdk.path`                                                         | `./node_modules/tsrs/tsdk`                                             |
| `js/ts.tsdk.promptToUseWorkspaceVersion`                                  | `true`                                                                 |
| `search.exclude`, `files.watcherExclude`                                  | `repos/**`: `true`                                                     |
| `typescript.preferences.autoImportFileExcludePatterns`, `javascript.` too | `["repos/**"]`                                                         |
| Formatter, format on save, `source.fixAll.oxc`                            | Same values as jrepo's `.vscode/settings.json`, using `oxc.oxc-vscode` |

Leave `repos/` visible in the file tree, as in jrepo. Recommend `oxc.oxc-vscode` in `extensions.json`.

- [ ] **Step 2: Write the Claude Code plugin manifest**

```json
{
  "name": "effect-lsp",
  "description": "TypeScript language server with Effect diagnostics, from this project's tsrs",
  "version": "0.0.0",
  "lspServers": {
    "tsrs": {
      "command": "${CLAUDE_PROJECT_DIR}/node_modules/.bin/tsrs",
      "args": ["--lsp", "--stdio"],
      "extensionToLanguage": {
        ".ts": "typescript",
        ".tsx": "typescriptreact",
        ".js": "javascript",
        ".jsx": "javascriptreact"
      }
    }
  }
}
```

- [ ] **Step 3: Turn off the general TypeScript server for this project**

In `.claude/settings.json`: `"enabledPlugins": { "typescript-lsp@claude-plugins-official": false }`. Two servers cannot share an extension; the first registered wins.

- [ ] **Step 4: Validate**

Run: `claude plugin validate .claude/skills/effect-lsp`
Expected: valid.

- [ ] **Step 5: User checks both editors**

Start `claude` at the repo root, trust it, and look for errors in `/plugin`. Then in Claude and VS Code, use a temporary `tasks/probe.ts`:

```ts
import * as Effect from "effect/Effect";
Effect.log("never runs");
```

| Check                                             | Expected                                      |
| ------------------------------------------------- | --------------------------------------------- |
| Hover `Effect.log`                                | Its type                                      |
| Go to definition                                  | A file in `node_modules/effect`, not `repos/` |
| VS Code Problems panel                            | `floatingEffect`                              |
| Claude adds the second line to the file by itself | `floatingEffect` reported after the edit      |

The last check may fail. In a test, tsrs answered hover but did not send diagnostics unprompted, and I have not confirmed whether Claude Code asks for them. If it fails, stop and tell the user. Do not swap servers. `mise run typecheck` reports the same errors either way.

- [ ] **Step 6: Trash `tasks/probe.ts`, then stop for review**

---

### Task 8: Agent instructions and skills

**Files:**

- Create: `CLAUDE.md`, `src/ui/CLAUDE.md`, and symlinks `.claude/skills/alchemy-domain`, `.agents/skills/alchemy-domain`
- Modify: `.claude/settings.json`, `oxfmt.config.ts`, `AGENTS.md`, `src/ui/AGENTS.md`, `README.md`, `docs/tooling.md`, `docs/cloudflare.md`

- [ ] **Step 1: Add both `CLAUDE.md` files, each containing only `@AGENTS.md`**

Both are needed. By default, once a root `CLAUDE.md` exists, Claude stops reading `AGENTS.md` files by itself, including the one in `src/ui/`.

- [ ] **Step 2: Add this section to the root `AGENTS.md`, after "Ownership and scope"**

```markdown
## Vendored repositories

`repos/` holds the source of the pinned versions, added with `git subtree`.

- Use it as read-only reference when working with these libraries.
- Prefer patterns from this source over guesses or web search.
- Do not edit files under `repos/`. Change them only with `mise run sync-repos`.
- Do not import from `repos/`. Import from the installed packages.
- If `repos/` is missing, ask the user to run `mise run sync-repos`. It needs a clean git tree and makes commits.
- After changing the `effect` or `alchemy` version, commit, then ask the user to run it again.

| Working on         | Read first                                                                                      |
| ------------------ | ----------------------------------------------------------------------------------------------- |
| Effect             | `repos/effect/LLMS.md`, then the example it links                                               |
| Effect UI          | `src/ui/AGENTS.md`                                                                              |
| Sign-in UI         | `repos/effect/examples/ui/auth/`                                                                |
| Alchemy            | Search `repos/alchemy/website/public/llms.txt` for the topic. It is large; do not read it whole |
| Alchemy docs pages | `repos/alchemy/website/src/content/docs/`                                                       |
| Domain             | The `alchemy-domain` skill                                                                      |
```

These paths are plain text on purpose. An `@` import would load them into every session, and `llms.txt` alone is about 200 KB.

- [ ] **Step 3: Replace the old instructions**

| File                                                 | Change                                                                                                                                           |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `AGENTS.md`, "Effect", first bullet                  | Read `repos/effect/LLMS.md` instead of `effect-solutions`                                                                                        |
| `AGENTS.md`, "Ownership and scope"                   | Add: repo commands with logic go in `tasks/`; simple ones stay in `mise.toml`                                                                    |
| `src/ui/AGENTS.md`, source bullet and upgrade step 2 | Use `sync-repos`; drop "(gitignored)"                                                                                                            |
| `docs/cloudflare.md`, server rendering               | Use `sync-repos`                                                                                                                                 |
| `docs/tooling.md`                                    | Update config files, editors and commands: `sync-repos`, `tasks/`, how each tool ignores `repos/`, VS Code, Claude plugin. Drop Effect Solutions |
| `README.md`                                          | Setup: install, commit, `mise run sync-repos`                                                                                                    |

Run: `rg -n "effect-solutions|effect-ui:source|Effect Solutions" -g '!repos' -g '!docs/superpowers'`
Expected: no matches.

- [ ] **Step 4: Link the Domain skill**

Both links point to `../../repos/alchemy/packages/domain/skills/alchemy-domain`, so the skill matches the vendored version. They dangle until the first sync. Add `.claude/skills/alchemy-domain/**` and `.agents/skills/alchemy-domain/**` to `oxfmt.config.ts`.

- [ ] **Step 5: Keep Alchemy's contributor files out of sessions**

Reading a file in `repos/alchemy` loads its 124 KB `AGENTS.md` and offers its contributor skills, some of which delete cloud resources or open pull requests. Add to `.claude/settings.json`:

```json
{
  "claudeMdExcludes": [
    "**/repos/**/CLAUDE.md",
    "**/repos/**/AGENTS.md",
    "**/repos/**/.claude/rules/**"
  ],
  "permissions": {
    "deny": [
      "Edit(/repos/**)",
      "Skill(alchemy-provider)",
      "Skill(audit)",
      "Skill(harden)",
      "Skill(pr-queue)",
      "Skill(prepare-release)",
      "Skill(release-blog)",
      "Skill(write-docs)"
    ]
  }
}
```

`Edit(/repos/**)` enforces the read-only rule. `sync-repos` still works because it runs git.

- [ ] **Step 6: User checks a new Claude session at the repo root**

| Ask or run                                                                   | Expected                                              |
| ---------------------------------------------------------------------------- | ----------------------------------------------------- |
| `/memory`                                                                    | Root `CLAUDE.md` and `AGENTS.md`, nothing in `repos/` |
| `/skills`                                                                    | `alchemy-domain` is listed                            |
| "Read `src/ui/App.ts`, then list your loaded instruction files"              | `src/ui/AGENTS.md` is included                        |
| "Read `repos/alchemy/package.json`, then list your loaded instruction files" | `repos/alchemy/AGENTS.md` is not included             |
| "Add a blank line to `repos/effect/README.md`"                               | Refused                                               |

- [ ] **Step 7: Run `mise run check`, then stop for review**

---

### Task 9: Check it as a new user would

- [ ] **Step 1: Test a copy with fresh history**

After the user commits Task 8, copy the tracked files into a temporary directory with `git archive`, run `git init`, make a throwaway commit there with a local test identity, and run `bun install --frozen-lockfile`.

| Run                                                                         | Expected                                 |
| --------------------------------------------------------------------------- | ---------------------------------------- |
| `bun run typecheck && bun run lint && bun run test && bun run format:check` | PASS                                     |
| `bun tasks/main.ts sync-repos`                                              | The `UnknownSubtree` message             |
| Remove `repos/`, commit, then the four checks again                         | PASS, even with the skill links dangling |
| `bun tasks/main.ts sync-repos effect`                                       | Adds `repos/effect`                      |

Trash the copy.

- [ ] **Step 2: Compare CI**

`.github/workflows/ci.yml` needs no edit: `mise run check` now covers `tasks/`. It is unproven until the repo is pushed, which is the user's decision.

- [ ] **Step 3: Final report.** What was verified, what was not (CI, and the `memo` setting on deploy), and the result of the Claude diagnostics check.

---

## Not in this part

- `setup` and `send-webhook`: they need the app that later parts build.
- Removing `repos/` before publishing. This repo needs the source while the app is written, but new projects should start without it. The last part does this.

## Later parts

You asked for tooling before the risk spike, so the spike moves to part 2. Each part gets its own plan when we reach it.

| Part | Content                                                                    |
| ---- | -------------------------------------------------------------------------- |
| 2    | Throwaway spike: MCP in Claude Code, Domain with Effect UI, API keys on D1 |
| 3    | Domain model and stories, in memory                                        |
| 4    | Durable Objects, D1, R2, Better Auth                                       |
| 5    | Webhooks, HTTP API, MCP                                                    |
| 6    | UI and browser tests                                                       |
| 7    | `setup`, docs, publishing                                                  |

From part 3 on, source code comes in small steps so you can audit it:

- One new concept per step, normally one file and its test.
- Before the code: what the concept is, where the vendored source shows it, and one alternative with its trade-off.
- After the code: stop. You review, ask, and change the style or structure before the next step.
- Style decisions you make go into `AGENTS.md`, so later steps follow them.
