import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const e2eRequire = createRequire(new URL("../../e2e/package.json", import.meta.url));
const { chromium } = e2eRequire("playwright");
const { createServer } = await import(pathToFileURL(require.resolve("vite")).href);
const { default: react } = await import(pathToFileURL(require.resolve("@vitejs/plugin-react")).href);

let server;
let browser;
let base;

test.before(async () => {
  server = await createServer({
    configFile: false,
    root: fileURLToPath(new URL("../", import.meta.url)),
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0, open: false },
    plugins: [
      {
        name: "nav-indicator-test",
        enforce: "pre",
        resolveId(source) {
          if (source.includes("auth/AuthContext")) return "\0test-auth";
          if (source === "/__nav_test_entry.js") return "\0nav-test-entry";
        },
        load(id) {
          if (id === "\0test-auth") {
            return "export const useAuth=()=>({user:null,ready:true});";
          }
          if (id === "\0nav-test-entry") {
            return `import React from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Routes, Route, useNavigate, useLocation } from 'react-router-dom';
import SiteHeader from '/src/components/SiteHeader.jsx';
import '/src/App.css';
import '/src/styles/responsive-system.css';
import '/src/styles/upgrade.css';
import '/src/index.css';

function Shell() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  return React.createElement(
    'div',
    { className: 'app', 'data-theme': 'dark' },
    React.createElement(SiteHeader, {
      go: navigate,
      path: pathname,
      cartCount: 0,
      favoritesCount: 0,
      onOpenCart: () => {},
      theme: 'dark',
      onToggleTheme: () => {},
      onLogout: () => {},
    }),
    React.createElement('p', { 'data-testid': 'current-path' }, pathname),
  );
}

createRoot(document.getElementById('root')).render(
  React.createElement(
    MemoryRouter,
    { initialEntries: ['/'], future: { v7_startTransition: true, v7_relativeSplatPath: true } },
    React.createElement(Routes, null, React.createElement(Route, { path: '*', element: React.createElement(Shell) })),
  ),
);`;
          }
        },
        configureServer(vite) {
          vite.middlewares.use(async (req, res, next) => {
            const reqPath = (req.url || "").split("?")[0];
            if (reqPath !== "/__nav_test") return next();
            const html = await vite.transformIndexHtml(
              "/__nav_test",
              '<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="/__nav_test_entry.js"></script></body></html>',
            );
            res.setHeader("Content-Type", "text/html");
            res.end(html);
          });
        },
      },
      react(),
    ],
  });
  await server.listen();
  base = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({ headless: true });
});

test.after(async () => {
  await browser?.close();
  await server?.close();
});

test("primary nav indicator stays vertically stable during rapid route changes", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`console: ${msg.text()}`);
  });

  await page.goto(`${base}/__nav_test`, { waitUntil: "networkidle" });
  if (errors.length) assert.fail(`page errors: ${errors.join("; ")}`);
  const homeVisible = await page.locator(".nav-primary-item", { hasText: "Home" }).isVisible();
  if (!homeVisible) {
    const text = await page.locator("body").innerText();
    assert.fail(`home nav not visible; body excerpt: ${text.slice(0, 240)}`);
  }
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-testid="nav-active-indicator"]');
    return el && el.getBoundingClientRect().width > 8;
  });

  const routes = ["/", "/shop", "/categories", "/about", "/shop", "/categories", "/", "/about"];
  const tops = [];

  for (const to of routes) {
    const label =
      to === "/"
        ? "Home"
        : to === "/shop"
          ? "Shop"
          : to === "/categories"
            ? "Categories"
            : "About";
    await page.locator(".nav-primary-item", { hasText: label }).click();
    await page.waitForFunction(
      (expected) => document.querySelector('[data-testid="current-path"]')?.textContent === expected,
      to,
    );
    const box = await page.getByTestId("nav-active-indicator").boundingBox();
    assert.ok(box, "indicator should be visible on desktop");
    tops.push(box.y);
    assert.equal(await page.getByTestId("current-path").textContent(), to);
  }

  const min = Math.min(...tops);
  const max = Math.max(...tops);
  assert.ok(max - min < 1.5, `indicator top drifted ${max - min}px across rapid clicks`);

  const pillBox = await page.locator(".nav-primary-links").boundingBox();
  const pillHeights = await page.evaluate(() => {
    const el = document.querySelector(".nav-primary-links");
  const h = el?.getBoundingClientRect().height ?? 0;
    return { h, minHeight: el ? getComputedStyle(el).minHeight : "" };
  });
  assert.ok(pillBox && pillBox.height >= 38, `nav pill height too small: ${pillHeights.h}px (min-height ${pillHeights.minHeight})`);

  assert.deepEqual(errors, []);
  await page.close();
});

test("announcement messages wrap without clipping at 320px", async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 640 } });
  await page.goto(`${base}/__nav_test`, { waitUntil: "networkidle" });
  const clipped = await page.evaluate(() => {
    const msgs = [...document.querySelectorAll(".announcement__msg")];
    const root = document.documentElement;
    return msgs.some((el) => {
      const r = el.getBoundingClientRect();
      return r.width <= 0 || r.right > root.clientWidth + 1;
    });
  });
  assert.ok(!clipped, "announcement lines should stay within viewport");
  const lines = await page.locator(".announcement__msg").count();
  assert.equal(lines, 2);
  await page.close();
});

test("mobile drawer stacks above scrim, shows links, and closes on navigate", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(`${base}/__nav_test`, { waitUntil: "networkidle" });
  await page.locator(".menu-btn").click();
  await page.waitForSelector(".header--menu-open");
  await page.waitForSelector(".nav-links.open");

  const shop = page.locator(".nav-links.open .nav-primary-item", { hasText: "Shop" });
  assert.ok(await shop.isVisible(), "Shop link should be visible in mobile drawer");

  const stack = await page.evaluate(() => {
    const drawer = document.querySelector(".nav-links.open");
    const scrim = document.querySelector(".nav-scrim");
    const header = document.querySelector(".header");
    const dz = drawer ? parseInt(getComputedStyle(drawer).zIndex, 10) || 0 : 0;
    const sz = scrim ? parseInt(getComputedStyle(scrim).zIndex, 10) || 0 : 0;
    const hz = header ? parseInt(getComputedStyle(header).zIndex, 10) || 0 : 0;
    return {
      hz,
      sz,
      dz,
      headerOpen: header?.classList.contains("header--menu-open"),
      scrimVisible: !!scrim,
    };
  });
  assert.ok(stack.scrimVisible && stack.headerOpen);
  assert.ok(stack.hz > stack.sz, `header z-index ${stack.hz} must exceed scrim ${stack.sz}`);

  await shop.click();
  await page.waitForFunction(
    () => document.querySelector('[data-testid="current-path"]')?.textContent === "/shop",
  );
  await page.waitForFunction(() => !document.querySelector(".nav-links.open"));
  assert.equal(await page.getByTestId("current-path").textContent(), "/shop");
  await page.close();
});