// SHOES end-to-end smoke test (Playwright library, no test runner).
// Requires: frontend served at E2E_BASE_URL (default http://shoes.localhost:5173) whose /api proxies
// to a LOCAL backend wired to a LOCAL Postgres and the Firebase Auth emulator. Never point at production.
import { chromium, firefox, webkit } from "playwright";
import fs from "node:fs";

import { DEFAULT_E2E_FRONTEND, assertLocalE2eBase } from "./local-dev-host.mjs";

const BASE = process.env.E2E_BASE_URL || DEFAULT_E2E_FRONTEND;
const SHOTS = process.env.E2E_SHOTS_DIR || "/workspace/shots";
assertLocalE2eBase(BASE);
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
const consoleErrors = [];
async function step(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS ${name}`);
  } catch (err) {
    results.push({ name, ok: false, error: err.message.split("\n")[0] });
    await page.screenshot({ path: `${SHOTS}/shoes-e2e-fail-${name.replace(/\W+/g, "-")}.png` }).catch(() => {});
    console.log(`   at ${page.url()}`);
    console.log(`FAIL ${name}: ${err.message.split("\n")[0]}`);
  }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

const browsers = { chromium, firefox, webkit };
const browserName = process.env.E2E_BROWSER || "chromium";
const browserType = browsers[browserName];
if (!browserType) throw new Error(`Unknown E2E_BROWSER ${browserName}`);
const browser = await browserType.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await context.newPage();
page.setDefaultTimeout(10000);
page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(`${page.url()} :: ${m.text()}`); });
page.on("pageerror", (e) => consoleErrors.push(`${page.url()} :: pageerror ${e.message}`));

const email = `e2e+${Date.now()}@example.com`;
const password = "Sneaker!2345";
let guestOrderId = "";
let userOrderId = "";

async function fillCheckout(p, { name = "E2E Tester", mail } = {}) {
  await p.locator('input[name="name"]').fill(name);
  if (mail && !(await p.locator('input[name="email"]').getAttribute("readonly"))) await p.locator('input[name="email"]').fill(mail);
  await p.locator('input[name="phone"]').fill("+380501234567");
  await p.locator('input[name="street"]').fill("1 Khreshchatyk St");
  await p.locator('select[name="country"]').selectOption("UA");
  await p.locator('input[name="city"]').fill("Kyiv");
  await p.locator('input[name="postalCode"]').fill("01001");
}

async function payOnPaymentPage(p, { declineFirst = false, wallet = "card" } = {}) {
  await p.getByTestId("checkout-continue").click();
  await p.waitForURL(/\/checkout\/payment/, { timeout: 15000 });
  await p.getByText(/Demo store|Demo payment/i).first().waitFor();
  if (declineFirst) {
    await p.getByTestId("demo-card-number").fill("4000000000000002");
    await p.getByTestId("payment-pay").click();
    const alert = p.getByRole("alert");
    await alert.waitFor({ timeout: 5000 });
    assert(/declined/i.test(await alert.innerText()), "decline not shown");
    assert(/\/checkout\/payment/.test(p.url()), "left payment after decline");
    await p.getByTestId("demo-card-number").fill("4242424242424242");
  }
  if (wallet !== "card") {
    await p.getByTestId(`demo-wallet-${wallet}`).click();
  }
  await p.getByTestId("payment-pay").click();
  await p.waitForURL(/\/success/, { timeout: 30000 });
}

await step("daily sneaker rotation API", async () => {
  await page.goto(BASE + "/");
  const body = await page.evaluate(async () => {
    const res = await fetch("/api/catalog/daily-rotation");
    if (!res.ok) throw new Error(`rotation API ${res.status}`);
    return res.json();
  });
  assert(body.rotation?.heroProductId, "missing hero rotation");
  assert(body.rotation.promoSlides?.length === 6, `expected 6 promo slides, got ${body.rotation.promoSlides?.length}`);
});

await step("homepage premium promo carousel", async () => {
  await page.goto(BASE + "/");
  await page.waitForLoadState("domcontentloaded");
  const carousel = page.getByTestId("promo-carousel");
  await carousel.waitFor({ timeout: 12000 });
  await carousel.getByRole("heading", { name: /Find your style/i }).waitFor();
  await carousel.getByText(/Step into the future/i).waitFor();
  await carousel.getByTestId("promo-carousel-next").click();
  await carousel.getByText(/Beyond comfort/i).waitFor({ timeout: 8000 });
  await carousel.getByRole("link", { name: /Discover more/i }).first().click();
  await page.waitForURL(/\/product\/\d+/, { timeout: 10000 });
  assert(/\/product\//.test(page.url()), "promo CTA should open a product page");
});

await step("home renders catalog", async () => {
  await page.goto(BASE + "/");
  await page.getByTestId("product-card").first().waitFor({ timeout: 15000 });
  assert((await page.getByTestId("product-card").count()) > 3, "too few product cards");
});

await step("search suggestions", async () => {
  await page.goto(BASE + "/shop?focus=search");
  const box = page.getByRole("combobox").first();
  await box.fill("air");
  await page.getByRole("option").first().waitFor({ timeout: 5000 });
});

await step("product page + add to cart", async () => {
  await page.goto(BASE + "/product/1");
  await page.getByRole("heading", { level: 1 }).waitFor();
  await page.getByTestId("stock").waitFor();
  await page.locator(".shoe-size-grid button", { hasText: "42" }).click();
  await page.locator(".shoe-actions .shoe-cart-btn").click();
  await page.getByTestId("cart-line").first().waitFor({ timeout: 5000 });
});

await step("cart promo SHOES10 applies", async () => {
  const before = await page.getByTestId("cart-total").innerText();
  await page.locator("#promo-code").fill("SHOES10");
  await page.locator("#promo-code").press("Enter");
  await page.waitForTimeout(500);
  const after = await page.getByTestId("cart-total").innerText();
  assert(before !== after, `total unchanged (${before})`);
});

await step("checkout validation blocks empty form", async () => {
  await page.goto(BASE + "/checkout");
  await page.getByTestId("checkout-total").waitFor();
  await page.getByTestId("checkout-continue").click();
  await page.locator(".field-error").first().waitFor({ timeout: 3000 });
  assert(page.url().includes("/checkout"), "left checkout with invalid form");
});

await step("payment requires sign-in and keeps the cart", async () => {
  const cartBefore = await page.evaluate(() => localStorage.getItem("shoes-cart-v2") || "");
  await fillCheckout(page, { mail: "guest-e2e@example.com" });
  await page.getByTestId("checkout-continue").click();
  await page.waitForURL(/\/login/, { timeout: 15000 });
  const cartAfter = await page.evaluate(() => localStorage.getItem("shoes-cart-v2") || "");
  assert(cartBefore === cartAfter && cartAfter.length > 2, "cart was cleared before login");
  guestOrderId = "NO-GUEST-ORDER";
});

await step("registration validates password confirmation", async () => {
  await page.goto(BASE + "/register?method=firebase");
  await page.locator("#auth-name").fill("E2E Validator");
  await page.locator("#auth-email").fill(`weak-${Date.now()}@example.com`);
  await page.locator("#auth-password").fill(password);
  await page.locator("#auth-confirm").fill(`${password}!`);
  await page.locator(".auth-submit").click();
  const err = page.getByTestId("auth-error");
  await err.waitFor({ timeout: 8000 });
  assert(/do not match/i.test(await err.innerText()), "expected confirm mismatch error");
});

await step("register via Firebase emulator", async () => {
  await page.goto(BASE + "/register?method=firebase");
  await page.locator("#auth-name").fill("E2E Account");
  await page.locator("#auth-email").fill(email);
  await page.locator("#auth-password").fill(password);
  await page.locator("#auth-confirm").fill(password);
  await page.locator(".auth-submit").click();
  await page.waitForURL((u) => !/\/register/.test(u.pathname), { timeout: 15000 });
  assert(!/\/login/.test(new URL(page.url()).pathname), "registration should land signed in");
});

await step("session survives a full reload", async () => {
  await page.reload();
  await page.goto(BASE + "/account");
  await page.waitForTimeout(500);
  assert(!/\/login/.test(page.url()), "redirected to login after reload");
});

await step("favorite a product, shows on account", async () => {
  await page.goto(BASE + "/product/2");
  await page.getByRole("button", { name: "Add to favorites" }).click();
  await page.goto(BASE + "/account#favorites");
  await page.getByTestId("favorite-card").first().waitFor({ timeout: 8000 });
});

await step("signed-in demo order appears in My Orders", async () => {
  await page.goto(BASE + "/product/3");
  await page.locator(".shoe-size-grid button", { hasText: "41" }).click();
  await page.locator(".shoe-actions .shoe-buy-btn").click();
  await page.waitForURL(/\/checkout/);
  await page.getByTestId("checkout-total").waitFor();
  await fillCheckout(page);
  await payOnPaymentPage(page, { wallet: "apple" });
  userOrderId = (await page.getByTestId("order-number").innerText()).trim();
  const [dl] = await Promise.all([
    page.waitForEvent("download", { timeout: 10000 }),
    page.getByRole("button", { name: /receipt/i }).first().click(),
  ]);
  const receiptPath = await dl.path();
  assert(fs.readFileSync(receiptPath).subarray(0, 5).toString() === "%PDF-", "not a PDF");
  await page.goto(BASE + "/account#orders");
  await page.getByTestId("order-card").first().waitFor({ timeout: 10000 });
  const text = await page.locator("[data-testid=order-card]").allInnerTexts();
  assert(text.join(" ").includes(userOrderId.slice(0, 8).toUpperCase()) || text.join(" ").includes(userOrderId), "own order missing");
  assert(!text.join(" ").includes(guestOrderId), "guest order leaked into account");
});

await step("notification center bell and dropdown", async () => {
  await page.goto(BASE + "/");
  const bell = page.getByTestId("notification-bell");
  await bell.waitFor({ timeout: 10000 });
  await bell.click();
  await page.getByRole("dialog", { name: "Notifications" }).waitFor();
  await page.getByText(/Order confirmed|Payment successful|Notifications/i).first().waitFor({ timeout: 20000 });
  await page.goto(BASE + "/notifications");
  await page.getByRole("heading", { name: /Notifications/i }).waitFor();
});

await step("cancel own order", async () => {
  await page.goto(BASE + "/account#orders");
  await page.getByTestId("order-card").first().waitFor({ timeout: 10000 });
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: /cancel order/i }).first().click();
  await page.getByText(/cancelled/i).first().waitFor({ timeout: 8000 });
});

await step("logout", async () => {
  await page.goto(BASE + "/account");
  await page.getByRole("button", { name: /log ?out|sign out/i }).first().click();
  await page.waitForTimeout(800);
  await page.goto(BASE + "/account");
  await page.waitForURL(/\/login/, { timeout: 8000 });
});

await step("wrong password shows reset / Google actions", async () => {
  await page.goto(BASE + "/login?method=firebase");
  await page.locator("#auth-email").fill(email);
  await page.locator("#auth-password").fill("WrongPass!000");
  await page.locator(".auth-submit").click();
  const err = page.getByTestId("auth-error");
  await err.waitFor();
  await err.getByRole("button", { name: "Reset password" }).waitFor();
  await err.getByRole("button", { name: "Continue with Google" }).waitFor();
  await page.screenshot({ path: `${SHOTS}/shoes-auth-wrong-password-1440.png` });
});

await step("Google sign-in opens Firebase Auth emulator OAuth", async () => {
  await page.goto(BASE + "/login?method=firebase");
  const [popup] = await Promise.all([
    page.waitForEvent("popup", { timeout: 20000 }),
    page.getByRole("button", { name: "Continue with Google", exact: true }).click(),
  ]);
  await popup.waitForURL(/9099\/emulator\/auth|accounts\.google\.com/, { timeout: 20000 });
  await popup.close();
});

await step("404 page", async () => {
  await page.goto(BASE + "/definitely-missing");
  await page.getByText(/not found|404/i).first().waitFor();
});

// Responsive screenshots
const widths = [375, 390, 768, 1024, 1440, 1920, 2560, 3840];
const pages = [["home", "/"], ["product", "/product/1"], ["checkout", "/checkout"], ["login", "/login"]];
await step("responsive screenshots + no horizontal overflow", async () => {
  const overflow = [];
  for (const w of widths) {
    const ctx = await browser.newContext({ viewport: { width: w, height: 900 } });
    const p = await ctx.newPage();
    p.on("pageerror", (e) => consoleErrors.push(`${w}px pageerror ${e.message}`));
    for (const [name, path] of pages) {
      await p.goto(BASE + path, { waitUntil: "domcontentloaded" });
      await p.waitForTimeout(600);
      const sw = await p.evaluate(() => document.documentElement.scrollWidth);
      if (sw > w + 1) overflow.push(`${name}@${w}: ${sw}px`);
      await p.screenshot({ path: `${SHOTS}/shoes-${name}-${w}.png`, fullPage: name !== "home" });
    }
    await ctx.close();
  }
  assert(overflow.length === 0, `horizontal overflow: ${overflow.join(", ")}`);
});

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} e2e steps passed`);
const realErrors = consoleErrors.filter((e) => !/favicon|SHOES Firebase Auth: auth\/(wrong-password|invalid-credential)|400 \(Bad Request\)/.test(e));
console.log(`console errors: ${realErrors.length}`);
realErrors.slice(0, 20).forEach((e) => console.log("  " + e));
process.exit(failed.length ? 1 : 0);
