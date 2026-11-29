"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { pool, resetDb, startServer, api, tokenFor, customer } = require("./helpers");
const searchInsights = require("../commerce/searchInsights");

let server;
let base;
const alice = tokenFor("firebase", "sr-alice", "alice-sr@example.test");
const bob = tokenFor("firebase", "sr-bob", "bob-sr@example.test");
const admin = tokenFor("firebase", "sr-admin", "admin-sr@example.test");

test.before(async () => {
  await resetDb();
  ({ server, base } = await startServer());
  await api(base, "GET", "/admin/me", { token: admin });
  await pool.query("UPDATE shoes_users SET role = 'admin' WHERE firebase_uid = 'sr-admin'");
});

test.after(async () => {
  server?.close();
  await pool.end();
});

test("search insights: suggest, events, popular and recent", async () => {
  await searchInsights.recordSearch({ query: "nike air", deviceKey: "dev_e2e_key1" });
  await searchInsights.recordSearch({ query: "nike air", deviceKey: "dev_e2e_key1" });
  await searchInsights.recordSearch({ query: "jordan 1", deviceKey: "dev_e2e_key1" });

  const insights = await api(base, "GET", "/search/insights", {
    headers: { "x-shoes-device": "dev_e2e_key1" },
  });
  assert.equal(insights.status, 200);
  assert.ok(insights.body.recent.includes("nike air"));
  assert.ok(insights.body.popular.length >= 1);

  const suggest = await api(base, "GET", "/search/suggest?q=nike&limit=6");
  assert.equal(suggest.status, 200);
  assert.ok(suggest.body.products.length >= 1);
  assert.equal(suggest.body.engine, "postgresql");

  const logged = await api(base, "POST", "/search/events", {
    headers: { "x-shoes-device": "dev_e2e_key1" },
    body: { q: "air max" },
  });
  assert.equal(logged.status, 201);
});

test("returns: eligibility, duplicate block, admin workflow and restock", async () => {
  const before = (
    await pool.query("SELECT stock FROM shoes_products WHERE id = 2")
  ).rows[0].stock;

  const placed = await api(base, "POST", "/orders", {
    token: alice,
    body: {
      customer: customer({ email: "alice-sr@example.test" }),
      items: [{ id: 2, size: 42, color: "White", quantity: 1 }],
      paymentMethod: "demo",
    },
  });
  assert.equal(placed.status, 201);
  const orderId = placed.body.order.id;

  const denied = await api(base, "GET", `/me/orders/${orderId}/return-eligibility`, { token: bob });
  assert.equal(denied.status, 404);

  const elig = await api(base, "GET", `/me/orders/${orderId}/return-eligibility`, { token: alice });
  assert.equal(elig.status, 200);
  assert.equal(elig.body.eligible, true);

  const created = await api(base, "POST", "/me/returns", {
    token: alice,
    body: {
      orderId,
      type: "return",
      reason: "wrong_size",
      description: "Too tight after a full day",
      items: [{ index: 0, quantity: 1 }],
      photos: [],
    },
  });
  assert.equal(created.status, 201);
  const returnId = created.body.return.id;

  const dup = await api(base, "POST", "/me/returns", {
    token: alice,
    body: {
      orderId,
      type: "return",
      reason: "changed_mind",
      items: [{ index: 0, quantity: 1 }],
    },
  });
  assert.equal(dup.status, 409);

  const approved = await api(base, "PATCH", `/admin/returns/${returnId}`, {
    token: admin,
    body: { action: "approve" },
  });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.return.status, "approved");

  const received = await api(base, "PATCH", `/admin/returns/${returnId}`, {
    token: admin,
    body: { action: "mark_received" },
  });
  assert.equal(received.status, 200);

  const refunded = await api(base, "PATCH", `/admin/returns/${returnId}`, {
    token: admin,
    body: { action: "complete_refund" },
  });
  assert.equal(refunded.status, 200);
  assert.equal(refunded.body.return.refundStatus, "simulated");

  const after = (await pool.query("SELECT stock FROM shoes_products WHERE id = 2")).rows[0].stock;
  assert.equal(Number(after), Number(before));

  const mine = await api(base, "GET", "/me/returns", { token: alice });
  assert.equal(mine.status, 200);
  assert.ok(mine.body.returns.some((r) => r.id === returnId));
});