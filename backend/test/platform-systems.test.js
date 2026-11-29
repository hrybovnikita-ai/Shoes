"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { pool, resetDb, startServer, api, tokenFor, customer } = require("./helpers");

let server;
let base;
const alice = tokenFor("firebase", "ps-alice", "alice-ps@example.test");
const admin = tokenFor("firebase", "ps-admin", "admin-ps@example.test");

test.before(async () => {
  await resetDb();
  ({ server, base } = await startServer());
  await api(base, "GET", "/admin/me", { token: admin });
  await pool.query("UPDATE shoes_users SET role = 'admin' WHERE firebase_uid = 'ps-admin'");
});

test.after(async () => {
  server?.close();
  await pool.end();
});

test("recommendations: record view and for-you", async () => {
  const view = await api(base, "POST", "/events/product-view", {
    token: alice,
    headers: { "x-shoes-device": "ps_dev_key" },
    body: { productId: 1 },
  });
  assert.equal(view.status, 201);
  const reco = await api(base, "GET", "/recommendations/for-you?limit=6", {
    token: alice,
    headers: { "x-shoes-device": "ps_dev_key" },
  });
  assert.equal(reco.status, 200);
  assert.ok(reco.body.products.length >= 1);
  assert.equal(reco.body.engine, "local");
});

test("gift cards: demo purchase, quote and redeem once", async () => {
  const buy = await api(base, "POST", "/me/gift-cards/purchase", {
    token: alice,
    body: { amountCents: 2500 },
  });
  assert.equal(buy.status, 201);
  const code = buy.body.card.code;
  assert.match(code, /^GC-/);

  const quote = await api(base, "POST", "/cart/quote", {
    token: alice,
    body: {
      items: [{ id: 2, size: 42, color: "White", quantity: 1 }],
      giftCardCode: code,
    },
  });
  assert.equal(quote.status, 200);
  assert.ok(quote.body.totals.giftCardAppliedCents > 0);

  const placed = await api(base, "POST", "/orders", {
    token: alice,
    body: {
      customer: customer({ email: "alice-ps@example.test" }),
      items: [{ id: 2, size: 42, color: "White", quantity: 1 }],
      paymentMethod: "demo",
      giftCardCode: code,
    },
  });
  assert.equal(placed.status, 201);

  const list = await api(base, "GET", "/me/gift-cards", { token: alice });
  assert.equal(list.status, 200);
  const card = list.body.cards.find((c) => c.last4 === code.slice(-4));
  assert.ok(card);
  if (card.balanceCents <= 0) {
    const dup = await api(base, "POST", "/orders", {
      token: alice,
      body: {
        customer: customer({ email: "alice-ps@example.test" }),
        items: [{ id: 3, size: 42, color: "Black", quantity: 1 }],
        paymentMethod: "demo",
        giftCardCode: code,
      },
    });
    assert.notEqual(dup.status, 201);
  }
});

test("warehouse and security admin overview", async () => {
  const wh = await api(base, "GET", "/admin/warehouse/overview", { token: admin });
  assert.equal(wh.status, 200);
  assert.ok(Array.isArray(wh.body.warehouses));

  const variant = (await pool.query("SELECT id, stock FROM shoes_variants LIMIT 1")).rows[0];
  const next = Math.max(0, Number(variant.stock) - 1);
  const adj = await api(base, "PATCH", `/admin/warehouse/variants/${variant.id}`, {
    token: admin,
    body: { stock: next, note: "test adjust" },
  });
  assert.equal(adj.status, 200);

  const sec = await api(base, "GET", "/admin/security/overview", { token: admin });
  assert.equal(sec.status, 200);
  assert.ok(sec.body.summary);
});