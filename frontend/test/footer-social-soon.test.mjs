import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const e2eRequire = createRequire(new URL("../../e2e/package.json", import.meta.url));
const { chromium } = e2eRequire("playwright");
const { createServer } = await import(pathToFileURL(require.resolve("vite")).href);
const { default: react } = await import(pathToFileURL(require.resolve("@vitejs/plugin-react")).href);

function footerPlugin() {
  return {
    name: "footer-social-soon-test",
    enforce: "pre",
    resolveId(source) {
      if (source.includes("auth/AuthContext")) return "\0test-auth";
      if (source === "/__footer_soon_entry.js") return "\0footer-soon-entry";
    },
    load(id) {
      if (id === "\0test-auth") {
        return "export const useAuth=()=>({user:null,ready:true,getToken:async()=>null});";
      }
      if (id === "\0footer-soon-entry") {
        return `import React from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import SiteFooter from '/src/components/SiteFooter.jsx';
import '/src/App.css';
import '/src/styles/responsive-system.css';
import '/src/styles/upgrade.css';
import '/src/index.css';
createRoot(document.getElementById('root')).render(
  React.createElement(MemoryRouter, { initialEntries: ['/'] },
    React.createElement('div', { className: 'app', 'data-theme': 'dark' },
      React.createElement(SiteFooter, { go: () => {} }),
    ),
  ),
);`;
      }
    },
    configureServer(vite) {
      vite.middlewares.use(async (req, res, next) => {
        const reqPath = (req.url || "").split("?")[0];
        if (reqPath !== "/__footer_soon") return next();
        const html = await vite.transformIndexHtml(
          "/__footer_soon",
          '<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="/__footer_soon_entry.js"></script></body></html>',
        );
        res.setHeader("Content-Type", "text/html");
        res.end(html);
      });
    },
  };
}

test("footer always shows four social placeholders with Coming soon when URLs are unset", async () => {
  const server = await createServer({
    configFile: false,
    envFile: false,
    root: fileURLToPath(new URL("../", import.meta.url)),
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0, open: false },
    define: {
      "import.meta.env.VITE_SOCIAL_INSTAGRAM": JSON.stringify(""),
      "import.meta.env.VITE_SOCIAL_YOUTUBE": JSON.stringify(""),
      "import.meta.env.VITE_SOCIAL_FACEBOOK": JSON.stringify(""),
      "import.meta.env.VITE_SOCIAL_TIKTOK": JSON.stringify(""),
    },
    plugins: [footerPlugin(), react()],
  });
  await server.listen();
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });

  try {
    await page.goto(`${base}/__footer_soon`, { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Follow Us", exact: true }).waitFor();

    for (const id of ["instagram", "youtube", "facebook", "tiktok"]) {
      const tile = page.getByTestId(`social-${id}`);
      await tile.waitFor();
      const meta = await tile.evaluate((el) => ({
        tag: el.tagName.toLowerCase(),
        state: el.getAttribute("data-social-state"),
        href: el.getAttribute("href"),
        label: el.getAttribute("aria-label"),
        tooltip: el.querySelector(".footer-social__tooltip")?.textContent?.trim(),
      }));
      assert.equal(meta.tag, "span");
      assert.equal(meta.state, "soon");
      assert.equal(meta.href, null);
      assert.match(meta.label, /coming soon/i);
      assert.equal(meta.tooltip, "Coming soon");
    }

    await page.getByTestId("social-instagram").scrollIntoViewIfNeeded();
    await page.getByTestId("social-instagram").hover();
    await page.getByRole("tooltip", { name: "Coming soon" }).first().waitFor({ state: "attached" });
  } finally {
    await page.close();
    await browser.close();
    await server.close();
  }
});