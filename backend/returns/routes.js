"use strict";

const router = require("express").Router();
const { requireAuth, optionalAuth } = require("../firebaseAdmin");
const requireAdmin = require("../middleware/requireAdmin");
const { rateLimit } = require("../lib/rateLimit");
const { wrap, CommerceError } = require("../commerce/common");
const searchInsights = require("../commerce/searchInsights");
const search = require("../commerce/search");
const service = require("./service");

const read = rateLimit({ name: "returns-read", windowMs: 60_000, max: 180 });
const write = rateLimit({ name: "returns-write", windowMs: 60_000, max: 40 });

router.use((req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

function deviceKey(req) {
  return searchInsights.deviceKeyFromHeader(req.get("x-shoes-device") || "");
}

router.get(
  "/search/insights",
  read,
  optionalAuth,
  wrap(async (req, res) => {
    const [popular, recent, suggestions] = await Promise.all([
      searchInsights.popularSearches(),
      searchInsights.recentSearches({
        userId: req.user?.id,
        deviceKey: deviceKey(req),
      }),
      req.query.q
        ? searchInsights.querySuggestions(req.query.q)
        : Promise.resolve([]),
    ]);
    res.json({ success: true, popular, recent, suggestions, engine: "postgresql" });
  })
);

router.post(
  "/search/events",
  write,
  optionalAuth,
  wrap(async (req, res) => {
    const result = await searchInsights.recordSearch({
      query: req.body?.q,
      userId: req.user?.id,
      deviceKey: deviceKey(req),
    });
    res.status(result.recorded ? 201 : 200).json({ success: true, ...result });
  })
);

router.get(
  "/search/suggest",
  read,
  wrap(async (req, res) => {
    const q = String(req.query.q || "").trim();
    const [productResult, suggestions] = await Promise.all([
      q ? search.search({ ...req.query, limit: Math.min(Number(req.query.limit) || 8, 12) }) : { products: [], count: 0, engine: "postgresql" },
      q ? searchInsights.querySuggestions(q, 6) : Promise.resolve([]),
    ]);
    res.json({
      success: true,
      products: productResult.products,
      count: productResult.count,
      engine: productResult.engine,
      suggestions,
    });
  })
);

router.get(
  "/me/returns",
  read,
  requireAuth,
  wrap(async (req, res) => {
    const returns = await service.listForUser(req.user.id);
    res.json({ success: true, returns });
  })
);

router.get(
  "/me/returns/:id",
  read,
  requireAuth,
  wrap(async (req, res) => {
    const item = await service.getForUser(req.user.id, req.params.id);
    res.json({ success: true, return: item });
  })
);

router.get(
  "/me/orders/:orderId/return-eligibility",
  read,
  requireAuth,
  wrap(async (req, res) => {
    const data = await service.eligibility(req.params.orderId, req.user.id);
    res.json({ success: true, ...data });
  })
);

router.post(
  "/me/returns",
  write,
  requireAuth,
  wrap(async (req, res) => {
    const created = await service.createRequest(req.user, req.body || {});
    res.status(201).json({ success: true, return: created });
  })
);

router.post(
  "/me/returns/:id/cancel",
  write,
  requireAuth,
  wrap(async (req, res) => {
    const updated = await service.cancelForUser(req.user.id, req.params.id);
    res.json({ success: true, return: updated });
  })
);

router.get(
  "/admin/returns",
  read,
  ...requireAdmin,
  wrap(async (req, res) => {
    const returns = await service.listAdmin();
    res.json({ success: true, returns });
  })
);

router.patch(
  "/admin/returns/:id",
  write,
  ...requireAdmin,
  wrap(async (req, res) => {
    if (!req.body?.action) throw new CommerceError("action is required");
    const updated = await service.adminAction(req.user, req.params.id, req.body);
    res.json({ success: true, return: updated });
  })
);

module.exports = router;