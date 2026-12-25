import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import { CommandFailed, DirtyTree, makeShell } from "./shell.ts";
import { Updater } from "./update.ts";

// Git sets GIT_DIR and friends in some hooks, and they override `cwd`.
// Without this, the tests would write to the developer's own repository.
for (const name of Object.keys(process.env)) {
  if (name.startsWith("GIT_")) {
    delete process.env[name];
  }
}

const manifest = (version: string, overrides?: Record<string, string>) =>
  `${JSON.stringify({ dependencies: { up: version }, overrides }, null, 2)}\n`;

const overrides = (version: string) => ({ "@scope/held-back": version, other: version });

/**
 * Stands in for the two bun commands that need the registry, where every package's latest version
 * is 2.0.0. git and `bun pm pkg set` are the real ones.
 */
const registry = (update: string) =>
  Layer.effect(
    ChildProcessSpawner.ChildProcessSpawner,
    Effect.gen(function* () {
      const real = yield* ChildProcessSpawner.ChildProcessSpawner;
      return ChildProcessSpawner.make((command) => {
        if (!ChildProcess.isStandardCommand(command) || !Equal.equals(command.command, "bun")) {
          return real.spawn(command);
        }
        const args = command.args.map(String).join(" ");
        if (args.startsWith("pm view ")) {
          return real.spawn(ChildProcess.make("echo", ["2.0.0"], command.options));
        }
        if (args.startsWith("update ")) {
          return real.spawn(ChildProcess.make("sh", ["-c", update], command.options));
        }
        return real.spawn(command);
      });
    }),
  );

// Keeps a copy of the package.json it was given, then moves `up` to 2.0.0 and writes a lockfile.
const movesPackages = `cp package.json seen.json
sed 's/"up": "1.0.0"/"up": "2.0.0"/' seen.json > package.json
echo locked > bun.lock`;

const makeProject = Effect.fnUntraced(function* (packageJson: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { query } = yield* makeShell;
  const root = yield* fs.makeTempDirectoryScoped();
  const git = (...args: ReadonlyArray<string>) => query(root, "git", args);
  const read = (file: string) => fs.readFileString(path.join(root, file));
  const write = (file: string, text: string) => fs.writeFileString(path.join(root, file), text);
  yield* git("init", "--quiet", "--initial-branch=main");
  yield* git("config", "user.name", "Test");
  yield* git("config", "user.email", "test@example.com");
  yield* git("config", "commit.gpgsign", "false");
  yield* write("package.json", packageJson);
  yield* write("bun.lock", "old\n");
  yield* git("add", ".");
  yield* git("commit", "--quiet", "--message", "Start");
  return { root, git, read, write };
});

const update = Effect.fnUntraced(
  function* (_cwd: string, _bunUpdate: string) {
    const updater = yield* Updater;
    yield* updater.update;
  },
  // Receives the Effect made above, then the same arguments.
  (effect, cwd, bunUpdate) =>
    Effect.provide(effect, Updater.layerNoDeps({ cwd }).pipe(Layer.provide(registry(bunUpdate)))),
);

layer(NodeServices.layer)("Updater", (it) => {
  // An override holds its package back, so `bun update` must already see the new one.
  it.effect("moves the overrides, then the packages, and commits both files", () =>
    Effect.gen(function* () {
      const { root, git, read } = yield* makeProject(manifest("1.0.0", overrides("1.0.0")));
      yield* update(root, movesPackages);
      const seen = yield* read("seen.json");
      assert.strictEqual(seen, manifest("1.0.0", overrides("2.0.0")));
      const after = yield* read("package.json");
      assert.strictEqual(after, manifest("2.0.0", overrides("2.0.0")));
      const committed = yield* git("show", "--format=%s", "--name-only");
      assert.strictEqual(committed, "Update dependencies\n\nbun.lock\npackage.json");
    }),
  );

  it.effect("leaves an override that follows the catalog", () =>
    Effect.gen(function* () {
      const followed = (version: string) => ({ other: "catalog:", "@scope/held-back": version });
      const { root, read } = yield* makeProject(manifest("1.0.0", followed("1.0.0")));
      yield* update(root, movesPackages);
      const after = yield* read("package.json");
      assert.strictEqual(after, manifest("2.0.0", followed("2.0.0")));
    }),
  );

  it.effect("works without overrides", () =>
    Effect.gen(function* () {
      const { root, read } = yield* makeProject(manifest("1.0.0"));
      yield* update(root, movesPackages);
      const after = yield* read("package.json");
      assert.strictEqual(after, manifest("2.0.0"));
    }),
  );

  it.effect("commits nothing when everything is at its latest version", () =>
    Effect.gen(function* () {
      const { root, git } = yield* makeProject(manifest("2.0.0", overrides("2.0.0")));
      yield* update(root, "true");
      const subject = yield* git("log", "-1", "--format=%s");
      assert.strictEqual(subject, "Start");
    }),
  );

  it.effect("refuses uncommitted changes", () =>
    Effect.gen(function* () {
      const { root, read, write } = yield* makeProject(manifest("1.0.0"));
      yield* write("bun.lock", "mine\n");
      const error = yield* Effect.flip(update(root, movesPackages));
      assert.instanceOf(error, DirtyTree);
      const lock = yield* read("bun.lock");
      assert.strictEqual(lock, "mine\n");
    }),
  );

  it.effect("commits nothing when bun fails", () =>
    Effect.gen(function* () {
      const { root, git } = yield* makeProject(manifest("1.0.0", overrides("1.0.0")));
      const error = yield* Effect.flip(update(root, "exit 1"));
      assert.instanceOf(error, CommandFailed);
      assert.include(error.message, "bun update");
      const subject = yield* git("log", "-1", "--format=%s");
      assert.strictEqual(subject, "Start");
    }),
  );
});
