/**
 * Warehouse, recommendations, security, gift cards (localhost).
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
page.setDefaultTimeout(20000);

const email = `platform+${Date.now()}@example.com`;
const password = "Sneaker!2345";

await step("Home shows recommended row", async () => {
  await page.goto(`${BASE}/`);
  await page.locator(".reco-row").first().waitFor({ timeout: 15000 });
});

await step("Register and buy demo gift card", async () => {
  await page.goto(`${BASE}/register?method=firebase`);
  await page.locator("#auth-name").waitFor({ timeout: 30000 });
  await page.locator("#auth-name").fill("Platform Tester");
  await page.locator("#auth-email").fill(email);
  await page.locator("#auth-password").fill(password);
  await page.locator("#auth-confirm").fill(password);
  await page.locator(".auth-submit").click();
  await page.waitForURL((u) => !/\/register/.test(u.pathname), { timeout: 25000 });
  await page.goto(`${BASE}/account#gift-cards`);
  await page.locator(".gift-amount-btn").first().click();
  await page.getByTestId("gift-fresh-code").waitFor({ timeout: 15000 });
});

await step("Product page records view and similar row", async () => {
  await page.goto(`${BASE}/product/2`);
  await page.locator(".reco-row").first().waitFor({ timeout: 25000 });
});

await page.close();
await browser.close();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) process.exit(1);