import { writeFile } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { type Page, type TestInfo, expect, test } from "@playwright/test";
import { serveApp } from "./app.ts";
import { applySiteHeaders, requestReport } from "./page.ts";
import { makeWorld } from "./server.ts";

/**
 * Runs axe on the whole page, saves the report and a full-page screenshot
 * beside the test's results, and fails softly so every state gets scanned.
 */
const checkState = async (page: Page, testInfo: TestInfo, state: string) => {
  // Scan resting colors: move the pointer off the last clicked button and let
  // its hover and re-enable transitions finish.
  await page.mouse.move(0, 0);
  await page.waitForFunction(() =>
    document.getAnimations().every((animation) => animation.playState !== "running"),
  );
  const scan = await new AxeBuilder({ page }).analyze();
  const reportPath = testInfo.outputPath(`${state}-axe.json`);
  await writeFile(reportPath, JSON.stringify(scan, null, 2));
  await testInfo.attach(`${state}-axe`, { path: reportPath, contentType: "application/json" });
  await testInfo.attach(`${state}-screenshot`, {
    body: await page.screenshot({ fullPage: true, path: testInfo.outputPath(`${state}.png`) }),
    contentType: "image/png",
  });
  expect
    .soft(
      scan.violations.map((violation) => ({
        rule: violation.id,
        impact: violation.impact,
        help: violation.help,
        nodes: violation.nodes.slice(0, 5).map((node) => ({
          target: node.target,
          summary: node.failureSummary,
        })),
      })),
      `${state} accessibility violations`,
    )
    .toEqual([]);
  expect
    .soft(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
      `${state} fits the viewport without horizontal scrolling`,
    )
    .toBe(true);
};

for (const width of [320, 768, 1280]) {
  test(`every page passes axe at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await applySiteHeaders(page);
    const { world } = await serveApp(page);

    world.signedIn = null;
    await page.goto("./login?error=account_not_allowed");
    await expect(page.getByLabel("Email")).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await checkState(page, testInfo, "login");

    world.signedIn = makeWorld().signedIn;
    await page.goto("./");
    await expect(page.getByText("No reports yet")).toBeVisible();
    await checkState(page, testInfo, "no-reports");
    await page.getByLabel("Days of history").fill("0");
    await page.getByRole("button", { name: "Request report" }).click();
    await expect(page.getByLabel("Days of history")).toHaveAttribute("aria-invalid", "true");
    await checkState(page, testInfo, "invalid-days");

    await requestReport(page, "30");
    await checkState(page, testInfo, "report-in-progress");
    await page.getByRole("button", { name: "Simulate failed" }).click();
    await expect(page.getByText("The report failed")).toBeVisible();
    await checkState(page, testInfo, "report-failed");
    await page.goto("./");
    await requestReport(page, "90");
    await page.goto("./");
    await expect(page.getByRole("link", { name: /days/ })).toHaveCount(2);
    await checkState(page, testInfo, "reports");
    await page.goto("./reports/nothing");
    await expect(page.getByRole("heading", { name: "Report not found" })).toBeVisible();
    await checkState(page, testInfo, "report-not-found");

    await page.goto("./settings");
    await page.getByLabel("Name").fill("my script");
    await page.getByRole("button", { name: "Create key" }).click();
    await expect(page.getByText("secret-of-key-1")).toBeVisible();
    await checkState(page, testInfo, "settings-new-key");
    await page.getByRole("button", { name: "Delete my script" }).click();
    await expect(page.getByRole("alertdialog")).toBeVisible();
    await checkState(page, testInfo, "settings-confirm");

    await page.goto("./people");
    await page.getByRole("button", { name: "Remove access for Bob" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Remove access" }).click();
    await expect(page.getByText("No access", { exact: true })).toBeVisible();
    await checkState(page, testInfo, "people");
  });
}
