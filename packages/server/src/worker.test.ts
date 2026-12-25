import { assert, it } from "@effect/vitest";
import { compatibility } from "./worker.ts";

it("uses a compatibility date that exports Effect spans", () => {
  assert.isAtLeast(Date.parse(compatibility.date), Date.parse("2026-07-28"));
});
