import { expect, test } from "@playwright/test";
import { cleanupAccounts, signUpViaApi } from "./helpers";

/* The strategy builder end to end: describe, check, test, save, deploy on paper, stop. */

test.describe.configure({ mode: "serial" });
test.beforeEach(async ({ page }) => { await signUpViaApi(page, "strategy"); });
test.afterEach(async ({ request }) => { await cleanupAccounts(request); });

test("a described strategy is drafted, tested, saved, deployed on paper and stopped", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/strategies/new");
  await expect(page.getByRole("heading", { name: /Strategy builder/ })).toBeVisible();
  await page.getByLabel(/Describe your strategy/).fill(
    "Buy RELIANCE, INFY and TCS when RSI is below 40 and the price is above the 50-day average. Sell when RSI goes above 60, stop loss 6%, or after 15 days.");
  await page.getByRole("button", { name: /Draft the rules/ }).click();

  // The rules come back in plain English, editable, and the test runs.
  await expect(page.getByText(/^Buy when /).first()).toBeVisible({ timeout: 45_000 });
  await expect(page.getByLabel("Strategy name")).toBeVisible();
  await expect(page.getByText("Held equally").first()).toBeVisible({ timeout: 45_000 });
  await expect(page.getByText(/next session's open/).first()).toBeVisible();

  await page.getByRole("button", { name: "Save strategy" }).click();
  await page.waitForURL(/\/strategies\/\d+$/, { timeout: 20_000 });
  await expect(page.getByText("Saved in My strategies")).toBeVisible();

  await page.getByRole("button", { name: /Deploy on paper/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Paper trading")).toBeVisible({ timeout: 20_000 });
  await dialog.getByRole("button", { name: /Confirm and deploy on paper/ }).click();
  await expect(page.getByRole("heading", { name: /running on paper/i })).toBeVisible({ timeout: 20_000 });

  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Stop and sell" }).click();
  await expect(page.getByRole("heading", { name: /stopped on paper/i })).toBeVisible({ timeout: 20_000 });

  await page.goto("/strategies");
  await expect(page.getByRole("link", { name: /RSI|RELIANCE|Buy/ }).first()).toBeVisible();
});

test("an access token for AI assistants is shown once and can be revoked", async ({ page }) => {
  await page.goto("/settings/ai-assistants");
  await page.getByRole("button", { name: "Create token" }).click();
  await expect(page.getByText(/^wos_/).first()).toBeVisible();
  await expect(page.getByText(/mcpServers/)).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Revoke" }).first().click();
  await expect(page.getByText("None yet.")).toBeVisible();
});
