"use strict";

const router = require("express").Router();
const { requireAuth } = require("../firebaseAdmin");
const { rateLimit } = require("../lib/rateLimit");
const { wrap } = require("../commerce/common");
const { validateBody } = require("../lib/validation");
const loyalty = require("../loyalty/service");

const read = rateLimit({ name: "loyalty-read", windowMs: 60_000, max: 120 });
const write = rateLimit({ name: "loyalty-write", windowMs: 60_000, max: 30 });

router.get(
  "/me/loyalty",
  read,
  requireAuth,
  wrap(async (req, res) => {
    const account = await loyalty.getAccount(req.user.id);
  if (!account) return res.status(503).json({ success: false, message: "Loyalty program is not available yet." });
    const ledger = await loyalty.listLedger(req.user.id, Number(req.query.limit) || 30);
    res.json({ success: true, account, ledger });
  })
);

router.post(
  "/me/loyalty/redeem",
  write,
  requireAuth,
  validateBody({ points: { type: "int", min: 50 } }),
  wrap(async (req, res) => {
    try {
      const result = await loyalty.redeemPoints(req.user.id, req.validated.points);
      res.json({ success: true, ...result });
    } catch (err) {
      res.status(err.status || 500).json({ success: false, message: err.message });
    }
  })
);

module.exports = router;