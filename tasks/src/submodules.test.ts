import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

layer(NodeServices.layer)("Submodules", (it) => {
  // Alchemy's own submodules arrive with its source as entries that git can't look up, because it
  // only reads the .gitmodules at the root. GitHub's checkout action runs this command and stops
  // when it fails.
  it.effect("are all declared in the root .gitmodules", () =>
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const exitCode = yield* spawner.exitCode(
        ChildProcess.make("git", ["submodule", "foreach", "--quiet", "--recursive", "true"], {
          cwd: `${import.meta.dirname}/../..`,
          stderr: "inherit",
        }),
      );
      assert.strictEqual(
        exitCode,
        0,
        "Add the submodule that git names above to .gitmodules, with `update = none`. Its URL is in reference-repos/<name>/.gitmodules.",
      );
    }),
  );
});
