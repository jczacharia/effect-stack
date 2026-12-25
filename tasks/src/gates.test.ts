import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, layer } from "@effect/vitest";
import * as Array from "effect/Array";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as FileSystem from "effect/FileSystem";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import config from "../../oxlint.config.ts";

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
const reported = (output: string) => {
  // A long message goes on over several lines, and names its rule on the last one.
  const findings = output.replace(/\n(?!tasks\/|\n)/g, " ").split("\n");
  return findings.flatMap((finding) => {
    const line = finding.trimEnd();
    const place = /violations\.ts[(:](\d+)[,:]\d+/.exec(line)?.[1];
    const rule =
      /\[Error\/([\w-]+\([\w-]+\))\]$/.exec(line)?.[1] ??
      /(effect\(\w+\))$/.exec(line)?.[1] ??
      /error (TS\d+):/.exec(line)?.[1];
    return place && rule ? [`${place}: ${rule}`] : [];
  });
};

/** `repo/no-throw` in the config is `repo(no-throw)` in the output. */
const printed = (name: string) =>
  name.includes("/") ? `${name.replace("/", "(")})` : `eslint(${name})`;

/** Every rule that oxlint.config.ts turns on, for all files or for some. */
const linted = [config.rules, ...(config.overrides ?? []).map(({ rules }) => rules)].flatMap(
  (rules) =>
    Object.entries(rules ?? {})
      .filter(([, setting]) => !Equal.equals(setting, "off"))
      .map(([name]) => printed(name)),
);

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

  it.effect("has a violation for every rule the configs turn on", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const source = yield* fs.readFileString(file);
      const tsconfig = yield* fs.readFileString("tsconfig.base.json");
      // "globalDate": "error"
      const checked = Array.fromIterable(tsconfig.matchAll(/"(\w+)": "error"/g)).map(
        ([, name]) => `effect(${name})`,
      );
      const covered = expected(source).map((line) => line.replace(/^\d+: /, ""));
      const missing = Array.difference([...linted, ...checked], covered);
      assert.deepStrictEqual(Array.dedupe(missing), []);
      // The fixture's own config would hide one of our rules being turned off in the repo.
      const ours = covered.filter((rule) => rule.startsWith("repo("));
      assert.deepStrictEqual(Array.difference(ours, linted), []);
    }),
  );
});
