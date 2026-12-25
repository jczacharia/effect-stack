import * as CliError from "effect/cli/CliError";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

/** A command exited with a non-zero code. */
// The brand keeps TypeScript from accepting another error class with the same fields.
export class CommandFailed extends Schema.TaggedError<
  CommandFailed,
  { readonly brand: unique symbol }
>()("CommandFailed", { command: Schema.String, exitCode: Schema.Int }) {
  override get message() {
    return `\`${this.command}\` exited with code ${this.exitCode}`;
  }
  // The command line shows this text instead of logging the error with its stack.
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** Tracked files have uncommitted changes. */
export class DirtyTree extends Schema.TaggedError<DirtyTree, { readonly brand: unique symbol }>()(
  "DirtyTree",
  {},
) {
  override get message() {
    return "Commit or stash your changes first. This command makes its own commits and needs a clean tree.";
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** Runs other programs, and fails when they do. */
export const makeShell = Effect.gen(function* () {
  // Taken once, so the functions below require nothing.
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const checkExit = Effect.fnUntraced(function* (
    command: string,
    args: ReadonlyArray<string>,
    exitCode: number,
  ) {
    if (!Equal.equals(exitCode, 0)) {
      return yield* CommandFailed.make({ command: `${command} ${args.join(" ")}`, exitCode });
    }
  });

  /** Runs a command and returns what it printed. */
  // Not `spawner.string`: that ignores the exit code, so a failed command would look like no output.
  const query = Effect.fnUntraced(function* (
    cwd: string | undefined,
    command: string,
    args: ReadonlyArray<string>,
  ) {
    const child = ChildProcess.make(command, args, { cwd, stderr: "inherit" });
    const handle = yield* spawner.spawn(child);
    const output = yield* handle.stdout.pipe(Stream.decodeText, Stream.mkString);
    const exitCode = yield* handle.exitCode;
    yield* checkExit(command, args, exitCode);
    return output.trim();
  }, Effect.scoped); // the scope cleans up the child process

  /** Runs a command with its input and output connected to the user's terminal. */
  const run = Effect.fnUntraced(function* (
    cwd: string,
    command: string,
    args: ReadonlyArray<string>,
  ) {
    const child = ChildProcess.make(command, args, {
      cwd,
      stdin: "inherit",
      stdout: "inherit",
      stderr: "inherit",
    });
    const exitCode = yield* spawner.exitCode(child);
    yield* checkExit(command, args, exitCode);
  });

  /** The top folder of the repository that contains `cwd`. */
  const findRoot = (cwd: string | undefined) => query(cwd, "git", ["rev-parse", "--show-toplevel"]);

  /** Lists the tracked files that have uncommitted changes; empty when there are none. */
  const changes = (root: string) =>
    query(root, "git", ["status", "--porcelain", "--untracked-files=no"]);

  const requireCleanTree = Effect.fnUntraced(function* (root: string) {
    const changed = yield* changes(root);
    if (!Equal.equals(changed, "")) {
      return yield* DirtyTree.make();
    }
  });

  return { query, run, findRoot, changes, requireCleanTree };
});
