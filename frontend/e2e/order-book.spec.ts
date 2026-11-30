import { expect, test } from "@playwright/test";
import { API, cleanupAccounts, signUpViaApi } from "./helpers";

/* The paper order book: a stop-loss order, its timeline, modifying it, cancelling, and the ticket's new order types. */

test.afterEach(async ({ request }) => { await cleanupAccounts(request); });

test("stop-loss orders can be placed, modified, traced and cancelled", async ({ page }) => {
  const { token } = await signUpViaApi(page, "orders");
  const h = { Authorization: `Bearer ${token}` };
  const quote = await (await page.request.get(`${API}/api/v1/markets/quote/RELIANCE`, { headers: h })).json();
  test.skip(!quote.ltp, "No live price for RELIANCE right now");
  await page.request.post(`${API}/api/v1/paper/orders`, { headers: h, data: { instrument: "equity", symbol: "RELIANCE", side: "buy", quantity: 5, product: "delivery" } });
  const stop = await (await page.request.post(`${API}/api/v1/paper/orders`, { headers: h, data: {
    instrument: "equity", symbol: "RELIANCE", side: "sell", quantity: 5, product: "delivery",
    order_type: "sl-m", trigger_price: Math.round(quote.ltp * 0.9) } })).json();
  expect(stop.status).toBe("open");

  await page.goto("/portfolio?view=orders");
  await expect(page.getByText("SL-M")).toBeVisible();
  await page.getByRole("button", { name: `Timeline of order ${stop.id}` }).click();
  await expect(page.getByText(/Waiting for the price to fall to/)).toBeVisible();

  await page.getByRole("button", { name: "Modify" }).click();
  await page.getByLabel("New trigger price").fill(String(Math.round(quote.ltp * 0.85)));
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText(num(Math.round(quote.ltp * 0.85))).first()).toBeVisible();

  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: /^All/ }).click();
  await expect(page.getByText("cancelled").first()).toBeVisible();
  await page.getByRole("tab", { name: /Trades/ }).click();
  await expect(page.getByText("Bought")).toBeVisible();
});

test("the ticket offers stop-loss types and shows why depth needs a broker", async ({ page }) => {
  await signUpViaApi(page, "ticket");
  await page.goto("/chart?symbol=RELIANCE");
  await page.getByRole("button", { name: "Buy", exact: true }).first().click();
  await page.getByLabel("Order type").selectOption("sl-m");
  await expect(page.getByLabel("Trigger price")).toBeVisible();
  await page.getByRole("button", { name: "Market depth" }).click();
  await expect(page.getByText(/Connect Upstox/).first()).toBeVisible();
});

test("the order book opens from everywhere and never hides an order", async ({ page }) => {
  const { token } = await signUpViaApi(page, "obnav");
  const placed = await page.request.post(`${API}/api/v1/paper/orders`, { headers: { Authorization: `Bearer ${token}` }, data: {
    instrument: "equity", symbol: "RELIANCE", side: "buy", quantity: 2, product: "delivery", order_type: "limit", limit_price: 100 } });
  expect(placed.ok()).toBeTruthy();
  const orders = page.getByRole("tab", { name: /^Orders/ });

  // Already on the portfolio page: the rail link must still switch to the order book.
  await page.goto("/portfolio");
  await expect(page.getByRole("tab", { name: /^Holdings/ })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "Trade", exact: true }).hover();
  await page.getByRole("link", { name: /Order book/ }).click();
  await expect(orders).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("cell", { name: "RELIANCE" })).toBeVisible();

  // Switching segment keeps the book open, with every order still in it.
  await page.getByRole("tab", { name: "F&O" }).click();
  await expect(orders).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("cell", { name: "RELIANCE" })).toBeVisible();

  await page.goto("/home");
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByLabel("Search pages and stocks, or ask the AI", { exact: true }).fill("order book");
  await page.getByRole("option", { name: /Order book/ }).first().click();
  await expect(orders).toHaveAttribute("aria-selected", "true");

  await page.goto("/chart?symbol=RELIANCE");
  await page.getByRole("link", { name: "Orders", exact: true }).click();
  await expect(orders).toHaveAttribute("aria-selected", "true");
});

test("a failed load says so instead of showing an empty book", async ({ page }) => {
  await signUpViaApi(page, "obfail");
  await page.route("**/api/v1/paper/orders", (r) => r.fulfill({ status: 500, json: { detail: "The server is unavailable." } }));
  await page.goto("/portfolio?view=orders");
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(page.getByText("No orders yet.")).toHaveCount(0);
});

function num(v: number) {
  return v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
