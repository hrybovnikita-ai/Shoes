"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { resetDb, startServer, api, tokenFor, customer, pool } = require("./helpers");
const notifications = require("../notifications/service");
const eventProcessor = require("../events/processor");

test("notification center API", async () => {
  await resetDb();
  const { server, base } = await startServer();
  const alice = tokenFor("firebase", "alice-notif", "alice-notif@example.test", { name: "Alice" });

  assert.equal((await api(base, "GET", "/me/notifications")).status, 401);

  const initial = await api(base, "GET", "/me/notifications", { token: alice });
  assert.equal(initial.status, 200);
  assert.ok(Array.isArray(initial.body.notifications));

  const order = await api(base, "POST", "/orders", {
    token: alice,
    body: {
      items: [{ id: 1, size: 42, quantity: 1 }],
      customer: customer({ email: "alice-notif@example.test" }),
      paymentMethod: "demo",
    },
  });
  assert.equal(order.status, 201);

  await eventProcessor.processBatch(10);

  const list = await api(base, "GET", "/me/notifications", { token: alice });
  assert.equal(list.status, 200);
  assert.ok(list.body.notifications.length >= 2, "order + payment notifications expected");
  assert.ok(list.body.unreadCount >= 2);

  const first = list.body.notifications[0];
  const mark = await api(base, "PATCH", `/me/notifications/${first.id}/read`, { token: alice });
  assert.equal(mark.status, 200);
  assert.equal(mark.body.notification.read, true);

  const all = await api(base, "POST", "/me/notifications/mark-all-read", { token: alice });
  assert.equal(all.status, 200);
  assert.equal(all.body.unreadCount, 0);

  const dup = await notifications.create(pool, {
    userId: (await pool.query(`SELECT id FROM shoes_users WHERE email=$1`, ["alice-notif@example.test"])).rows[0].id,
    category: "order",
    title: "Duplicate",
    body: "Should not duplicate",
    idempotencyKey: `notify:order.created:${order.body.order.id}`,
  });
  assert.equal(dup.duplicate, true);

  const prefs = await api(base, "GET", "/me/notification-preferences", { token: alice });
  assert.equal(prefs.status, 200);
  assert.ok(prefs.body.preferences.order);

  const up = await api(base, "PUT", "/me/notification-preferences", {
    token: alice,
    body: { preferences: { order: { inApp: false, email: false } } },
  });
  assert.equal(up.status, 200);
  assert.equal(up.body.preferences.order.inApp, false);

  const bob = tokenFor("firebase", "bob-notif", "bob-notif@example.test");
  const foreign = await api(base, "PATCH", `/me/notifications/${first.id}/read`, { token: bob });
  assert.equal(foreign.status, 404);

  server.close();
});