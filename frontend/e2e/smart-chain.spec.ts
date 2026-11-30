import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { cleanupAccounts, signUpViaApi } from "./helpers";

/* The smart chain on a synthetic captured chain (no Upstox in tests): badges, filters, views, tabs. */

const CHAIN = JSON.parse(readFileSync(join(__dirname, "fixtures", "smart-chain.json"), "utf8"));

test.beforeEach(async ({ page }) => {
  await signUpViaApi(page, "chain");
  await page.route("**/api/v1/options/chain/**", (route) => route.fulfill({ json: CHAIN }));
  await page.route("**/api/v1/tools/strategy/wizard**", (route) => route.fulfill({ json: {
    underlying: "NIFTY", expiry: CHAIN.expiry, spot: CHAIN.spot, lot_size: 75, strategy: "Iron condor", view: "neutral",
    legs: [{ option_type: "CE", strike: 26100, action: "sell", lots: 1, premium: 40 }, { option_type: "CE", strike: 26300, action: "buy", lots: 1, premium: 12 },
           { option_type: "PE", strike: 25700, action: "sell", lots: 1, premium: 38 }, { option_type: "PE", strike: 25500, action: "buy", lots: 1, premium: 11 }],
    net_premium: 55, net_premium_type: "credit", max_profit: 4125, max_loss: 10875, breakevens: [25645, 26155],
    curve: [{ spot: 25400, expiry: -10875, today: -9000 }, { spot: 25900, expiry: 4125, today: 2000 }, { spot: 26400, expiry: -10875, today: -9000 }],
    method: "test" } }));
});
test.afterEach(async ({ request }) => { await cleanupAccounts(request); });

test("the smart chain shows signals, filters strikes and keeps a saved view", async ({ page }) => {
  await page.goto("/market/option-chain");
  await expect(page.getByRole("heading", { name: /Smart chain/ })).toBeVisible();
  await expect(page.getByText(/not live/)).toBeVisible();
  await expect(page.getByText("Short gamma")).toBeVisible();
  await expect(page.getByText("Net GEX").first()).toBeVisible();

  const rows = page.locator("tbody tr");
  const all = await rows.count();
  await page.getByRole("button", { name: /Max pain/ }).click();             // only the max-pain strike (plus the money)
  await expect.poll(() => rows.count()).toBeLessThan(all);
  await page.getByRole("button", { name: /Max pain/ }).click();
  await expect.poll(() => rows.count()).toBe(all);

  await page.getByLabel("Greeks").check();
  await expect(page.getByRole("columnheader", { name: "Δ" }).first()).toBeVisible();

  page.once("dialog", (d) => d.accept("My gamma view"));
  await page.getByRole("button", { name: "Save view" }).click();
  await page.reload();
  await expect(page.getByLabel("View")).toHaveValue("My gamma view");
  await expect(page.getByRole("columnheader", { name: "Δ" }).first()).toBeVisible();
});

test("charts, setups and the AI explain open", async ({ page }) => {
  await page.goto("/market/option-chain");
  await page.getByRole("tab", { name: "Charts" }).click();
  await expect(page.getByText("Estimated dealer gamma by strike")).toBeVisible();
  await page.getByRole("tab", { name: "Setups" }).click();
  await expect(page.getByText("Iron condor").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Paper trade all legs" }).first()).toBeDisabled();   // snapshot: no live prices
  await page.getByRole("button", { name: "Explain this chain" }).click();
  await expect(page.getByRole("dialog", { name: "AI assistant" })).toBeVisible();
});
