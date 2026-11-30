"use strict";

const router = require("express").Router();
const requireAdmin = require("../middleware/requireAdmin");
const { requireAuth, optionalAuth } = require("../firebaseAdmin");
const { rateLimit } = require("../lib/rateLimit");
const { wrap } = require("../commerce/common");
const service = require("./service");

const read = rateLimit({ name: "drops-read", windowMs: 60_000, max: 200 });
const write = rateLimit({ name: "drops-write", windowMs: 60_000, max: 50 });

router.get(
  "/drops",
  read,
  optionalAuth,
  wrap(async (req, res) => {
    const drops = await service.listCalendar({ status: req.query.status });
    res.json({ success: true, drops });
  })
);

router.get(
  "/drops/:slugOrId",
  read,
  optionalAuth,
  wrap(async (req, res) => {
    const drop = await service.getDrop(req.params.slugOrId, req.user?.id);
    res.json({ success: true, drop });
  })
);

router.get(
  "/me/drops/waitlist",
  read,
  requireAuth,
  wrap(async (req, res) => {
    res.json({ success: true, waitlist: await service.myWaitlist(req.user) });
  })
);

router.post(
  "/me/drops/:id/waitlist",
  write,
  requireAuth,
  wrap(async (req, res) => {
    res.json({ success: true, drop: await service.joinWaitlist(req.user, Number(req.params.id)) });
  })
);

router.delete(
  "/me/drops/:id/waitlist",
  write,
  requireAuth,
  wrap(async (req, res) => {
    res.json({ success: true, drop: await service.leaveWaitlist(req.user, Number(req.params.id)) });
  })
);

router.post(
  "/admin/drops",
  write,
  ...requireAdmin,
  wrap(async (req, res) => {
    const drop = await service.adminUpsert(req.user, req.body || {});
    res.status(201).json({ success: true, drop });
  })
);

router.put(
  "/admin/drops/:id",
  write,
  ...requireAdmin,
  wrap(async (req, res) => {
    const drop = await service.adminUpsert(req.user, { ...req.body, id: Number(req.params.id) });
    res.json({ success: true, drop });
  })
);

module.exports = router;