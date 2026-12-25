import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, layer } from "@effect/vitest";
import * as Array from "effect/Array";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Layer from "effect/Layer";
import * as Predicate from "effect/Predicate";
import * as Ref from "effect/Ref";
import * as Runtime from "effect/Runtime";
import * as TestConsole from "effect/testing/TestConsole";
import { cli } from "./cli.ts";
import { repos } from "./repos.ts";
import { CommandFailed } from "./shell.ts";
import { Updater } from "./update.ts";
import { Vendor } from "./vendor.ts";

const run = Command.runWith(cli, { version: "0.0.0" });

const failure = CommandFailed.make({ command: "git subtree add", exitCode: 1 });

// Writes each repo's name into `synced` instead of running git, and "dependencies" for an update.
const recordingVendor = (synced: Ref.Ref<ReadonlyArray<string>>, failOn?: string) => {
  const sync = Effect.fnUntraced(function* (repo: { readonly name: string }) {
    yield* Ref.update(synced, Array.append(repo.name));
    // Real syncs are asynchronous; pausing here lets a parallel sync start, so a test can see it.
    yield* Effect.yieldNow;
    if (Equal.equals(repo.name, failOn)) {
      return yield* failure;
    }
  });
  const update = Ref.update(synced, Array.append("dependencies"));
  return Layer.merge(
    Layer.succeed(Vendor, Vendor.of({ sync })),
    Layer.succeed(Updater, Updater.of({ update })),
  );
};

// Runs the command line and returns the names it synced.
const syncedBy = Effect.fnUntraced(function* (args: ReadonlyArray<string>) {
  const synced = yield* Ref.make<ReadonlyArray<string>>([]);
  yield* run(args).pipe(Effect.provide(recordingVendor(synced)));
  return yield* Ref.get(synced);
});

layer(NodeServices.layer)("tasks update", (it) => {
  // mise runs sync-repos next, in a new process that uses the packages just installed.
  it.effect("updates the dependencies and leaves the repos to sync-repos", () =>
    Effect.gen(function* () {
      const synced = yield* syncedBy(["update"]);
      assert.deepStrictEqual(synced, ["dependencies"]);
    }),
  );
});

layer(NodeServices.layer)("tasks sync-repos", (it) => {
  it.effect("syncs every repo by default", () =>
    Effect.gen(function* () {
      const synced = yield* syncedBy(["sync-repos"]);
      assert.deepStrictEqual(synced, ["effect", "alchemy"]);
    }),
  );

  it.effect("syncs only the named repo", () =>
    Effect.gen(function* () {
      const synced = yield* syncedBy(["sync-repos", "alchemy"]);
      assert.deepStrictEqual(synced, ["alchemy"]);
    }),
  );

  it.effect("syncs a repeated name once", () =>
    Effect.gen(function* () {
      const synced = yield* syncedBy(["sync-repos", "effect", "effect"]);
      assert.deepStrictEqual(synced, ["effect"]);
    }),
  );

  it.effect("syncs in the order of repos, not of the names", () =>
    Effect.gen(function* () {
      const synced = yield* syncedBy(["sync-repos", "alchemy", "effect"]);
      assert.deepStrictEqual(synced, ["effect", "alchemy"]);
    }),
  );

  it.effect("rejects an unknown name", () =>
    Effect.gen(function* () {
      const synced = yield* Ref.make<ReadonlyArray<string>>([]);
      // flip moves the error into the success channel, so it can be asserted
      const error = yield* run(["sync-repos", "nope"]).pipe(
        Effect.provide(recordingVendor(synced)),
        Effect.flip,
      );
      // A parse error arrives as a request for help that carries the reason.
      assert(Predicate.isTagged(error, "ShowHelp"));
      assert.deepStrictEqual(
        error.errors.map((reason) => reason._tag),
        ["InvalidValue"],
      );
      const names = yield* Ref.get(synced);
      assert.deepStrictEqual(names, []);
    }),
  );

  it.effect("stops at the first failure", () =>
    Effect.gen(function* () {
      const synced = yield* Ref.make<ReadonlyArray<string>>([]);
      const error = yield* run(["sync-repos"]).pipe(
        Effect.provide(recordingVendor(synced, "effect")),
        Effect.flip,
      );
      assert.strictEqual(error, failure);
      const names = yield* Ref.get(synced);
      assert.deepStrictEqual(names, ["effect"]);
    }),
  );

  // The `layer` block shares one console, so a test that reads it takes a fresh one.
  it.effect("shows a failure as its message, without a stack trace", () =>
    Effect.gen(function* () {
      const synced = yield* Ref.make<ReadonlyArray<string>>([]);
      const error = yield* run(["sync-repos"]).pipe(
        Effect.provide(recordingVendor(synced, "effect")),
        Effect.flip,
      );
      const lines = yield* TestConsole.errorLines;
      const shown = lines.join("\n");
      assert.include(shown, failure.message);
      assert.notInclude(shown, "    at ");
      // `false` stops `runMain` from logging the error again, with its stack.
      const logged = Runtime.getErrorReported(error);
      assert.isFalse(logged);
    }).pipe(Effect.provide(TestConsole.layer, { local: true })),
  );

  it.effect("lists every repo name in the help", () =>
    Effect.gen(function* () {
      const synced = yield* Ref.make<ReadonlyArray<string>>([]);
      yield* run(["sync-repos", "--help"]).pipe(Effect.provide(recordingVendor(synced)));
      const lines = yield* TestConsole.logLines;
      const help = lines.join("\n");
      // The examples mention a repo too, so look at the argument's own line.
      const argument = help.split("\n").find((line) => line.includes("repo... choice")) ?? "";
      for (const repo of repos) {
        assert.include(argument, repo.name);
      }
    }).pipe(Effect.provide(TestConsole.layer, { local: true })),
  );
});
