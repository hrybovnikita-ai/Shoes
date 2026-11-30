"use strict";

const router = require("express").Router();
const requireAdmin = require("../middleware/requireAdmin");
const { requireAuth } = require("../firebaseAdmin");
const { rateLimit } = require("../lib/rateLimit");
const { wrap } = require("../commerce/common");
const service = require("./service");

const read = rateLimit({ name: "safety-read", windowMs: 60_000, max: 200 });
const write = rateLimit({ name: "safety-write", windowMs: 60_000, max: 30 });

router.get(
  "/safety/policy",
  read,
  wrap(async (_req, res) => {
    const stats = await service.stats().catch(() => ({}));
    res.json({ success: true, policy: service.policy(), stats });
  })
);

router.get(
  "/me/safety/reports",
  read,
  requireAuth,
  wrap(async (req, res) => {
    res.json({ success: true, reports: await service.listMyReports(req.user) });
  })
);

router.post(
  "/me/safety/reports",
  write,
  requireAuth,
  wrap(async (req, res) => {
    const report = await service.createReport(req.user, req.body || {}, req);
    res.status(201).json({ success: true, report });
  })
);

router.post(
  "/me/safety/reports/:id/appeal",
  write,
  requireAuth,
  wrap(async (req, res) => {
    res.json({ success: true, report: await service.fileAppeal(req.user, Number(req.params.id), req.body || {}) });
  })
);

router.get(
  "/me/safety/blocks",
  read,
  requireAuth,
  wrap(async (req, res) => {
    res.json({ success: true, blocks: await service.listBlocks(req.user) });
  })
);

router.post(
  "/me/safety/blocks/:userId",
  write,
  requireAuth,
  wrap(async (req, res) => {
    res.json({ success: true, ...(await service.blockUser(req.user, req.params.userId, req)) });
  })
);

router.delete(
  "/me/safety/blocks/:userId",
  write,
  requireAuth,
  wrap(async (req, res) => {
    res.json({ success: true, ...(await service.unblockUser(req.user, req.params.userId)) });
  })
);

router.get(
  "/admin/safety/reports",
  read,
  ...requireAdmin,
  wrap(async (_req, res) => {
    res.json({ success: true, reports: await service.listAdminReports() });
  })
);

router.patch(
  "/admin/safety/reports/:id",
  write,
  ...requireAdmin,
  wrap(async (req, res) => {
    res.json({ success: true, report: await service.adminResolve(req.user, Number(req.params.id), req.body || {}) });
  })
);

module.exports = router;