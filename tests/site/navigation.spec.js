const { test, expect } = require("@playwright/test");
const { getEnvironment } = require("../config/environment");
const { gotoSite } = require("../utils/site-helpers");

test.describe("[Site] Production www navigation", () => {
  test("homepage loads with primary hero and demo section", async ({ page }) => {
    const env = getEnvironment();
    await gotoSite(page, env.siteUrl);
    await expect(page).toHaveTitle(/Shunya Labs/i);
    await expect(
      page.getByRole("heading", {
        name: /understands what was actually said|Information Paradox/i,
      }),
    ).toBeVisible({ timeout: process.env.CI ? 60_000 : 30_000 });
    await expect(page.getByRole("heading", { name: /Ask it something\.?/i })).toBeVisible({
      timeout: process.env.CI ? 90_000 : 60_000,
    });
  });

  test("docs and playground entry pages load", async ({ page }) => {
    const env = getEnvironment();
    await gotoSite(page, env.docsUrl);
    await expect(page).toHaveURL(/\/docs/);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 30_000 });

    await gotoSite(page, env.playgroundUrl);
    await expect(page).toHaveURL(/\/playground|sign-in.*playground/i, { timeout: 30_000 });
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 30_000 });
  });
});
