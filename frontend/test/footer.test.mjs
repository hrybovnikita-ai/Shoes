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
    define: {
      "import.meta.env.VITE_SOCIAL_INSTAGRAM": JSON.stringify("https://www.instagram.com/shoes"),
      "import.meta.env.VITE_SOCIAL_YOUTUBE": JSON.stringify("https://www.youtube.com/@shoes"),
      "import.meta.env.VITE_SOCIAL_FACEBOOK": JSON.stringify("https://www.facebook.com/shoes"),
      "import.meta.env.VITE_SOCIAL_TIKTOK": JSON.stringify("https://www.tiktok.com/@shoes"),
    },
    plugins: [
      {
        name: "footer-test",
        enforce: "pre",
        resolveId(source) {
          if (source.includes("auth/AuthContext")) return "\0test-auth";
          if (source === "/__footer_test_entry.js") return "\0footer-test-entry";
        },
        load(id) {
          if (id === "\0test-auth") {
            return "export const useAuth=()=>({user:null,ready:true,getToken:async()=>null});";
          }
          if (id === "\0footer-test-entry") {
            return `import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Routes, Route, useNavigate, useLocation } from 'react-router-dom';
import SiteFooter from '/src/components/SiteFooter.jsx';
import TrackOrderPage from '/src/pages/TrackOrderPage.jsx';
import HelpCenterPage from '/src/pages/HelpCenterPage.jsx';
import SizeGuidePage from '/src/pages/SizeGuidePage.jsx';
import '/src/App.css';
import '/src/styles/responsive-system.css';
import '/src/styles/upgrade.css';
import '/src/index.css';

function Shell() {
  const navigate = useNavigate();
  const location = useLocation();
  const [supportOpened, setSupportOpened] = useState(false);
  React.useEffect(() => {
    const onOpen = () => setSupportOpened(true);
    window.addEventListener('shoes:open-support', onOpen);
    return () => window.removeEventListener('shoes:open-support', onOpen);
  }, []);
  return React.createElement(
    'div',
    { className: 'app', 'data-theme': 'dark' },
    React.createElement('p', { 'data-testid': 'current-path' }, location.pathname + location.search + location.hash),
    supportOpened ? React.createElement('p', { 'data-testid': 'support-opened' }, 'open') : null,
    React.createElement(Routes, null,
      React.createElement(Route, { path: '/track', element: React.createElement(TrackOrderPage) }),
      React.createElement(Route, { path: '/help', element: React.createElement(HelpCenterPage) }),
      React.createElement(Route, { path: '/size-guide', element: React.createElement(SizeGuidePage) }),
      React.createElement(Route, { path: '*', element: React.createElement('main', { id: 'main-content' }, location.pathname) }),
    ),
    React.createElement(SiteFooter, { go: navigate }),
  );
}

createRoot(document.getElementById('root')).render(
  React.createElement(MemoryRouter, { initialEntries: ['/'] }, React.createElement(Shell)),
);`;
          }
        },
        configureServer(vite) {
          vite.middlewares.use(async (req, res, next) => {
            const reqPath = (req.url || "").split("?")[0];
            if (reqPath !== "/__footer_test") return next();
            const html = await vite.transformIndexHtml(
              "/__footer_test",
              '<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="/__footer_test_entry.js"></script></body></html>',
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

function columnCount(gridTemplateColumns) {
  return gridTemplateColumns.split(" ").filter((part) => part && part !== "none").length;
}

test("footer has four columns, no newsletter, and working destinations", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/api/size-guide**", (route) =>
    route.fulfill({
      json: {
        success: true,
        chart: [{ eu: 42, us: 9, uk: 8, foot_cm: 26.5, brand: "generic" }],
        recommendation: null,
      },
    }),
  );

  await page.goto(`${base}/__footer_test`, { waitUntil: "networkidle" });
  await page.getByTestId("site-footer").waitFor();

  assert.equal(await page.locator(".newsletter").count(), 0);
  assert.equal(await page.getByText("Stay in the loop").count(), 0);
  assert.ok(await page.getByText("SHOES is a portfolio demo store. No real goods are shipped.").count());
  await page.getByRole("heading", { name: "Follow Us", exact: true }).waitFor();

  for (const id of ["instagram", "youtube", "facebook", "tiktok"]) {
    const link = page.getByTestId(`social-${id}`);
    await link.waitFor();
    const meta = await link.evaluate((el) => ({
      state: el.getAttribute("data-social-state"),
      target: el.getAttribute("target"),
      rel: el.getAttribute("rel"),
      label: el.getAttribute("aria-label"),
      w: el.getBoundingClientRect().width,
      h: el.getBoundingClientRect().height,
      radius: getComputedStyle(el).borderRadius,
    }));
    assert.equal(meta.state, "live");
    assert.equal(meta.target, "_blank");
    assert.equal(meta.rel, "noopener noreferrer");
    assert.ok(meta.label?.includes("SHOES"));
    assert.ok(Math.abs(meta.w - 40) < 1 && Math.abs(meta.h - 40) < 1, `${id} tile size ${meta.w}x${meta.h}`);
    assert.equal(meta.radius, "12px");
  }

  const desktopCols = columnCount(
    await page.locator(".footer-grid").evaluate((el) => getComputedStyle(el).gridTemplateColumns),
  );
  assert.equal(desktopCols, 4, `expected 4 desktop columns, got ${desktopCols}`);

  await page.setViewportSize({ width: 768, height: 1024 });
  await page.waitForTimeout(50);
  const tabletCols = columnCount(
    await page.locator(".footer-grid").evaluate((el) => getComputedStyle(el).gridTemplateColumns),
  );
  assert.equal(tabletCols, 2, `expected 2 tablet columns, got ${tabletCols}`);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(50);
  const mobileCols = columnCount(
    await page.locator(".footer-grid").evaluate((el) => getComputedStyle(el).gridTemplateColumns),
  );
  assert.equal(mobileCols, 1, `expected 1 mobile column, got ${mobileCols}`);

  await page.setViewportSize({ width: 1280, height: 900 });

  const clicks = [
    ["Shop All", "/shop"],
    ["Categories", "/categories"],
    ["About Us", "/about"],
    ["My Account", "/account"],
    ["Running", "/categories/running"],
    ["Lifestyle", "/categories/lifestyle"],
    ["Basketball", "/categories/basketball"],
    ["Skateboarding", "/categories/skateboarding"],
    ["New Arrivals", "/shop?sort=newest"],
    ["Track Your Order", "/track"],
    ["My Favorites", "/account#favorites"],
    ["Size Guide", "/size-guide"],
    ["Help Center", "/help"],
    ["Home", "/"],
  ];

  for (const [label, expected] of clicks) {
    await page.getByRole("contentinfo").getByRole("link", { name: label, exact: true }).click();
    await page.waitForFunction(
      (path) => document.querySelector("[data-testid='current-path']")?.textContent === path,
      expected,
    );
    assert.equal(await page.getByTestId("current-path").textContent(), expected);
  }

  await page.getByRole("button", { name: "Live Support" }).click();
  await page.getByTestId("support-opened").waitFor();

  await page.getByRole("contentinfo").getByRole("link", { name: "Track Your Order" }).click();
  await page.getByRole("heading", { name: "Track your order" }).waitFor();
  await page.getByRole("contentinfo").getByRole("link", { name: "Help Center" }).click();
  await page.getByRole("heading", { name: "Help center" }).waitFor();
  await page.getByRole("contentinfo").getByRole("link", { name: "Size Guide" }).click();
  await page.getByRole("heading", { name: "Size guide" }).waitFor();

  assert.deepEqual(errors, []);
  await page.close();
});
