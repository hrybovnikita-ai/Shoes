/**
 * Responsive layout smoke — widths 320px through 3840px (localhost only).
 */
import { chromium } from "playwright";

import { DEFAULT_E2E_FRONTEND, assertLocalE2eBase } from "./local-dev-host.mjs";

const BASE = process.env.E2E_BASE_URL || DEFAULT_E2E_FRONTEND;
assertLocalE2eBase(BASE);

const VIEWPORTS = [
  { w: 320, h: 640 },
  { w: 375, h: 812 },
  { w: 390, h: 844 },
  { w: 430, h: 932 },
  { w: 768, h: 1024 },
  { w: 1024, h: 768 },
  { w: 1280, h: 800 },
  { w: 1440, h: 900 },
  { w: 1920, h: 1080 },
  { w: 2560, h: 1440 },
  { w: 3840, h: 2160 },
];

const LANDSCAPE_PHONES = [
  { w: 844, h: 390 },
  { w: 932, h: 430 },
  { w: 896, h: 414 },
];

const PDP_PATH = "/product/8";

async function assertNoOverflow(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2);
  if (overflow) throw new Error("horizontal overflow");
}

const PAGES = [
  { name: "home", path: "/" },
  { name: "shop", path: "/shop" },
  { name: "categories", path: "/categories" },
  { name: "about", path: "/about" },
  { name: "login", path: "/login" },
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

const browser = await chromium.launch();
const context = await browser.newContext();
const page = await context.newPage();
page.setDefaultTimeout(20000);

for (const { w, h } of VIEWPORTS) {
  await step(`no horizontal overflow @ ${w}px (shop)`, async () => {
    await page.setViewportSize({ width: w, height: Math.min(h, 1200) });
    await page.goto(`${BASE}/shop`);
    await page.locator("#catalog-grid, .product-grid").first().waitFor({ timeout: 15000 });
    const overflow = await page.evaluate(() => {
      const doc = document.documentElement;
      return doc.scrollWidth > doc.clientWidth + 2;
    });
    if (overflow) throw new Error(`scrollWidth exceeds clientWidth at ${w}px`);
  });

  await step(`header + menu @ ${w}px`, async () => {
    await page.setViewportSize({ width: w, height: Math.min(h, 900) });
    await page.goto(`${BASE}/`);
    await page.locator(".header .logo").waitFor();
    const menu = page.locator(".menu-btn");
    if (w < 1025) {
      await menu.waitFor({ state: "visible" });
      await menu.click();
      await page.locator("#main-menu.open").waitFor();
      await page.locator(".nav-scrim").click();
    } else {
      await page.locator(".nav-primary-links").waitFor({ state: "visible" });
    }
  });
}

for (const route of PAGES) {
  await step(`page renders: ${route.name} @ 390px`, async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE}${route.path}`);
    await page.locator("#main-content, main").first().waitFor();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2);
    if (overflow) throw new Error(`overflow on ${route.path}`);
  });
}

for (const { w, h } of VIEWPORTS) {
  await step(`product PDP no overflow @ ${w}px`, async () => {
    await page.setViewportSize({ width: w, height: Math.min(h, 1200) });
    await page.goto(`${BASE}${PDP_PATH}`);
    await page.locator(".shoe-product-single").waitFor({ timeout: 20000 });
    await page.locator(".shoe-purchase-wrap .shoe-buy-btn").waitFor();
    await assertNoOverflow(page);
    const singleColumn = await page.evaluate(() => {
      const column = document.querySelector(".shoe-product-single");
      const purchase = document.querySelector(".shoe-purchase-wrap");
      const gallery = document.querySelector(".shoe-product-gallery-shell");
      if (!column || !gallery || !purchase) return false;
      const cr = column.getBoundingClientRect();
      const gr = gallery.getBoundingClientRect();
      const pr = purchase.getBoundingClientRect();
      const align = (a, b) => {
        const tol = Math.max(14, b.width * 0.03);
        return Math.abs(a.left - b.left) < tol && Math.abs(a.right - b.right) < tol;
      };
      return align(gr, cr) && align(pr, cr) && gr.top <= cr.top + 8 && pr.top > gr.top;
    });
    if (!singleColumn) throw new Error("not vertical single-column stack");
  });
}

for (const { w, h } of LANDSCAPE_PHONES) {
  await step(`product PDP landscape ${w}x${h}`, async () => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(`${BASE}${PDP_PATH}`);
    await page.locator(".shoe-gallery-swiper").waitFor({ timeout: 20000 });
    await assertNoOverflow(page);
  });
}

for (const path of ["/checkout", "/account"]) {
  await step(`no overflow ${path} @ 390`, async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE}${path}`);
    await page.locator("main").first().waitFor();
    await assertNoOverflow(page);
  });
}

await browser.close();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} responsive checks passed`);
if (failed.length) process.exit(1);