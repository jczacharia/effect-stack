import * as CliError from "effect/cli/CliError";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Schema from "effect/Schema";
import { type PinError, readPin } from "./pins.ts";
import type { Repo } from "./repos.ts";
import { type CommandFailed, type DirtyTree, makeShell } from "./shell.ts";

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
        const shell = yield* makeShell;

        const sync = Effect.fn("Vendor.sync")(function* (repo: Repo) {
          const root = yield* shell.findRoot(options?.cwd);
          const manifest = yield* fs.readFileString(path.join(root, "package.json"));
          const version = yield* readPin(manifest, repo.package);
          const tag = `${repo.tagPrefix}${version}`;

          // Both checks come before git writes anything.
          yield* shell.requireCleanTree(root);
          const prefix = `reference-repos/${repo.name}`;
          const exists = yield* fs.exists(path.join(root, prefix));
          if (exists) {
            // `git subtree add` records this line in its commit message, and `pull` relies on it.
            const added = yield* shell.query(root, "git", [
              "log",
              "-1",
              "--format=%H",
              `--grep=^git-subtree-dir: ${prefix}$`,
            ]);
            if (Equal.equals(added, "")) {
              return yield* UnknownSubtree.make({ prefix });
            }
          }

          // Not `git subtree pull <url> <tag>`: it reads the commit back from .git/FETCH_HEAD, which
          // any other fetch in this repo can replace first, such as an editor's autofetch. It then
          // merges the wrong commit and can undo ours. A ref of our own can't be replaced.
          const ref = `refs/sync-repos/${repo.name}`;
          yield* shell.run(root, "git", [
            "fetch",
            "--no-tags",
            "--no-write-fetch-head",
            repo.url,
            `+refs/tags/${tag}:${ref}`, // `+` overwrites a ref left by an interrupted sync
          ]);
          // `^{commit}` turns an annotated tag into the commit it points at.
          const commit = yield* shell.query(root, "git", [
            "rev-parse",
            "--verify",
            `${ref}^{commit}`,
          ]);
          yield* shell.run(root, "git", ["update-ref", "-d", ref]);

          // git subtree makes no commit when the prefix is already at this one.
          yield* shell.run(root, "git", [
            "subtree",
            exists ? "merge" : "add",
            `--prefix=${prefix}`,
            "--squash",
            "-m",
            `Sync ${prefix} to ${tag}`,
            commit,
          ]);
        });

        return Vendor.of({ sync });
      }),
    );
}
