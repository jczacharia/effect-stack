import { describe, it } from "@effect/vitest";
import { RuleTester } from "oxlint/plugins-dev";
import { rules } from "./lint.ts";

RuleTester.describe = describe;
RuleTester.it = it;
const tester = new RuleTester();

tester.run("no-strict-equality", rules["no-strict-equality"], {
  valid: ["Equal.equals(a, b)", "a < b"],
  invalid: ["a === b", "a !== b", "a == b", "a != b"].map((code) => ({ code, errors: 1 })),
});

tester.run("no-throw", rules["no-throw"], {
  valid: ["Effect.die(bug)"],
  invalid: [{ code: "throw bug", errors: 1 }],
});

tester.run("no-raw-color", rules["no-raw-color"], {
  valid: [
    '"bg-card text-muted-foreground border-transparent border-t-2 bg-[url(/a.svg)]"',
    '"bg-[oklch(from_var(--primary)_0.9_c_h)]"',
  ],
  invalid: [
    '"rounded-md bg-red-500"',
    "`hover:text-white ${more}`",
    '"!bg-red-500"',
    '"border-t-red-500"',
    '"ring-offset-white"',
    '"bg-[rgb(1,2,3)]"',
  ].map((code) => ({ code, errors: 1 })),
});
