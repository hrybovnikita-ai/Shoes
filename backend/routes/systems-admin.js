"use strict";

const router = require("express").Router();
const requireAdmin = require("../middleware/requireAdmin");
const { rateLimit } = require("../lib/rateLimit");
const { wrap } = require("../commerce/common");
const health = require("../health/service");
const fraud = require("../fraud/service");
const audit = require("../audit/general");
const backup = require("../backup/service");
const cache = require("../cache/service");
const { cacheMetrics } = require("../commerce/redis");
const httpErrors = require("../security/httpErrors");
const securityAudit = require("../security/audit");

const read = rateLimit({ name: "systems-admin-read", windowMs: 60_000, max: 120 });
const write = rateLimit({ name: "systems-admin-write", windowMs: 60_000, max: 40 });

router.use(...requireAdmin);

router.get(
  "/systems/monitoring",
  read,
  wrap(async (req, res) => {
    const [readiness, snapshots, secSummary] = await Promise.all([
      health.buildReadiness(),
      health.recentSnapshots(30),
      securityAudit.summary(),
    ]);
    res.json({
      success: true,
      readiness,
      snapshots,
      cache: { metrics: cacheMetrics(), ttl: cache.TTL },
      errors: httpErrors.snapshot(),
      security: secSummary,
    });
  })
);

router.get(
  "/systems/fraud",
  read,
  wrap(async (req, res) => {
    const list = await fraud.listCases({
      status: req.query.status || "open",
      limit: req.query.limit,
      offset: req.query.offset,
    });
    res.json({ success: true, ...list });
  })
);

router.patch(
  "/systems/fraud/:id",
  write,
  wrap(async (req, res) => {
    const updated = await fraud.reviewCase(Number(req.params.id), req.user.id, {
      status: req.body?.status,
      notes: req.body?.notes,
    });
    if (!updated) return res.status(404).json({ success: false, message: "Case not found" });
    audit.fromRequest(req, "fraud.review", { entityType: "fraud_case", entityId: String(req.params.id) });
    res.json({ success: true, case: updated });
  })
);

router.get(
  "/systems/audit",
  read,
  wrap(async (req, res) => {
    const result = await audit.search({
      q: req.query.q,
      action: req.query.action,
      actorRole: req.query.role,
      severity: req.query.severity,
      limit: req.query.limit,
      offset: req.query.offset,
    });
    res.json({ success: true, ...result });
  })
);

router.get(
  "/systems/audit/export",
  read,
  wrap(async (req, res) => {
    const csv = await audit.exportCsv({
      q: req.query.q,
      action: req.query.action,
      actorRole: req.query.role,
      severity: req.query.severity,
    });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="shoes-audit.csv"');
    res.send(csv);
  })
);

router.get(
  "/systems/backups",
  read,
  wrap(async (req, res) => {
    res.json({ success: true, backups: await backup.listRuns(Number(req.query.limit) || 20) });
  })
);

router.post(
  "/systems/backups/run",
  write,
  wrap(async (req, res) => {
    audit.fromRequest(req, "backup.run", { severity: "info" });
    const result = await backup.createBackupRun();
    res.status(result.status === "failed" ? 500 : 200).json({ success: result.status !== "failed", ...result });
  })
);

router.post(
  "/systems/backups/verify",
  write,
  wrap(async (req, res) => {
    const result = await backup.verifyLatest();
    res.json({ success: Boolean(result.ok), ...result });
  })
);

router.post(
  "/systems/cache/invalidate",
  write,
  wrap(async (req, res) => {
    const scope = req.body?.scope || "all";
    if (scope === "products") await cache.invalidateProducts();
    else if (scope === "search") await cache.invalidateSearch();
    else if (scope === "recommendations") await cache.invalidateRecommendations();
    else await cache.invalidateAll();
    audit.fromRequest(req, "cache.invalidate", { meta: { scope } });
    res.json({ success: true, scope });
  })
);

module.exports = router;