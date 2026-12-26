import { expect, test } from "@playwright/test";
import { dropCalls, serveApp } from "./app.ts";
import {
  applySiteHeaders,
  assertLoadedCleanly,
  collectErrors,
  expectFocusVisible,
  heading,
  requestReport,
  tabKeys,
} from "./page.ts";

test.beforeEach(async ({ page }) => {
  await applySiteHeaders(page);
});

test("boots under the shipped CSP without page errors, console errors, or failed requests", async ({
  page,
}) => {
  await serveApp(page);
  await assertLoadedCleanly(page);
  await expect(page).toHaveTitle("Reports");
});

test("request a report, watch it become ready, and find it in the list", async ({ page }) => {
  const errors = collectErrors(page);
  await serveApp(page);
  await page.goto("./");
  await expect(page.getByText("No reports yet")).toBeVisible();

  await requestReport(page, "30");
  await page.getByRole("button", { name: "Simulate ready" }).click();
  await expect(page.getByText("The report is ready.")).toBeVisible();

  await page.reload();
  await expect(page.getByText("The report is ready.")).toBeVisible();
  await page.getByRole("link", { name: "All reports" }).click();
  await expect(page.getByRole("link", { name: /30 days/ })).toContainText("Ready");
  expect(errors).toEqual([]);
});

test("a call that fails is explained, and trying again makes one report", async ({ page }) => {
  await serveApp(page);
  await page.goto("./");
  await expect(page.getByText("No reports yet")).toBeVisible();
  const restore = await dropCalls(page);
  await page.getByRole("button", { name: "Request report" }).click();
  await expect(page.getByText("The server didn't answer. Try again.")).toBeVisible();
  await restore();
  await requestReport(page, "90");
  await page.getByRole("link", { name: "All reports" }).click();
  await expect(page.getByRole("link", { name: /90 days/ })).toHaveCount(1);
});

test("create a key, see it once, and delete it", async ({ page }) => {
  const { world } = await serveApp(page);
  await page.goto("./settings");
  await page.getByLabel("Name").fill("my script");
  await page.getByRole("button", { name: "Create key" }).click();
  await expect(page.getByText("secret-of-key-1")).toBeVisible();

  await page.reload();
  await expect(page.getByText("my script")).toBeVisible();
  await expect(page.getByText("secret-of-key-1")).toHaveCount(0);

  await page.getByRole("button", { name: "Delete my script" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(world.keys).toHaveLength(1);
  await page.getByRole("button", { name: "Delete my script" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("You have no API keys")).toBeVisible();
});

test("the new key can be copied", async ({ page, context, browserName }) => {
  test.skip(browserName !== "chromium", "only Chromium lets a test read the clipboard");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await serveApp(page);
  await page.goto("./settings");
  await page.getByLabel("Name").fill("my script");
  await page.getByRole("button", { name: "Create key" }).click();
  await page.getByRole("button", { name: "Copy" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("secret-of-key-1");
});

test("an admin removes someone's access", async ({ page }) => {
  await serveApp(page);
  await page.goto("./people");
  await page.getByRole("button", { name: "Remove access for Bob" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove access" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Bob" })).toContainText("No access");
});

test("keyboard users reach every control with a visible focus ring, and submit with Enter", async ({
  page,
  browserName,
}) => {
  await serveApp(page);
  await page.goto("./");
  await expect(heading(page)).toBeVisible();
  const { next, previous } = tabKeys(browserName);
  const inOrder = [
    page.getByRole("link", { name: "Reports" }),
    page.getByRole("link", { name: "Settings" }),
    page.getByRole("link", { name: "People" }),
    page.getByRole("button", { name: "Log out" }),
    page.getByLabel("Days of history"),
    page.getByRole("button", { name: "Request report" }),
  ];
  for (const control of inOrder) {
    await page.keyboard.press(next);
    await expectFocusVisible(control);
  }
  await page.keyboard.press(previous);
  await page.keyboard.type("5");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/reports\//);
});
