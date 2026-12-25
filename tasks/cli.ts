import * as Array from "effect/Array";
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as ChildProcess from "effect/process/ChildProcess";
import { serve } from "./relay.ts";
import { repos } from "./repos.ts";
import { Updater } from "./update.ts";
import { Vendor } from "./vendor.ts";

const repoNames = repos.map((repo) => repo.name);

const syncRepos = Command.make(
  "sync-repos",
  {
    names: Argument.Literals("repo", repoNames).pipe(
      Argument.withDescription(
        `Repos to sync: ${repoNames.join(", ")}. All of them when none is named`,
      ),
      Argument.variadic(),
    ),
  },
  Effect.fn("Cli.syncRepos")(function* ({ names }) {
    const vendor = yield* Vendor;
    // Filtering `repos` keeps its order and ignores a name given twice.
    const selected = Array.isReadonlyArrayEmpty(names)
      ? repos
      : repos.filter((repo) => names.includes(repo.name));
    // One at a time, because every sync commits.
    yield* Effect.forEach(selected, (repo) => vendor.sync(repo), {
      concurrency: 1,
      discard: true,
    });
  }),
).pipe(
  Command.withDescription("Vendor the source of the pinned versions into reference-repos/"),
  Command.withExamples([
    { command: "mise run sync-repos", description: "Sync every repo" },
    { command: "mise run sync-repos effect", description: "Sync only Effect" },
  ]),
);

const update = Command.make(
  "update",
  {},
  Effect.fn("Cli.update")(function* () {
    const updater = yield* Updater;
    yield* updater.update;
  }),
).pipe(
  Command.withDescription("Move every dependency to its latest version and commit"),
  Command.withExamples([
    { command: "mise run update", description: "Update, sync reference-repos/, then check" },
  ]),
);

const lsp = Command.make(
  "lsp",
  {},
  Effect.fn("Cli.lsp")(function* () {
    yield* serve(ChildProcess.make("tsrs", ["--lsp", "--stdio"], { stderr: "inherit" }));
  }),
).pipe(
  Command.withDescription(
    "Run the project's language server for Claude Code, over stdin and stdout",
  ),
);

export const cli = Command.make("tasks").pipe(
  Command.withDescription("Tasks for working on this repository"),
  Command.withSubcommands([update, syncRepos, lsp]),
);
