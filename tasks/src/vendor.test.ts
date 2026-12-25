import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, layer } from "@effect/vitest";
import * as CliError from "effect/cli/CliError";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Stream from "effect/Stream";
import type { Repo } from "./repos.ts";
import { CommandFailed, DirtyTree } from "./shell.ts";
import { UnknownSubtree, Vendor } from "./vendor.ts";

// Git sets GIT_DIR and friends in some hooks and in `git rebase -x`, and they override `cwd`.
// Without this, the tests would write to the developer's own repository.
for (const name of Object.keys(process.env)) {
  if (name.startsWith("GIT_")) {
    delete process.env[name];
  }
}

// `cwd` is required, so no fixture command runs in the process's own directory.
const git = Effect.fnUntraced(function* (cwd: string, ...args: ReadonlyArray<string>) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const handle = yield* spawner.spawn(ChildProcess.make("git", args, { cwd, stderr: "inherit" }));
  const output = yield* handle.stdout.pipe(Stream.decodeText, Stream.mkString);
  const exitCode = yield* handle.exitCode;
  assert.strictEqual(exitCode, 0, `git ${args.join(" ")}`);
  return output.trim();
}, Effect.scoped);

const commitFile = Effect.fnUntraced(function* (repo: string, file: string, content: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fs.makeDirectory(path.dirname(path.join(repo, file)), { recursive: true });
  yield* fs.writeFileString(path.join(repo, file), content);
  yield* git(repo, "add", file);
  yield* git(repo, "commit", "--quiet", "--message", `Write ${file}`);
});

// A temporary repository that doesn't depend on the developer's git config.
const makeRepo = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const repo = yield* fs.makeTempDirectoryScoped();
  yield* git(repo, "init", "--quiet", "--initial-branch=main");
  yield* git(repo, "config", "user.name", "Test");
  yield* git(repo, "config", "user.email", "test@example.com");
  yield* git(repo, "config", "commit.gpgsign", "false");
  yield* git(repo, "config", "tag.gpgsign", "false");
  return repo;
});

const manifest = (version: string) => JSON.stringify({ workspaces: { catalog: { up: version } } });

const fixture = Effect.gen(function* () {
  const upstream = yield* makeRepo;
  yield* commitFile(upstream, "file.txt", "one");
  yield* git(upstream, "tag", "v1.0.0");
  yield* commitFile(upstream, "file.txt", "two");
  yield* git(upstream, "tag", "v2.0.0");

  const project = yield* makeRepo;
  yield* commitFile(project, "package.json", manifest("1.0.0"));
  yield* commitFile(project, "sub/.gitkeep", "");

  const repo: Repo = { name: "up", url: upstream, package: "up", tagPrefix: "v" };
  return { project, repo };
});

const sync = Effect.fnUntraced(
  function* (_cwd: string, repo: Repo) {
    const vendor = yield* Vendor;
    yield* vendor.sync(repo);
  },
  // Receives the Effect made above, then the same arguments.
  (effect, cwd) => Effect.provide(effect, Vendor.layerNoDeps({ cwd })),
);

const read = Effect.fnUntraced(function* (project: string, file: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* fs.readFileString(path.join(project, file));
});

const exists = Effect.fnUntraced(function* (project: string, file: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* fs.exists(path.join(project, file));
});

layer(NodeServices.layer)("Vendor", (it) => {
  it.effect("adds a missing repo at the pinned tag", () =>
    Effect.gen(function* () {
      const { project, repo } = yield* fixture;
      yield* sync(project, repo);
      const content = yield* read(project, "reference-repos/up/file.txt");
      assert.strictEqual(content, "one");
      const subject = yield* git(project, "log", "-1", "--format=%s");
      assert.strictEqual(subject, "Sync reference-repos/up to v1.0.0");
    }),
  );

  it.effect("pulls after the pin changes", () =>
    Effect.gen(function* () {
      const { project, repo } = yield* fixture;
      yield* sync(project, repo);
      yield* commitFile(project, "package.json", manifest("2.0.0"));
      yield* sync(project, repo);
      const content = yield* read(project, "reference-repos/up/file.txt");
      assert.strictEqual(content, "two");
    }),
  );

  // Any other fetch in the repo, such as an editor's autofetch, replaces FETCH_HEAD at any moment.
  // A sync that read it once merged the wrong commit and undid our own. A directory in its place
  // makes every use of it fail.
  it.effect("never uses FETCH_HEAD", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { project, repo } = yield* fixture;
      yield* fs.makeDirectory(path.join(project, ".git/FETCH_HEAD"));
      yield* sync(project, repo);
      yield* commitFile(project, "package.json", manifest("2.0.0"));
      yield* sync(project, repo);
      const content = yield* read(project, "reference-repos/up/file.txt");
      assert.strictEqual(content, "two");
      const refs = yield* git(project, "for-each-ref", "--format=%(refname)");
      assert.strictEqual(refs, "refs/heads/main");
    }),
  );

  it.effect("does nothing when already at the tag", () =>
    Effect.gen(function* () {
      const { project, repo } = yield* fixture;
      yield* sync(project, repo);
      const head = yield* git(project, "rev-parse", "HEAD");
      yield* sync(project, repo);
      const headAfter = yield* git(project, "rev-parse", "HEAD");
      assert.strictEqual(headAfter, head);
    }),
  );

  it.effect("refuses uncommitted changes", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { project, repo } = yield* fixture;
      yield* fs.writeFileString(path.join(project, "package.json"), manifest("2.0.0"));
      const error = yield* Effect.flip(sync(project, repo));
      assert.instanceOf(error, DirtyTree);
      assert.strictEqual(error[CliError.userMessage], error.message);
      const created = yield* exists(project, "reference-repos");
      assert.isFalse(created);
    }),
  );

  it.effect("refuses a copy from another history", () =>
    Effect.gen(function* () {
      const { project, repo } = yield* fixture;
      yield* commitFile(project, "reference-repos/up/file.txt", "by hand");
      const head = yield* git(project, "rev-parse", "HEAD");
      const error = yield* Effect.flip(sync(project, repo));
      assert.instanceOf(error, UnknownSubtree);
      assert.strictEqual(error[CliError.userMessage], error.message);
      assert.deepInclude(error, { prefix: "reference-repos/up" });
      const headAfter = yield* git(project, "rev-parse", "HEAD");
      assert.strictEqual(headAfter, head);
    }),
  );

  it.effect("uses the repo root from a subdirectory", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const { project, repo } = yield* fixture;
      yield* sync(path.join(project, "sub"), repo);
      const content = yield* read(project, "reference-repos/up/file.txt");
      assert.strictEqual(content, "one");
      const created = yield* exists(project, "sub/reference-repos");
      assert.isFalse(created);
    }),
  );

  it.effect("fails outside a repository", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const { repo } = yield* fixture;
      const directory = yield* fs.makeTempDirectoryScoped();
      const error = yield* Effect.flip(sync(directory, repo));
      assert.instanceOf(error, CommandFailed);
      assert.include(error.message, "rev-parse");
    }),
  );

  it.effect("fails without a package.json", () =>
    Effect.gen(function* () {
      const { repo } = yield* fixture;
      const empty = yield* makeRepo;
      const error = yield* Effect.flip(sync(empty, repo));
      assert.strictEqual(error._tag, "PlatformError");
    }),
  );

  it.effect("reports a missing tag", () =>
    Effect.gen(function* () {
      const { project, repo } = yield* fixture;
      yield* commitFile(project, "package.json", manifest("9.9.9"));
      const error = yield* Effect.flip(sync(project, repo));
      assert.instanceOf(error, CommandFailed);
      assert.include(error.message, "v9.9.9");
      const created = yield* exists(project, "reference-repos");
      assert.isFalse(created);
    }),
  );
});
