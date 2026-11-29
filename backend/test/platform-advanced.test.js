"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { pool, resetDb, startServer, api, tokenFor, customer } = require("./helpers");
const outbox = require("../events/outbox");
const eventProcessor = require("../events/processor");
const promotions = require("../promotions/engine");
const jobs = require("../jobs/service");
const pricing = require("../lib/pricing");

let server;
let base;
const alice = tokenFor("firebase", "adv-alice", "alice-adv@example.test");
const admin = tokenFor("firebase", "adv-admin", "admin-adv@example.test");

test.before(async () => {
  await resetDb();
  ({ server, base } = await startServer());
  await api(base, "GET", "/admin/me", { token: admin });
  await pool.query("UPDATE shoes_users SET role = 'admin' WHERE firebase_uid = 'adv-admin'");
});

test.after(async () => {
  server?.close();
  await pool.end();
});

test("outbox: idempotent publish and processing", async () => {
  const key = `test:${crypto.randomUUID()}`;
  const first = await outbox.publish(pool, {
    eventType: "order.created",
    aggregateType: "order",
    aggregateId: "SH-test",
    payload: { note: "unit" },
    idempotencyKey: key,
  });
  assert.equal(first.inserted, true);
  const dup = await outbox.publish(pool, {
    eventType: "order.created",
    aggregateType: "order",
    aggregateId: "SH-test",
    payload: { note: "unit" },
    idempotencyKey: key,
  });
  assert.equal(dup.duplicate, true);
  const batch = await eventProcessor.processBatch(5);
  assert.ok(batch.processed >= 1);
  const history = await outbox.listHistory({ limit: 5, eventType: "order.created" });
  assert.ok(history.some((h) => h.idempotency_key === key));
});

test("promotions: Nike brand auto discount + WELCOME15 code", async () => {
  const nike = (await pool.query("SELECT id, price, brand FROM shoes_products WHERE brand = 'Nike' LIMIT 1")).rows[0];
  assert.ok(nike);
  const lines = [
    {
      unitPriceCents: pricing.toCents(nike.price),
      quantity: 1,
      brand: nike.brand,
      category: "Running",
    },
  ];
  const totals = await promotions.priceCartTotals(pool, lines, "WELCOME15", null);
  assert.ok(totals.discountCents > pricing.calculateTotals(lines, "WELCOME15").discountCents);
});

test("promotions: B2G1 computes free unit", async () => {
  const lines = [
    { unitPriceCents: 5000, quantity: 1, brand: "Nike", category: "Running" },
    { unitPriceCents: 4000, quantity: 1, brand: "Nike", category: "Running" },
    { unitPriceCents: 3000, quantity: 1, brand: "Nike", category: "Running" },
  ];
  const totals = await promotions.priceCartTotals(pool, lines, "B2G1", null);
  assert.ok(totals.discountCents >= 3000);
  assert.equal(totals.promoCode, "B2G1");
});

test("background jobs: duplicate protection", async () => {
  const key = "unit-dup-job";
  const a = await jobs.enqueue({
    queue: "platform",
    name: "events.process",
    payload: { limit: 1 },
    idempotencyKey: key,
  });
  const b = await jobs.enqueue({
    queue: "platform",
    name: "events.process",
    payload: { limit: 1 },
    idempotencyKey: key,
  });
  assert.equal(a.queued, true);
  assert.equal(b.duplicate, true);
});

test("admin platform endpoints: promotions, cache, events", async () => {
  const overview = await api(base, "GET", "/admin/platform/overview", { token: admin });
  assert.equal(overview.status, 200);
  assert.ok(overview.body.cache);

  const promos = await api(base, "GET", "/admin/platform/promotions", { token: admin });
  assert.equal(promos.status, 200);
  assert.ok(promos.body.promotions.length >= 3);

  const cache = await api(base, "GET", "/admin/platform/cache", { token: admin });
  assert.equal(cache.status, 200);

  const order = await api(base, "POST", "/orders", {
    token: alice,
    body: {
      customer: customer({ email: "alice-adv@example.test" }),
      items: [{ id: 71, size: 42, color: "Wolf Grey", quantity: 1 }],
      paymentMethod: "demo",
      promoCode: "WELCOME15",
    },
  });
  assert.equal(order.status, 201);

  const tick = await api(base, "POST", "/admin/platform/events/process", {
    token: admin,
    body: { limit: 20 },
  });
  assert.equal(tick.status, 200);
  assert.ok(tick.body.processed >= 0);
});