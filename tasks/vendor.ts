import * as CliError from "effect/cli/CliError";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { type PinError, readPin } from "./pins.ts";
import type { Repo } from "./repos.ts";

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
    return "Commit or stash your changes first. git subtree makes its own commits and needs a clean tree.";
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** The directory exists, but this history doesn't record `git subtree` adding it. */
export class UnknownSubtree extends Schema.TaggedError<
  UnknownSubtree,
  { readonly brand: unique symbol }
>()("UnknownSubtree", { prefix: Schema.String }) {
  override get message() {
    return `${this.prefix} was not added by git subtree in this repository's history. This happens in a repository made from a template. Remove ${this.prefix}, commit, and run sync-repos again.`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

export type VendorError =
  | CommandFailed
  | DirtyTree
  | UnknownSubtree
  | PinError
  | PlatformError.PlatformError
  | Schema.SchemaError;

/** Keeps `reference-repos/<name>` in step with its upstream through `git subtree`. */
export class Vendor extends Context.Service<
  Vendor,
  {
    readonly sync: (repo: Repo) => Effect.Effect<void, VendorError>;
  }
>()("tasks/Vendor") {
  /** `cwd` is any directory inside the repository; it defaults to the process's own. */
  static readonly layerNoDeps = (options?: { readonly cwd?: string }) =>
    Layer.effect(
      Vendor,
      Effect.gen(function* () {
        // Taken once, when the layer is built, so `sync` itself requires nothing.
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

        const checkExit = Effect.fnUntraced(function* (
          args: ReadonlyArray<string>,
          exitCode: number,
        ) {
          if (!Equal.equals(exitCode, 0)) {
            return yield* new CommandFailed({ command: `git ${args.join(" ")}`, exitCode });
          }
        });

        // Runs git and returns what it printed.
        // Not `spawner.string`: that ignores the exit code, so a failed command would look like no output.
        const query = Effect.fnUntraced(function* (
          cwd: string | undefined,
          args: ReadonlyArray<string>,
        ) {
          const command = ChildProcess.make("git", args, { cwd, stderr: "inherit" });
          const handle = yield* spawner.spawn(command);
          const output = yield* Stream.mkString(Stream.decodeText(handle.stdout));
          const exitCode = yield* handle.exitCode;
          yield* checkExit(args, exitCode);
          return output.trim();
        }, Effect.scoped); // the scope cleans up the child process

        // Runs git with its input and output connected to the user's terminal.
        const run = Effect.fnUntraced(function* (cwd: string, args: ReadonlyArray<string>) {
          const command = ChildProcess.make("git", args, {
            cwd,
            stdin: "inherit",
            stdout: "inherit",
            stderr: "inherit",
          });
          const exitCode = yield* spawner.exitCode(command);
          yield* checkExit(args, exitCode);
        });

        const sync = Effect.fn("Vendor.sync")(function* (repo: Repo) {
          const root = yield* query(options?.cwd, ["rev-parse", "--show-toplevel"]);
          const manifest = yield* fs.readFileString(path.join(root, "package.json"));
          const version = yield* readPin(manifest, repo.package);
          const tag = `${repo.tagPrefix}${version}`;

          // Both checks come before git writes anything.
          const changes = yield* query(root, ["status", "--porcelain", "--untracked-files=no"]);
          if (!Equal.equals(changes, "")) {
            return yield* new DirtyTree();
          }
          const prefix = `reference-repos/${repo.name}`;
          const exists = yield* fs.exists(path.join(root, prefix));
          if (exists) {
            // `git subtree add` records this line in its commit message, and `pull` relies on it.
            const added = yield* query(root, [
              "log",
              "-1",
              "--format=%H",
              `--grep=^git-subtree-dir: ${prefix}$`,
            ]);
            if (Equal.equals(added, "")) {
              return yield* new UnknownSubtree({ prefix });
            }
          }

          // git subtree makes no commit when the prefix is already at the tag.
          yield* run(root, [
            "subtree",
            exists ? "pull" : "add",
            `--prefix=${prefix}`,
            repo.url,
            tag,
            "--squash",
            "-m",
            `Sync ${prefix} to ${tag}`,
          ]);
        });

        return Vendor.of({ sync });
      }),
    );
}
