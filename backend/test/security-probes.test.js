"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { resetDb, startServer, api, tokenFor, customer, pool } = require("./helpers");
const { supertest } = require("./helpers-supertest");

let server;
let base;
const alice = tokenFor("firebase", "sec-alice", "sec-alice@example.test");
const admin = tokenFor("firebase", "sec-admin", "sec-admin@example.test");

test.before(async () => {
  await resetDb();
  ({ server, base } = await startServer());
  await api(base, "GET", "/admin/me", { token: admin });
  await pool.query("UPDATE shoes_users SET role = 'admin' WHERE firebase_uid = 'sec-admin'");
});

test.after(async () => {
  server?.close();
});

test("SQL injection probes on search do not error or leak", async () => {
  const payloads = [`' OR 1=1--`, `"; DROP TABLE shoes_products;--`, `%27`];
  for (const q of payloads) {
    const r = await api(base, "GET", `/products?search=${encodeURIComponent(q)}`);
    assert.ok([200, 400].includes(r.status));
    assert.ok(!String(r.body?.text || "").includes("syntax error"));
  }
});

test("price manipulation in client payload is ignored by server totals", async () => {
  const quote = await api(base, "POST", "/cart/quote", {
    body: {
      items: [{ id: 1, size: 42, quantity: 1, unitPriceCents: 1 }],
      promoCode: "",
    },
  });
  assert.equal(quote.status, 200);
  assert.ok(quote.body.totals.totalCents > 100);

  const order = await api(base, "POST", "/orders", {
    token: alice,
    body: {
      customer: customer({ email: "sec-alice@example.test" }),
      items: [{ id: 1, size: 42, quantity: 1, price: 0.01 }],
      paymentMethod: "demo",
    },
  });
  assert.equal(order.status, 201);
  assert.ok(Number(order.body.order.total) > 1);
});

test("broken access control: admin routes reject customers", async () => {
  assert.equal((await api(base, "GET", "/admin/orders", { token: alice })).status, 403);
  assert.equal((await api(base, "PATCH", "/admin/orders/SH-fake/fulfillment", { token: alice, body: { status: "shipped" } })).status, 403);
});

test("CORS blocks untrusted origins on preflight", async () => {
  const r = await api(base, "OPTIONS", "/products", {
    headers: {
      Origin: "https://evil-phish.example",
      "Access-Control-Request-Method": "GET",
    },
    raw: true,
  });
  assert.ok([204, 403, 200].includes(r.status));
  const acao = r.headers.get("access-control-allow-origin");
  assert.notEqual(acao, "https://evil-phish.example");
});

test("unauthenticated sensitive writes return 401", async () => {
  assert.equal((await api(base, "POST", "/me/notifications/mark-all-read")).status, 401);
  assert.equal((await api(base, "DELETE", "/me/notifications/1")).status, 401);
});

test("Supertest XSS payload in review is stored safely", async () => {
  const xss = '<script>alert("xss")</script> extra copy for length.';
  const res = await supertest()
    .post("/api/products/1/reviews")
    .set("Authorization", `Bearer ${alice}`)
    .send({ rating: 5, body: xss });
  assert.equal(res.status, 400);
});