import { expect, test } from "@playwright/test";
import { serveApp } from "./app.ts";
import { applySiteHeaders, collectErrors } from "./page.ts";

test("an unexpected failure is explained to people, and reaches the console as an error", async ({
  page,
}) => {
  await applySiteHeaders(page);
  const { world } = await serveApp(page);
  world.crash = true;
  const errors = collectErrors(page);
  await page.goto("./people");
  await expect(page.getByText("The server didn't answer. Try again.")).toBeVisible();
  // WebKit can deliver the console message after the text shows.
  await expect.poll(() => errors).toEqual([expect.stringContaining("probe crash")]);
});
