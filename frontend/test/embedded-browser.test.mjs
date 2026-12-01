import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyUserAgent,
  externalOpenUrl,
  preferredBrowserLabel,
  prefersRedirectOAuth,
} from "../src/auth/embeddedBrowser.js";

test("Telegram iOS and Android webviews are embedded", () => {
  assert.equal(classifyUserAgent("Mozilla/5.0 (iPhone) Telegram").embedded, true);
  assert.equal(classifyUserAgent("Mozilla/5.0 (Linux; Android 14) Telegram-Android").name, "Telegram");
  assert.equal(classifyUserAgent("Mozilla/5.0", { telegramProxy: true }).name, "Telegram");
});

test("Instagram and Android WebView are embedded; desktop Chrome is not", () => {
  assert.equal(classifyUserAgent("Instagram 300.0").embedded, true);
  assert.equal(classifyUserAgent("Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit Chrome").embedded, true);
  assert.equal(classifyUserAgent("Mozilla/5.0 (Windows NT 10.0) Chrome/120.0 Safari/537.36").embedded, false);
});

test("iOS in-app webview without Safari Version token is embedded", () => {
  const ua = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
  assert.equal(classifyUserAgent(ua).embedded, true);
  assert.equal(preferredBrowserLabel(ua), "Safari");
});

test("real iOS Safari prefers redirect OAuth; desktop Chrome prefers popup", () => {
  const safari =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
  assert.equal(classifyUserAgent(safari).embedded, false);
  assert.equal(prefersRedirectOAuth(safari), true);
  assert.equal(prefersRedirectOAuth("Mozilla/5.0 (Windows NT 10.0) Chrome/120.0 Safari/537.36"), false);
});

test("Android external URL is a Chrome intent and does not loop back into the webview", () => {
  const href = "https://shoes-red-alpha.vercel.app/login";
  const intent = externalOpenUrl(href, "Mozilla/5.0 (Linux; Android 14) Telegram");
  assert.match(intent, /^intent:\/\/shoes-red-alpha\.vercel\.app\/login#Intent;scheme=https;package=com\.android\.chrome/);
  assert.equal(externalOpenUrl(href, "Mozilla/5.0 (iPhone) Telegram"), href);
});
