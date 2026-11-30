"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { pool, resetDb, startServer, api, tokenFor } = require("./helpers");
const community = require("../community/service");

const TINY_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

let server;
let base;
const alice = tokenFor("firebase", "cm-alice", "alice-cm@example.test");
const admin = tokenFor("firebase", "cm-admin", "admin-cm@example.test");

test.before(async () => {
  await resetDb();
  ({ server, base } = await startServer());
  await api(base, "GET", "/admin/me", { token: admin });
  await pool.query("UPDATE shoes_users SET role = 'admin' WHERE firebase_uid = 'cm-admin'");
});

test.after(async () => {
  server?.close();
  await pool.end();
});

test("community tables ready after migration", async () => {
  assert.equal(await community.tablesReady(), true);
});

test("community feed is public and profile auto-creates on post", async () => {
  const feed0 = await api(base, "GET", "/community/feed");
  assert.equal(feed0.status, 200);
  assert.ok(Array.isArray(feed0.body.posts));

  const created = await api(base, "POST", "/community/posts", {
    token: alice,
    body: { caption: "On-feet Jordan heat", image: TINY_PNG },
  });
  assert.equal(created.status, 201);
  assert.ok(created.body.post?.id);

  const feed1 = await api(base, "GET", "/community/feed", { token: alice });
  assert.ok(feed1.body.posts.some((p) => p.id === created.body.post.id));
  assert.equal(feed1.body.posts.find((p) => p.id === created.body.post.id).liked, false);

  const like = await api(base, "POST", `/community/posts/${created.body.post.id}/like`, { token: alice });
  assert.equal(like.status, 200);
  assert.equal(like.body.liked, true);
});

test("community search and admin reports list", async () => {
  const search = await api(base, "GET", "/community/search?q=jordan");
  assert.equal(search.status, 200);
  assert.ok(search.body.posts.length >= 1);

  const reports = await api(base, "GET", "/admin/community/reports", { token: admin });
  assert.equal(reports.status, 200);
  assert.ok(Array.isArray(reports.body.reports));
});