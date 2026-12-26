import { expect, test } from "@playwright/test";
import { serveApp } from "./app.ts";
import { BASE_PATH } from "./constant.ts";
import { applySiteHeaders, assertLoadedCleanly, requestReport } from "./page.ts";

// Runs against a build made with BASE_PATH (see playwright.config.ts).

test("under BASE_PATH, everything the page loads and calls stays under it", async ({
  page,
  baseURL,
}) => {
  const { origin } = new URL(baseURL ?? "");
  const paths: Array<string> = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin === origin) paths.push(url.pathname);
  });
  await applySiteHeaders(page);
  const { requested } = await serveApp(page, BASE_PATH);
  await assertLoadedCleanly(page);
  expect(new URL(page.url()).pathname).toBe(BASE_PATH);

  await requestReport(page, "30");
  await page.getByRole("button", { name: "Simulate ready" }).click();
  await expect(page.getByText("The report is ready.")).toBeVisible();
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(new RegExp(`${BASE_PATH}settings$`));

  expect(requested).toContain(`${BASE_PATH}api`);
  expect([...paths, ...requested].filter((path) => !path.startsWith(BASE_PATH))).toEqual([]);
});

test("under BASE_PATH, Google gets addresses under it", async ({ page }) => {
  const { world } = await serveApp(page, BASE_PATH);
  world.signedIn = null;
  await page.route("**/api/auth/sign-in/social", (route) => route.abort());
  await page.goto("./login");
  const asked = page.waitForRequest("**/api/auth/sign-in/social");
  await page.getByRole("button", { name: "Continue with Google" }).click();
  expect((await asked).postDataJSON()).toMatchObject({
    callbackURL: BASE_PATH,
    errorCallbackURL: `${BASE_PATH}login`,
  });
});
