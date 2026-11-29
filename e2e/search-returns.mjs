/**
 * Advanced Search 2.0 + Returns E2E (localhost only).
 */
import { chromium } from "playwright";

import { DEFAULT_E2E_FRONTEND, assertLocalE2eBase } from "./local-dev-host.mjs";

const BASE = process.env.E2E_BASE_URL || DEFAULT_E2E_FRONTEND;
assertLocalE2eBase(BASE);

const results = [];
async function step(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS ${name}`);
  } catch (err) {
    results.push({ name, ok: false, error: err.message.split("\n")[0] });
    console.log(`FAIL ${name}: ${err.message.split("\n")[0]}`);
  }
}

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
page.setDefaultTimeout(15000);

const email = `search-ret+${Date.now()}@example.com`;
const password = "Sneaker!2345";

await step("Search suggest dropdown shows products", async () => {
  await page.goto(`${BASE}/shop`);
  await page.locator("#search-input").click();
  await page.locator("#search-input").fill("nike");
  await page.locator(".search-suggestions-v2 li").first().waitFor({ timeout: 12000 });
});

await step("Register and place demo order for returns", async () => {
  await page.goto(`${BASE}/register`);
  await page.locator("#auth-name").fill("Returns Tester");
  await page.locator("#auth-email").fill(email);
  await page.locator("#auth-password").fill(password);
  await page.locator("#auth-confirm").fill(password);
  await page.locator(".auth-submit").click();
  await page.waitForURL((u) => !/\/register/.test(u.pathname), { timeout: 20000 });
  await page.goto(`${BASE}/product/3`);
  await page.locator(".shoe-size-grid button", { hasText: "41" }).click();
  await page.locator(".shoe-actions .shoe-cart-btn").click();
  await page.getByTestId("cart-line").first().waitFor();
  await page.goto(`${BASE}/checkout`);
  await page.locator('input[name="phone"]').fill("+380501234567");
  await page.locator('input[name="street"]').fill("1 Test St");
  await page.locator('select[name="country"]').selectOption("UA");
  await page.locator('input[name="city"]').fill("Kyiv");
  await page.locator('input[name="postalCode"]').fill("01001");
  await page.getByTestId("checkout-continue").click();
  await page.waitForURL(/\/checkout\/payment/);
  await page.getByTestId("payment-pay").click();
  await page.waitForURL(/\/success/);
});

await step("Customer submits return request", async () => {
  await page.goto(`${BASE}/account#returns`);
  await page.locator("#returns").waitFor();
  await page.locator("#return-order option").nth(1).waitFor();
  const orderValue = await page.locator("#return-order option").nth(1).getAttribute("value");
  await page.selectOption("#return-order", orderValue);
  await page.getByTestId("return-submit").waitFor({ timeout: 10000 });
  await page.getByTestId("return-submit").click();
  await page.getByTestId("return-card").first().waitFor({ timeout: 15000 });
});

await browser.close();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} search+returns steps passed`);
if (failed.length) process.exit(1);