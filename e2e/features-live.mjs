/**
 * Live stack E2E: Smart Size Finder, Order Tracking, Live Support, Admin Support.
 * Requires Vite on E2E_BASE_URL (default http://shoes.localhost:5173) proxying to Express + Postgres.
 * Uses real Clerk (development) and real API — does not mock /api.
 */
import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { randomBytes, createHash } from "node:crypto";
import { createRequire } from "node:module";
import { clerkSetup, setupClerkTestingToken } from "@clerk/testing/playwright";
import { DEFAULT_E2E_FRONTEND, assertLocalE2eBase } from "./local-dev-host.mjs";

const require = createRequire(import.meta.url);
const dotenv = require("../backend/node_modules/dotenv");
const { Pool } = require("../backend/node_modules/pg");

const frontendEnv = dotenv.parse(fs.readFileSync(new URL("../frontend/.env.local", import.meta.url)));
const backendEnv = dotenv.parse(fs.readFileSync(new URL("../backend/.env", import.meta.url)));

assert.ok(frontendEnv.VITE_CLERK_PUBLISHABLE_KEY?.startsWith("pk_test_"), "Clerk test publishable key required");
process.env.VITE_CLERK_PUBLISHABLE_KEY = frontendEnv.VITE_CLERK_PUBLISHABLE_KEY;
process.env.CLERK_SECRET_KEY = backendEnv.CLERK_SECRET_KEY;
assert.ok(process.env.CLERK_SECRET_KEY?.startsWith("sk_test_"), "CLERK_SECRET_KEY in backend/.env");

await clerkSetup({
  publishableKey: frontendEnv.VITE_CLERK_PUBLISHABLE_KEY,
  secretKey: process.env.CLERK_SECRET_KEY,
  debug: false,
});

const BASE = process.env.E2E_BASE_URL || DEFAULT_E2E_FRONTEND;
const API = process.env.E2E_API_URL || "http://127.0.0.1:5000/api";
assertLocalE2eBase(BASE);

const output = new URL("./test-results/", import.meta.url);
fs.mkdirSync(output, { recursive: true });

const email = `shoes-live-${Date.now()}+clerk_test@example.com`;
const password = `E2e-${randomBytes(18).toString("base64url")}`;

const results = [];
let page;
let orderId = "";
let guestThreadId = null;

async function step(name, fn) {
  try {
    await fn();
    results.push({ name, passed: true });
    console.log(`PASS ${name}`);
  } catch (err) {
    results.push({ name, passed: false, error: err.message });
    console.log(`FAIL ${name}: ${err.message}`);
    if (page) {
      await page
        .screenshot({ path: fileURLToPath(new URL(`features-fail-${name.replace(/\W+/g, "-")}.png`, output)) })
        .catch(() => {});
    }
    throw err;
  }
}

async function freshContext(browser, { blockSocket = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await setupClerkTestingToken({ context });
  if (blockSocket) {
    await context.route(/\/socket\.io\//, (route) => route.abort());
    await context.routeWebSocket(/\/socket\.io\//, (ws) => ws.close());
  }
  const p = await context.newPage();
  p.setDefaultTimeout(30000);
  return { context, page: p };
}

async function clerkReady(p, path) {
  await p.goto(BASE + path);
  await p.locator(".custom-auth .auth-submit:not([disabled])").waitFor();
}

async function clerkSubmit(p) {
  await p.locator(".custom-auth .auth-submit").click();
}

async function clerkVerifyIfNeeded(p) {
  const otp = p.getByLabel("Verification code", { exact: true });
  await Promise.race([p.waitForURL("**/account"), otp.waitFor({ timeout: 8000 }).catch(() => {})]);
  if (!/\/account/.test(p.url())) {
    await otp.fill("424242");
    await clerkSubmit(p);
    await p.waitForURL("**/account", { timeout: 20000 });
  }
}

async function clerkRegister(p) {
  await clerkReady(p, "/register");
  await p.getByLabel("Email address", { exact: true }).fill(email);
  await p.getByLabel("Password", { exact: true }).fill(password);
  await p.getByLabel("Confirm password", { exact: true }).fill(password);
  await clerkSubmit(p);
  await p.getByRole("heading", { name: "Check your inbox", exact: true }).waitFor({ timeout: 15000 });
  await p.getByLabel("Verification code", { exact: true }).fill("424242");
  await clerkSubmit(p);
  await p.waitForURL("**/account", { timeout: 25000 });
  await p.waitForFunction(() => Boolean(window.Clerk?.session?.getToken), undefined, { timeout: 25000 });
}

async function getClerkApiToken(p) {
  return p.evaluate(async () => {
    const fn = window.Clerk?.session?.getToken;
    return fn ? fn() : null;
  });
}

async function setAdminRole(userEmail) {
  const dbUrl = backendEnv.DATABASE_URL;
  assert.ok(dbUrl, "DATABASE_URL required to promote E2E admin");
  const u = new URL(dbUrl);
  const allowRemote =
    process.env.E2E_ALLOW_REMOTE_DB === "true" || /\.neon\.tech$/i.test(u.hostname) || u.hostname.includes("pooler");
  if (!["127.0.0.1", "localhost"].includes(u.hostname) && !allowRemote) {
    throw new Error("Refusing DB role change on non-local host (set E2E_ALLOW_REMOTE_DB=true)");
  }
  const pool = new Pool({ connectionString: dbUrl });
  try {
    const res = await pool.query(
      `UPDATE shoes_users SET role = 'admin' WHERE lower(email) = lower($1) RETURNING id`,
      [userEmail]
    );
    assert.ok(res.rowCount, "Clerk user row not found in shoes_users — wait for sync or sign in once");
  } finally {
    await pool.end();
  }
}

async function clearAdminRole(userEmail) {
  if (process.env.E2E_KEEP_ADMIN === "true") return;
  const dbUrl = backendEnv.DATABASE_URL;
  if (!dbUrl) return;
  const pool = new Pool({ connectionString: dbUrl });
  try {
    await pool.query(`UPDATE shoes_users SET role = 'customer' WHERE lower(email) = lower($1)`, [userEmail]);
  } finally {
    await pool.end();
  }
}

const browser = await chromium.launch({ channel: process.env.E2E_BROWSER_CHANNEL || "msedge" });

try {
  await step("stack health: frontend, backend, migrations", async () => {
    const fe = await fetch(BASE);
    assert.equal(fe.status, 200);
    const be = await fetch(`${API}/health`);
    assert.equal(be.status, 200);
    const body = await be.json();
    assert.equal(body.success, true);
    assert.equal(body.database, "ok");
    assert.equal(body.pendingMigrations, 0);
  });

  let guestCtx;
  await step("Smart Size Finder (guest): chart + recommendation", async () => {
    ({ context: guestCtx, page } = await freshContext(browser));
    await page.goto(`${BASE}/product/1`);
    await page.getByRole("heading", { level: 1 }).waitFor();
    await page.getByRole("button", { name: "Size guide" }).click();
    await page.getByRole("heading", { name: "Find your fit" }).waitFor();
    await page.locator(".commerce-dialog input[type='number']").fill("26.5");
    await page.getByText(/Suggested/i).waitFor({ timeout: 10000 });
    await page.getByRole("button", { name: "Select size" }).click();
    await page.waitForTimeout(300);
    assert.ok(await page.locator(".shoe-size-btn.active").count(), "size selected from guide");
  });
  await guestCtx.close();

  let customerCtx;
  await step("Clerk authentication + session", async () => {
    ({ context: customerCtx, page } = await freshContext(browser));
    await clerkRegister(page);
    await page.reload();
    await page.goto(`${BASE}/account`);
    await page.waitForURL("**/account");
    await page.waitForFunction(() => Boolean(window.Clerk?.session?.getToken), undefined, { timeout: 25000 });
    const token = await getClerkApiToken(page);
    assert.ok(token, "Clerk session token available for API");
    const me = await fetch(`${API}/me`, { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json());
    assert.equal(me.success, true);
    assert.match(String(me.user?.email || ""), /clerk_test@example\.com$/i);
  });

  await step("Smart Size Finder: save preferred size persists in account", async () => {
    await page.goto(`${BASE}/product/1`);
    await page.getByRole("button", { name: "Size guide" }).click();
    await page.locator(".commerce-dialog input[type='number']").fill("27");
    await page.getByText(/Suggested/i).waitFor();
    await page.getByRole("button", { name: "Save preferred size" }).click();
    await page.getByText(/Preferred size saved/i).waitFor();
    await page.getByRole("button", { name: "Close size guide", exact: true }).click();
    await page.goto(`${BASE}/account#smart-preferences`);
    await page.getByText(/Preferred sizes/i).waitFor();
    const text = await page.locator("#smart-preferences").innerText();
    assert.match(text, /EU\s+\d+/i);

    const token = await getClerkApiToken(page);
    assert.ok(token);
    const sizes = await fetch(`${API}/me/sizes`, { headers: { Authorization: `Bearer ${token}` } }).then((r) =>
      r.json()
    );
    assert.ok(sizes.success);
    assert.ok(sizes.preferences?.length >= 1, "size preference missing in database");
  });

  await step("SHOES Live Support (guest): thread + message history", async () => {
    const { context, page: guest } = await freshContext(browser);
    await guest.goto(BASE);
    await guest.getByRole("button", { name: /Live support/i }).click();
    await guest.getByRole("dialog", { name: /SHOES live support/i }).waitFor();
    await guest.locator('input[autocomplete="name"]').fill("E2E Guest");
    await guest.locator('input[autocomplete="email"]').fill(`guest-${Date.now()}@example.test`);
    await guest.getByRole("button", { name: "Start chat" }).click();
    await guest.getByPlaceholder("Type your message…").waitFor();
    await guest.getByPlaceholder("Type your message…").fill("Size question from E2E guest");
    await guest.getByRole("button", { name: "Send" }).click();
    await guest.getByText("Size question from E2E guest").waitFor();
    const guestStore = await guest.evaluate(() => {
      try {
        return JSON.parse(localStorage.getItem("shoes-support-thread") || "null");
      } catch {
        return null;
      }
    });
    assert.ok(guestStore?.id && guestStore?.guestToken, "guest thread + token not stored");
    guestThreadId = guestStore;
    await context.close();
  });

  await step("Guest demo checkout for tracking", async () => {
    await page.goto(`${BASE}/product/2`);
    await page.locator(".shoe-size-grid button", { hasText: "42" }).click();
    await page.locator(".shoe-actions .shoe-cart-btn").click();
    await page.getByTestId("cart-line").first().waitFor({ timeout: 8000 });
    await page.goto(`${BASE}/checkout`);
    await page.getByTestId("checkout-total").waitFor();
    const emailField = page.locator('input[name="email"]');
    let mail = await emailField.inputValue();
    if (!mail) await emailField.fill(email);
    mail = await emailField.inputValue();
    assert.ok(mail, "checkout email required");
    await page.locator('input[name="name"]').fill("E2E Live Tester");
    await page.locator('input[name="phone"]').fill("+380501234567");
    await page.locator('input[name="street"]').fill("1 Test St");
    await page.locator('select[name="country"]').selectOption("UA");
    await page.locator('input[name="city"]').fill("Kyiv");
    await page.locator('input[name="postalCode"]').fill("01001");
    await page.getByTestId("checkout-continue").click();
    await page.waitForURL(/\/checkout\/payment/, { timeout: 15000 });
    await page.getByTestId("payment-pay").click();
    await page.waitForURL(/\/success/, { timeout: 30000 });
    orderId = (await page.getByTestId("order-number").innerText()).trim();
    assert.ok(orderId.length > 6);
  });

  await step("Live Order Tracking: timeline + Socket.IO live mode", async () => {
    await page.goto(`${BASE}/orders/${orderId}/tracking`);
    await page.getByRole("heading", { level: 1 }).waitFor();
    await page.locator(".tracking-timeline .tracking-step").first().waitFor();
    const liveText = page.locator(".tracking-live");
    await Promise.race([
      liveText.filter({ hasText: "Live updates" }).waitFor({ timeout: 12000 }),
      liveText.filter({ hasText: "Polling updates" }).waitFor({ timeout: 12000 }),
    ]);
    const token = await getClerkApiToken(page);
    const tr = await fetch(`${API}/orders/${encodeURIComponent(orderId)}/tracking`, {
      headers: { Authorization: `Bearer ${token}` },
    }).then((r) => r.json());
    assert.ok(tr.tracking?.events?.length >= 1);
    assert.equal(tr.tracking.orderId, orderId);
  });

  await step("Vercel polling fallback when Socket.IO is blocked", async () => {
    const { context, page: pollPage } = await freshContext(browser, { blockSocket: true });
    await clerkReady(pollPage, "/login");
    await pollPage.getByLabel("Email address", { exact: true }).fill(email);
    await pollPage.getByLabel("Password", { exact: true }).fill(password);
    await clerkSubmit(pollPage);
    await clerkVerifyIfNeeded(pollPage);
    await pollPage.goto(`${BASE}/orders/${orderId}/tracking`);
    await pollPage.locator(".tracking-timeline").waitFor();
    await pollPage.waitForTimeout(2000);
    const trackingLive = await pollPage.locator(".tracking-live").innerText();
    assert.match(
      trackingLive,
      /Polling updates|Live updates/i,
      `expected polling fallback label, got: ${trackingLive}`
    );
    assert.match(trackingLive, /Polling updates/i, "Socket.IO should fall back to polling when blocked");
    await context.close();
  });

  await step("Resend notification path (config + fulfillment accepts)", async () => {
    const config = await fetch(`${API}/config`).then((r) => r.json());
    const resendConfigured = Boolean(config.features?.orderClaims);
    console.log(`  Resend configured: ${resendConfigured}`);
    await setAdminRole(email);
    await page.goto(`${BASE}/admin`);
    await page.waitForURL(/\/admin/, { timeout: 15000 });
    await page.getByRole("button", { name: "Tracking", exact: true }).click();
    await page.getByRole("heading", { name: "Order tracking" }).waitFor();
    const trackingForm = page.locator("section.admin-panel.commerce-panel form");
    await trackingForm.locator("select").first().selectOption(orderId);
    await trackingForm.locator("select").nth(1).selectOption("processing");
    await page.locator('input[maxlength="500"]').fill("E2E warehouse pick");
    await page.getByRole("button", { name: "Update fulfillment" }).click();
    await page.getByText(/Fulfillment status updated/i).waitFor({ timeout: 15000 });
    const token = await getClerkApiToken(page);
    const tr = await fetch(`${API}/orders/${encodeURIComponent(orderId)}/tracking`, {
      headers: { Authorization: `Bearer ${token}` },
    }).then((r) => r.json());
    assert.equal(tr.tracking.fulfillmentStatus, "processing");
    if (resendConfigured) {
      console.log("  PASS Resend integration enabled (email send attempted server-side)");
    } else {
      console.log("  SKIP Resend not configured (RESEND_API_KEY / EMAIL_FROM) — server still transitions");
    }
  });

  await step("Admin Support Dashboard: reply to guest chat", async () => {
    await page.getByRole("button", { name: "Support", exact: true }).click();
    await page.getByRole("heading", { name: "Live support" }).waitFor();
    await page.locator(".support-admin .support-status").filter({ hasText: /online/i }).waitFor({ timeout: 10000 });
    await page.getByRole("button", { name: /E2E Guest|guest/i }).first().click();
    await page.getByPlaceholder("Reply to customer…").fill("Thanks — EU sizes run true to the chart.");
    await page.getByRole("button", { name: "Send reply" }).click();
    await page.getByText("Thanks — EU sizes").waitFor();

    const { context, page: guest } = await freshContext(browser);
    assert.ok(guestThreadId?.id);
    await guest.goto(BASE);
    await guest.evaluate(
      (data) => localStorage.setItem("shoes-support-thread", JSON.stringify(data)),
      guestThreadId
    );
    await guest.reload();
    await guest.getByRole("button", { name: /Live support/i }).click();
    await guest.getByText("Thanks — EU sizes", { timeout: 25000 }).waitFor();
    await context.close();
  });

  await step("Tracking refresh shows admin status (database persistence)", async () => {
    await page.goto(`${BASE}/orders/${orderId}/tracking`);
    await page.getByText(/processing/i).first().waitFor();
    await page.getByRole("button", { name: "Refresh" }).click();
    await page.getByText("E2E warehouse pick").first().waitFor({ timeout: 10000 });
  });
} catch (err) {
  console.error(err?.stack || err?.message || err);
  process.exitCode = 1;
} finally {
  await clearAdminRole(email).catch(() => {});
  fs.writeFileSync(
    fileURLToPath(new URL("features-live-results.json", output)),
    JSON.stringify({ email, orderId, guestThreadId, results }, null, 2)
  );
  await browser.close();
  const failed = results.filter((r) => !r.passed);
  console.log(`\n${results.length - failed.length}/${results.length} feature steps passed`);
  if (failed.length) process.exit(1);
}