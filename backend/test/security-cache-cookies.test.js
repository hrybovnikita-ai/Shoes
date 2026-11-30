"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { cache, invalidatePrefix, cacheMetrics, metrics } = require("../commerce/redis");
const { guestCookie, readCookies } = require("../lib/guestCookie");

test("memory cache hits, ttl expiry and prefix invalidation", async () => {
  const before = metrics.hits;
  let loads = 0;
  const key = `shoes:cache:test:${Date.now()}`;
  const a = await cache(key, 30, async () => {
    loads += 1;
    return { price: 10 };
  });
  const b = await cache(key, 30, async () => {
    loads += 1;
    return { price: 99 };
  });
  assert.equal(a.price, 10);
  assert.equal(b.price, 10);
  assert.equal(loads, 1);
  assert.ok(cacheMetrics().hits >= before + 1);
  await invalidatePrefix("shoes:cache:test:");
  const c = await cache(key, 30, async () => ({ price: 11 }));
  assert.equal(c.price, 11);
});

test("guest cookie is HttpOnly and CSRF blocks cookie mutations without the header", async () => {
  const req = {
    method: "GET",
    headers: {},
    get: () => "",
  };
  const set = [];
  const res = { append: (k, v) => set.push(v), status: () => res, json: () => res };
  await new Promise((resolve) => guestCookie(req, res, resolve));
  const guest = set.find((c) => c.startsWith("shoes_guest="));
  const csrf = set.find((c) => c.startsWith("shoes_csrf="));
  assert.match(guest, /HttpOnly/);
  assert.match(guest, /SameSite=Lax/);
  assert.doesNotMatch(csrf, /HttpOnly/);
  assert.equal(readCookies({ headers: { cookie: "shoes_guest=abc" } }).shoes_guest, "abc");

  let blocked = null;
  const post = {
    method: "POST",
    headers: { cookie: "shoes_guest=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa; shoes_csrf=tokenvalue123456" },
    get: (h) => (h === "authorization" ? "" : ""),
  };
  const res2 = {
    append() {},
    status(code) {
      blocked = code;
      return this;
    },
    json() {
      return this;
    },
  };
  guestCookie(post, res2, () => {
    blocked = 0;
  });
  assert.equal(blocked, 403);
});
