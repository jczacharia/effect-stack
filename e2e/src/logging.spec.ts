import { AppInfo } from "@app/domain/service";
import { expect, test } from "@playwright/test";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { serveApi } from "./api.ts";
import { applySiteHeaders, collectErrors, submitGreeting } from "./page.ts";

test.beforeEach(async ({ page }) => {
  await applySiteHeaders(page);
});

test("an unexpected failure reaches the browser console as an error", async ({ page }) => {
  await serveApi(page, {
    info: Layer.succeed(AppInfo, { read: Effect.die("probe crash") }),
  });
  const errors = collectErrors(page);
  await page.goto("./");
  await submitGreeting(page, "Ada");
  await expect(page.getByText("The API didn't answer. Try again.")).toBeVisible();
  expect(errors).toEqual([expect.stringContaining("Greeting failed unexpectedly")]);
});
