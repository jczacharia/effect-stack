import { type Page, expect, test } from "@playwright/test";
import { serveApp } from "./app.ts";
import { applySiteHeaders, collectErrors, heading } from "./page.ts";
import { EMAIL, PASSWORD } from "./server.ts";

const logInHeading = (page: Page) => page.getByRole("heading", { name: "Log in" });

const submitLogin = async (page: Page, password: string) => {
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
};

test.beforeEach(async ({ page }) => {
  await applySiteHeaders(page);
});

test("log in on the page you asked for, survive a reload, and log out", async ({ page }) => {
  const errors = collectErrors(page);
  const { world } = await serveApp(page);
  world.signedIn = null;
  await page.goto("./settings");
  await submitLogin(page, PASSWORD);
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(page).toHaveURL(/\/settings$/);

  await page.reload();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

  await page.getByRole("button", { name: "Log out" }).click();
  await expect(logInHeading(page)).toBeVisible();
  expect(errors).toEqual([]);
});

test("a wrong password is explained", async ({ page }) => {
  const { world } = await serveApp(page);
  world.signedIn = null;
  await page.goto("./login");
  await submitLogin(page, "wrong");
  await expect(page.getByRole("alert")).toHaveText("Wrong email or password.");
});

test("Google gets the page to come back to, and a refused account is explained", async ({
  page,
}) => {
  const { world } = await serveApp(page);
  world.signedIn = null;
  // Stands in for Google, which refuses the account.
  await page.route("**/api/auth/sign-in/social", (route) =>
    route.fulfill({ json: { url: "/login?error=account_not_allowed" } }),
  );
  await page.goto("./settings");
  const asked = page.waitForRequest("**/api/auth/sign-in/social");
  await page.getByRole("button", { name: "Continue with Google" }).click();
  expect((await asked).postDataJSON()).toEqual({
    provider: "google",
    callbackURL: "/settings",
    errorCallbackURL: "/login",
  });
  await expect(page.getByRole("alert")).toHaveText(
    "This Google account does not have access. Try another one.",
  );
});

test("someone signed in skips the login page", async ({ page }) => {
  await serveApp(page);
  await page.goto("./login");
  await expect(heading(page)).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});
