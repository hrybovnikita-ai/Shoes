"use strict";

const router = require("express").Router();
const requireAdmin = require("../middleware/requireAdmin");
const { rateLimit } = require("../lib/rateLimit");
const { wrap } = require("../commerce/common");
const outbox = require("../events/outbox");
const promotions = require("../promotions/engine");
const cache = require("../cache/service");
const jobs = require("../jobs/service");
const eventProcessor = require("../events/processor");
const { cacheMetrics } = require("../commerce/redis");

const read = rateLimit({ name: "platform-advanced-read", windowMs: 60_000, max: 120 });
const write = rateLimit({ name: "platform-advanced-write", windowMs: 60_000, max: 40 });

router.use(...requireAdmin);

router.get(
  "/platform/overview",
  read,
  wrap(async (req, res) => {
    const [pending, promos, jobRows, metrics] = await Promise.all([
      outbox.listPending({ limit: 10 }),
      promotions.adminList(),
      jobs.listJobs({ limit: 15 }),
      Promise.resolve(cacheMetrics()),
    ]);
    res.json({
      success: true,
      events: { pending: pending.length },
      promotions: { active: promos.filter((p) => p.active).length, total: promos.length },
      jobs: { recent: jobRows },
      cache: metrics,
    });
  })
);

router.get(
  "/platform/events/history",
  read,
  wrap(async (req, res) => {
    const history = await outbox.listHistory({
      limit: Number(req.query.limit) || 50,
      eventType: req.query.type || null,
    });
    res.json({ success: true, events: history });
  })
);

router.post(
  "/platform/events/process",
  write,
  wrap(async (req, res) => {
    const result = await eventProcessor.processBatch(Number(req.body?.limit) || 25);
    res.json({ success: true, ...result });
  })
);

router.get(
  "/platform/promotions",
  read,
  wrap(async (req, res) => {
    res.json({ success: true, promotions: await promotions.adminList() });
  })
);

router.post(
  "/platform/promotions",
  write,
  wrap(async (req, res) => {
    const promo = await promotions.adminUpsert(req.body || {});
    await cache.invalidateAll();
    res.status(201).json({ success: true, promotion: promo });
  })
);

router.patch(
  "/platform/promotions/:id",
  write,
  wrap(async (req, res) => {
    const promo = await promotions.adminUpsert({ ...req.body, id: req.params.id });
    await cache.invalidateAll();
    res.json({ success: true, promotion: promo });
  })
);

router.get(
  "/platform/cache",
  read,
  wrap(async (req, res) => {
    res.json({
      success: true,
      metrics: cacheMetrics(),
      ttl: cache.TTL,
    });
  })
);

router.post(
  "/platform/cache/invalidate",
  write,
  wrap(async (req, res) => {
    const scope = req.body?.scope || "all";
    if (scope === "products") await cache.invalidateProducts();
    else if (scope === "search") await cache.invalidateSearch();
    else if (scope === "recommendations") await cache.invalidateRecommendations();
    else await cache.invalidateAll();
    res.json({ success: true, scope });
  })
);

router.get(
  "/platform/jobs",
  read,
  wrap(async (req, res) => {
    const list = await jobs.listJobs({ limit: Number(req.query.limit) || 40, status: req.query.status });
    res.json({ success: true, jobs: list });
  })
);

router.post(
  "/platform/jobs/tick",
  write,
  wrap(async (req, res) => {
    const result = await jobs.tick();
    res.json({ success: true, ...result });
  })
);

module.exports = router;