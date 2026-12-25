import AxeBuilder from "@axe-core/playwright";
import { type Page, expect, test } from "@playwright/test";
import { TEST_USER, serveApi } from "./api.ts";
import { applySiteHeaders, collectErrors, heading } from "./page.ts";

const logInLink = (page: Page) => page.getByRole("link", { name: "Log in" });
const logOutButton = (page: Page) => page.getByRole("button", { name: "Log out" });

const submitLogin = async (page: Page, password: string) => {
  await page.getByLabel("Email").fill(TEST_USER.email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
};

test.beforeEach(async ({ page }) => {
  await applySiteHeaders(page);
  await serveApi(page);
});

test("log in, land on the home page, survive a reload, and log out", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("./");
  await logInLink(page).click();
  await expect(page).toHaveURL(/\/login$/);

  await submitLogin(page, TEST_USER.password);
  await expect(heading(page)).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await expect(logOutButton(page)).toBeVisible();
  await expect(logInLink(page)).toHaveCount(0);

  await page.reload();
  await expect(logOutButton(page)).toBeVisible();

  await logOutButton(page).click();
  await expect(logInLink(page)).toBeVisible();
  await expect(logOutButton(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a wrong password is explained, and the login page passes axe", async ({ page }) => {
  await page.goto("./login");
  await submitLogin(page, "wrong");
  await expect(page.getByRole("alert")).toHaveText("Wrong email or password.");
  await expect(page).toHaveURL(/\/login$/);
  const scan = await new AxeBuilder({ page }).analyze();
  expect(scan.violations.map(({ id }) => id)).toEqual([]);
});
