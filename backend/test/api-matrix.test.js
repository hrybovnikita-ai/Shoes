"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { resetDb, startServer, api, tokenFor, customer, pool } = require("./helpers");
const { supertest } = require("./helpers-supertest");

let server;
let base;
const alice = tokenFor("firebase", "matrix-alice", "matrix-alice@example.test");
const bob = tokenFor("firebase", "matrix-bob", "matrix-bob@example.test");
const admin = tokenFor("firebase", "matrix-admin", "matrix-admin@example.test");
const clerkAlice = tokenFor("clerk", "clerk-matrix", "matrix-alice@example.test", { email: "matrix-alice@example.test" });

test.before(async () => {
  await resetDb();
  ({ server, base } = await startServer());
  await api(base, "GET", "/admin/me", { token: admin });
  await pool.query("UPDATE shoes_users SET role = 'admin' WHERE firebase_uid = 'matrix-admin'");
});

test.after(async () => {
  server?.close();
});

const expect = async (method, path, { status, token, body, headers } = {}) => {
  const r = await api(base, method, path, { token, body, headers });
  assert.equal(r.status, status, `${method} ${path} expected ${status}, got ${r.status} ${JSON.stringify(r.body)}`);
  return r;
};

test("GET public catalog and health endpoints", async () => {
  await expect("GET", "/health", { status: 200 });
  await expect("GET", "/config", { status: 200 });
  await expect("GET", "/products", { status: 200 });
  await expect("GET", "/products/1", { status: 200 });
  await expect("GET", "/products/1/related", { status: 200 });
  await expect("GET", "/products/1/reviews", { status: 200 });
  await expect("GET", "/catalog/daily-rotation", { status: 200 });
  await expect("GET", "/search/insights", { status: 200 });
  await expect("GET", "/size-guide?brand=Nike", { status: 200 });
});

test("POST cart quote, demo order, promotions", async () => {
  const quote = await expect("POST", "/cart/quote", {
    status: 200,
    body: { items: [{ id: 1, size: 42, quantity: 1 }], promoCode: "SHOES10" },
  });
  assert.ok(quote.body.totals);

  const order = await expect("POST", "/orders", {
    status: 201,
    token: alice,
    body: {
      customer: customer({ email: "matrix-alice@example.test" }),
      items: [{ id: 1, size: 42, quantity: 1 }],
      paymentMethod: "demo",
      promoCode: "SHOES10",
    },
  });
  assert.ok(order.body.order?.id);

  await expect("POST", "/cart/quote", {
    status: 400,
    body: { items: [{ id: 2, size: 42, quantity: 1 }], promoCode: "INVALID99" },
  });
});

test("GET/PATCH/DELETE notification center", async () => {
  await expect("GET", "/me/notifications", { status: 401 });
  const list = await expect("GET", "/me/notifications", { status: 200, token: alice });
  assert.ok(Array.isArray(list.body.notifications));

  const placed = await expect("POST", "/orders", {
    status: 201,
    token: alice,
    body: {
      customer: customer({ email: "matrix-alice@example.test" }),
      items: [{ id: 3, size: 42, quantity: 1 }],
      paymentMethod: "demo",
    },
  });
  assert.ok(placed.body.order?.id);
  await new Promise((r) => setTimeout(r, 800));

  const after = await expect("GET", "/me/notifications", { status: 200, token: alice });
  const note = after.body.notifications[0];
  if (note) {
    await expect("PATCH", `/me/notifications/${note.id}/read`, { status: 200, token: alice });
    await expect("DELETE", `/me/notifications/${note.id}`, { status: 200, token: alice });
  }
  await expect("POST", "/me/notifications/mark-all-read", { status: 200, token: alice });
  await expect("PUT", "/me/notification-preferences", {
    status: 200,
    token: alice,
    body: { preferences: { order: { inApp: true, email: false } } },
  });
});

test("Auth: Clerk-style token, admin vs customer", async () => {
  await expect("GET", "/me/orders", { status: 200, token: clerkAlice });
  await expect("GET", "/admin/stats", { status: 403, token: alice });
  await expect("GET", "/admin/stats", { status: 200, token: admin });
  await expect("GET", "/admin/platform/overview", { status: 200, token: admin });
  await expect("GET", "/admin/platform/overview", { status: 403, token: bob });
});

test("PATCH fulfillment and order cancel", async () => {
  const placed = await expect("POST", "/orders", {
    status: 201,
    token: alice,
    body: {
      customer: customer({ email: "matrix-alice@example.test" }),
      items: [{ id: 4, size: 42, quantity: 1 }],
      paymentMethod: "demo",
    },
  });
  const orderId = placed.body.order.id;
  await expect("GET", `/orders/${orderId}/tracking`, { status: 200, token: alice });
  await expect("PATCH", `/admin/orders/${orderId}/fulfillment`, {
    status: 200,
    token: admin,
    body: { status: "processing" },
  });
  await expect("PATCH", `/admin/orders/${orderId}/fulfillment`, {
    status: 200,
    token: admin,
    body: { status: "packed" },
  });
  await expect("PATCH", `/admin/orders/${orderId}/fulfillment`, {
    status: 200,
    token: admin,
    body: { status: "shipped", trackingNumber: "QA-001" },
  });
  await expect("PATCH", `/orders/${orderId}/cancel`, { status: 409, token: alice });
});

test("Supertest: invalid JSON returns 400", async () => {
  const res = await supertest()
    .post("/api/cart/quote")
    .set("Content-Type", "application/json")
    .send("{not-json");
  assert.equal(res.status, 400);
  assert.equal(res.body.success, false);
});