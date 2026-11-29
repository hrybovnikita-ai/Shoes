"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { resetDb, startServer, api } = require("./helpers");
const { kyivDateKey } = require("../rotation/kyiv");
const { computeRotation, getDailyRotation } = require("../rotation/service");

test("daily rotation API is deterministic per Kyiv date", async () => {
  await resetDb();
  const { server, base } = await startServer();
  const dateKey = kyivDateKey();

  const a = await api(base, "GET", "/catalog/daily-rotation");
  assert.equal(a.status, 200);
  assert.equal(a.body.success, true);
  assert.equal(a.body.dateKey, dateKey);
  assert.ok(a.body.rotation?.heroProductId);
  assert.equal(a.body.rotation.featuredProductIds.length, 4);
  assert.equal(a.body.rotation.trendingProductIds.length, 4);
  assert.equal(a.body.rotation.promoSlides.length, 6);

  const b = await computeRotation(dateKey);
  assert.equal(b.heroProductId, a.body.rotation.heroProductId);
  assert.deepEqual(b.featuredProductIds, a.body.rotation.featuredProductIds);

  const c = await api(base, "GET", "/catalog/daily-rotation");
  assert.equal(c.body.rotation.heroProductId, a.body.rotation.heroProductId);

  server.close();
});