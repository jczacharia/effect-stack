import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, layer } from "@effect/vitest";
import * as Array from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

const folder = "tasks/fixtures";
const file = `${folder}/violations.ts`;

/** `line: rule` for each rule named in an `expect:` comment, which covers the line below it. */
const expected = (source: string) =>
  source.split("\n").flatMap((line, index) =>
    (/^\s*\/\/ expect: (.+)$/.exec(line)?.[1] ?? "")
      .split(", ")
      .filter((rule) => rule.length > 1)
      .map((rule) => `${index + 2}: ${rule}`),
  );

/** Both tools print `file(line,column)` or `file:line:column`, and the rule as `plugin(rule)`. */
const reported = (output: string) =>
  output.split("\n").flatMap((line) => {
    const place = /violations\.ts[(:](\d+)[,:]\d+/.exec(line)?.[1];
    const rule =
      /\[(?:Error|Warning)\/([\w-]+\([\w-]+\))\]$/.exec(line)?.[1] ??
      /(effect\(\w+\))$/.exec(line)?.[1] ??
      /error (TS\d+):/.exec(line)?.[1];
    return place && rule ? [`${place}: ${rule}`] : [];
  });

// The rules replace written instructions, so an upgrade that silences one must fail here.
layer(NodeServices.layer)("gates", (it) => {
  it.effect(
    "report every violation in the fixture, and nothing else",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
        const source = yield* fs.readFileString(file);
        const outputs = yield* Effect.all(
          [
            spawner.string(
              ChildProcess.make("node_modules/.bin/tsrs", [
                "--noEmit",
                "--pretty",
                "false",
                "--project",
                folder,
              ]),
            ),
            spawner.string(
              ChildProcess.make("node_modules/.bin/oxlint", [
                "--config",
                `${folder}/oxlint.config.ts`,
                "--format",
                "unix",
                file,
              ]),
            ),
          ],
          { concurrency: 2 },
        );
        const found = Array.dedupe(outputs.flatMap(reported));
        assert.deepStrictEqual(found.toSorted(), expected(source).toSorted());
      }),
    30_000,
  );
});
