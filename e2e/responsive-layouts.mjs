/**
 * Responsive layout smoke — widths 320px through 3840px (localhost only).
 */
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

import { DEFAULT_E2E_FRONTEND, assertLocalE2eBase } from "./local-dev-host.mjs";

const BASE = process.env.E2E_BASE_URL || DEFAULT_E2E_FRONTEND;
assertLocalE2eBase(BASE);

const SHOTS = process.env.E2E_SHOTS_DIR || path.join(process.cwd(), "shots-responsive");
fs.mkdirSync(SHOTS, { recursive: true });

const VIEWPORTS = [
  { w: 320, h: 640 },
  { w: 375, h: 812 },
  { w: 390, h: 844 },
  { w: 768, h: 1024 },
  { w: 1024, h: 768 },
  { w: 1280, h: 800 },
  { w: 1440, h: 900 },
  { w: 1920, h: 1080 },
  { w: 2560, h: 1440 },
];

const PDP_IDS = ["8", "15"];

const PAGES = [
  { name: "home", path: "/", marker: "#main-content, .hero--premium, .hero" },
  { name: "shop", path: "/shop", marker: "#main-content, #catalog-grid, .product-grid" },
  { name: "categories", path: "/categories", marker: "#main-content" },
  { name: "about", path: "/about", marker: "main" },
  { name: "login", path: "/login", marker: "main" },
  { name: "register", path: "/register", marker: "main" },
  { name: "checkout", path: "/checkout", marker: "main" },
  { name: "account", path: "/account", marker: "main" },
  { name: "track", path: "/track", marker: "main" },
  { name: "help", path: "/help", marker: "main" },
];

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

async function waitForStorefront(page) {
  await page.locator(".app-loading").waitFor({ state: "detached", timeout: 60000 }).catch(() => {});
  await page.locator(".header .logo").waitFor({ timeout: 45000 });
  await page.locator("#main-content, main.shoe-product-page, .auth-page-shell").first().waitFor({ timeout: 45000 });
}

async function assertNoOverflow(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2);
  if (overflow) throw new Error("horizontal overflow");
}

async function assertMainInViewport(page) {
  const issue = await page.evaluate(() => {
    const main = document.querySelector("#main-content, main");
    if (!main) return "missing main";
    const r = main.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    if (r.right > vw + 3) return `main clipped right by ${Math.round(r.right - vw)}px`;
    if (r.left < -3) return `main clipped left`;
    return null;
  });
  if (issue) throw new Error(issue);
}

const browser = await chromium.launch();
const context = await browser.newContext();
const page = await context.newPage();
page.setDefaultTimeout(25000);

for (const { w, h } of VIEWPORTS) {
  await step(`no horizontal overflow @ ${w}px (home)`, async () => {
    await page.setViewportSize({ width: w, height: Math.min(h, 1200) });
    await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
    await waitForStorefront(page);
    await assertNoOverflow(page);
    await assertMainInViewport(page);
  });
}

for (const route of PAGES) {
  for (const w of [390, 1440]) {
    await step(`route ${route.name} @ ${w}px`, async () => {
      await page.setViewportSize({ width: w, height: w >= 1000 ? 900 : 844 });
      await page.goto(`${BASE}${route.path}`, { waitUntil: "domcontentloaded" });
      if (route.path !== "/login" && route.path !== "/register") await waitForStorefront(page);
      else await page.locator("main, .auth-page-shell").first().waitFor({ timeout: 20000 });
      await page.locator(route.marker).first().waitFor({ timeout: 20000 });
      await assertNoOverflow(page);
      await assertMainInViewport(page);
    });
  }
}

for (const id of PDP_IDS) {
  for (const { w, h } of VIEWPORTS) {
    await step(`PDP /product/${id} layout @ ${w}px`, async () => {
      await page.setViewportSize({ width: w, height: Math.min(h, 1200) });
      await page.goto(`${BASE}/product/${id}`, { waitUntil: "domcontentloaded" });
      await waitForStorefront(page);
      await page.locator(".shoe-product-single").waitFor({ timeout: 25000 });
      await page.locator(".shoe-purchase-wrap .shoe-buy-btn, .shoe-actions .primary").first().waitFor();
      await assertNoOverflow(page);
      await assertMainInViewport(page);

      const layoutOk = await page.evaluate(() => {
        const column = document.querySelector(".shoe-product-single");
        const purchase = document.querySelector(".shoe-purchase-wrap");
        const gallery = document.querySelector(".shoe-product-gallery-shell");
        const pageEl = document.querySelector(".shoe-product-page");
        if (!column || !gallery || !purchase || !pageEl) return { ok: false, reason: "missing nodes" };
        const cr = column.getBoundingClientRect();
        const gr = gallery.getBoundingClientRect();
        const pr = purchase.getBoundingClientRect();
        const pw = pageEl.getBoundingClientRect();
        const align = (a, b) => {
          const tol = Math.max(20, b.width * 0.04);
          return Math.abs(a.left - b.left) < tol && Math.abs(a.right - b.right) < tol;
        };
        const stack = align(gr, cr) && align(pr, cr) && gr.top <= cr.top + 12 && pr.top > gr.top;
        const widthUse = pw.width >= Math.min(document.documentElement.clientWidth * 0.82, 1180) || pw.width >= document.documentElement.clientWidth - 80;
        return { ok: stack && widthUse, stack, widthUse, pw: Math.round(pw.width) };
      });
      if (!layoutOk.ok) throw new Error(JSON.stringify(layoutOk));
    });
  }
}

for (const { w, label } of [
  { w: 390, label: "mobile" },
  { w: 768, label: "tablet" },
  { w: 1440, label: "desktop" },
]) {
  await step(`screenshot home ${label}`, async () => {
    await page.setViewportSize({ width: w, height: w >= 1000 ? 900 : 844 });
    await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
    await waitForStorefront(page);
    await page.screenshot({ path: path.join(SHOTS, `home-${label}-${w}.png`), fullPage: false });
  });
  await step(`screenshot PDP-15 ${label}`, async () => {
    await page.setViewportSize({ width: w, height: w >= 1000 ? 900 : 844 });
    await page.goto(`${BASE}/product/15`);
    await page.locator(".shoe-gallery-swiper").waitFor();
    await page.screenshot({ path: path.join(SHOTS, `pdp-15-${label}-${w}.png`), fullPage: false });
  });
}

await browser.close();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} responsive checks passed`);
console.log(`Screenshots: ${SHOTS}`);
if (failed.length) {
  for (const f of failed.slice(0, 12)) console.log(`  - ${f.name}: ${f.error}`);
  process.exit(1);
}