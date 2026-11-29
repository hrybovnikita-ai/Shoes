"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { pool, resetDb, startServer, api, tokenFor, customer } = require("./helpers");
const { migrate } = require("../lib/migrate");

let server;
let base;
const alice = tokenFor("firebase", "dbi-alice", "dbi-alice@example.test");
const bob = tokenFor("firebase", "dbi-bob", "dbi-bob@example.test");

test.before(async () => {
  await resetDb();
  ({ server, base } = await startServer());
});

test.after(async () => {
  server?.close();
});

test("migrations: all SQL files applied, constraints present", async () => {
  const applied = await migrate(pool, { log: () => {} });
  assert.equal(applied.length, 0, "no pending migrations after reset");
  const fk = await pool.query(
    `SELECT COUNT(*)::int AS n FROM information_schema.table_constraints
     WHERE constraint_type = 'FOREIGN KEY' AND table_schema = 'public'`
  );
  assert.ok(fk.rows[0].n >= 10);
  const { rows } = await pool.query(
    `SELECT to_regclass('public.shoes_notifications') AS n,
            to_regclass('public.shoes_daily_rotation') AS d,
            to_regclass('public.shoes_gift_cards') AS g`
  );
  assert.ok(rows[0].n && rows[0].d && rows[0].g);
});

test("concurrent demo orders respect stock floor", async () => {
  const productId = 8;
  const { rows } = await pool.query("SELECT stock FROM shoes_products WHERE id = $1", [productId]);
  const stock = Number(rows[0].stock);
  assert.ok(stock >= 2);
  await pool.query("UPDATE shoes_products SET stock = 2, inventory_managed = FALSE WHERE id = $1", [productId]);

  const results = await Promise.allSettled(
    Array.from({ length: 4 }, () =>
      api(base, "POST", "/orders", {
        token: alice,
        body: {
          customer: customer({ email: "dbi-alice@example.test" }),
          items: [{ id: productId, size: 42, quantity: 1 }],
          paymentMethod: "demo",
        },
      })
    )
  );
  const ok = results.filter((r) => r.status === "fulfilled" && r.value.status === 201).length;
  const rejected = results.filter((r) => r.status === "fulfilled" && r.value.status !== 201).length;
  assert.ok(ok >= 1);
  assert.ok(rejected >= 1, "at least one concurrent order should fail when stock exhausted");

  const after = (await pool.query("SELECT stock FROM shoes_products WHERE id = $1", [productId])).rows[0];
  assert.ok(Number(after.stock) >= 0, "stock must not go negative");
});

test("gift card cannot be double-spent across parallel orders", async () => {
  const buy = await api(base, "POST", "/me/gift-cards/purchase", {
    token: alice,
    body: { amountCents: 2500 },
  });
  assert.equal(buy.status, 201);
  const code = buy.body.card.code;

  const orderBody = (email) => ({
    customer: customer({ email }),
    items: [{ id: 2, size: 42, quantity: 1 }],
    paymentMethod: "demo",
    giftCardCode: code,
  });

  const [a, b] = await Promise.all([
    api(base, "POST", "/orders", { token: alice, body: orderBody("dbi-alice@example.test") }),
    api(base, "POST", "/orders", { token: bob, body: orderBody("dbi-bob@example.test") }),
  ]);

  const successes = [a, b].filter((r) => r.status === 201).length;
  assert.equal(successes, 1, "only one order should redeem the same gift card balance");

  const bal = await pool.query("SELECT balance_cents FROM shoes_gift_cards WHERE code_last4 = $1", [code.slice(-4)]);
  assert.ok(Number(bal.rows[0]?.balance_cents ?? 0) >= 0);
});

test("transaction rollback: invalid product id does not deduct stock", async () => {
  const productId = 6;
  const before = (await pool.query("SELECT stock FROM shoes_products WHERE id = $1", [productId])).rows[0].stock;
  const bad = await api(base, "POST", "/orders", {
    token: alice,
    body: {
      customer: customer({ email: "dbi-alice@example.test" }),
      items: [{ id: 99999, size: 42, quantity: 1 }],
      paymentMethod: "demo",
    },
  });
  assert.notEqual(bad.status, 201);
  const after = (await pool.query("SELECT stock FROM shoes_products WHERE id = $1", [productId])).rows[0].stock;
  assert.equal(Number(after), Number(before));
});

test("daily rotation PostgreSQL fallback row is consistent", async () => {
  const a = await api(base, "GET", "/catalog/daily-rotation");
  const b = await api(base, "GET", "/catalog/daily-rotation");
  assert.equal(a.status, 200);
  assert.equal(a.body.rotation.heroProductId, b.body.rotation.heroProductId);
  const { rows } = await pool.query("SELECT date_key FROM shoes_daily_rotation LIMIT 1");
  assert.ok(rows[0]?.date_key);
});