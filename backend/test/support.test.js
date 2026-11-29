"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { pool, resetDb, startServer, api, tokenFor } = require("./helpers");

let server;
let base;
const alice = tokenFor("firebase", "support-alice", "alice-support@example.test");
const admin = tokenFor("firebase", "support-admin", "admin-support@example.test");

test.before(async () => {
  await resetDb();
  ({ server, base } = await startServer());
  await api(base, "GET", "/admin/me", { token: admin });
  await pool.query("UPDATE shoes_users SET role = 'admin' WHERE firebase_uid = 'support-admin'");
});

test.after(async () => {
  server?.close();
  await pool.end();
});

test("live support guest thread, messaging, and admin replies", async () => {
  const open = await api(base, "POST", "/support/threads", {
    body: { guestName: "Guest Shopper", guestEmail: "guest@example.test" },
  });
  assert.equal(open.status, 201);
  assert.ok(open.body.thread.id);
  assert.ok(open.body.thread.guestToken);
  const threadId = open.body.thread.id;
  const guestToken = open.body.thread.guestToken;

  const status = await api(base, "GET", "/support/status");
  assert.equal(status.status, 200);

  const hello = await api(base, "POST", `/support/threads/${threadId}/messages`, {
    body: { body: "Do you ship to Ukraine?", guestToken },
  });
  assert.equal(hello.status, 201);
  assert.equal(hello.body.message.role, "customer");

  const listed = await api(base, "GET", `/admin/support/threads`, { token: admin });
  assert.equal(listed.status, 200);
  assert.ok(listed.body.threads.some((t) => t.id === threadId));
  assert.equal(listed.body.threads.find((t) => t.id === threadId).unread, 1);

  const presence = await api(base, "PUT", "/admin/support/presence", {
    token: admin,
    body: { online: true },
  });
  assert.equal(presence.status, 200);
  assert.equal(presence.body.online, true);

  const reply = await api(base, "POST", `/admin/support/threads/${threadId}/messages`, {
    token: admin,
    body: { body: "Yes — worldwide shipping is available." },
  });
  assert.equal(reply.status, 201);
  assert.equal(reply.body.message.role, "admin");

  const transcript = await api(base, "GET", `/support/threads/${threadId}/messages`, {
    headers: { "x-support-token": guestToken },
  });
  assert.equal(transcript.status, 200);
  assert.ok(transcript.body.messages.some((m) => m.role === "admin"));

  const signedIn = await api(base, "POST", "/support/threads", { token: alice });
  assert.equal(signedIn.status, 201);
  const aliceThread = signedIn.body.thread.id;

  const again = await api(base, "POST", "/support/threads", { token: alice });
  assert.equal(again.status, 201);
  assert.equal(again.body.thread.id, aliceThread);

  const closed = await api(base, "PATCH", `/admin/support/threads/${threadId}`, {
    token: admin,
    body: { status: "closed" },
  });
  assert.equal(closed.status, 200);
});