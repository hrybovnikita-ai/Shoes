"use strict";

const router = require("express").Router();
const { requireAuth, optionalAuth } = require("../firebaseAdmin");
const requireAdmin = require("../middleware/requireAdmin");
const { rateLimit } = require("../lib/rateLimit");
const { wrap, CommerceError, id } = require("../commerce/common");
const searchInsights = require("../commerce/searchInsights");
const warehouse = require("../warehouse/service");
const recommendations = require("../recommendations/service");
const cache = require("../cache/service");
const giftcards = require("../giftcards/service");
const audit = require("../security/audit");
const sessions = require("../security/sessions");

const read = rateLimit({ name: "platform-read", windowMs: 60_000, max: 240 });
const write = rateLimit({ name: "platform-write", windowMs: 60_000, max: 60 });

router.use((req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

function deviceKey(req) {
  return searchInsights.deviceKeyFromHeader(req.get("x-shoes-device") || "");
}

router.post(
  "/events/product-view",
  write,
  optionalAuth,
  wrap(async (req, res) => {
    const productId = id(req.body?.productId ?? req.body?.id);
    const result = await recommendations.recordView({
      productId,
      userId: req.user?.id,
      deviceKey: deviceKey(req),
    });
    res.status(result.recorded ? 201 : 200).json({ success: true, ...result });
  })
);

router.get(
  "/recommendations/for-you",
  read,
  optionalAuth,
  wrap(async (req, res) => {
    const exclude = String(req.query.exclude || "")
      .split(",")
      .map((v) => Number(v))
      .filter((n) => Number.isInteger(n));
    const products = await recommendations.scoreProducts({
      userId: req.user?.id,
      deviceKey: deviceKey(req),
      limit: req.query.limit ?? 12,
      excludeIds: exclude,
    });
    res.json({ success: true, products, engine: "local" });
  })
);

router.get(
  "/recommendations/similar/:productId",
  read,
  wrap(async (req, res) => {
    const limit = req.query.limit ?? 8;
    const products = await cache.cachedRecommendations(`similar:${req.params.productId}:${limit}`, () =>
      recommendations.similarProducts(id(req.params.productId), limit)
    );
    res.json({ success: true, products, engine: "local" });
  })
);

router.get('/recommendations/trending', read, wrap(async(req,res)=>{
  const limit = req.query.limit ?? 12;
  const products = await cache.cachedRecommendations(`trending:${limit}`, () => recommendations.trendingProducts(limit));
  res.json({success:true,products,engine:'local'});
}));

router.get(
  "/me/gift-cards",
  read,
  requireAuth,
  wrap(async (req, res) => {
    const cards = await giftcards.listForUser(req.user.id);
    res.json({ success: true, cards });
  })
);

router.post(
  "/me/gift-cards/purchase",
  write,
  requireAuth,
  wrap(async (req, res) => {
    const card = await giftcards.purchaseDemo(req.user, req.body || {});
    res.status(201).json({ success: true, card });
  })
);

router.post(
  "/me/gift-cards/lookup",
  write,
  requireAuth,
  wrap(async (req, res) => {
    const card = await giftcards.lookupByCode(req.body?.code, req.user.id);
    res.json({ success: true, card });
  })
);

router.get(
  "/me/devices",
  read,
  requireAuth,
  wrap(async (req, res) => {
    const devices = await sessions.listForUser(req.user.id);
    res.json({ success: true, devices });
  })
);

router.post(
  "/me/devices/:id/revoke",
  write,
  requireAuth,
  wrap(async (req, res) => {
    await sessions.revoke(req.user.id, Number(req.params.id));
    audit.fromRequest(req, "device_revoked", { meta: { deviceId: req.params.id } });
    res.json({ success: true });
  })
);

router.get(
  "/admin/warehouse/overview",
  read,
  ...requireAdmin,
  wrap(async (req, res) => {
    const [warehouses, alerts, movements, predictions] = await Promise.all([
      warehouse.listWarehouses(),
      warehouse.lowStockAlerts(),
      warehouse.movementHistory(60),
      warehouse.shortagePredictions(),
    ]);
    res.json({ success: true, warehouses, alerts, movements, predictions });
  })
);

router.patch(
  "/admin/warehouse/variants/:variantId",
  write,
  ...requireAdmin,
  wrap(async (req, res) => {
    const result = await warehouse.adjustVariant(req.user, Number(req.params.variantId), req.body || {});
    audit.fromRequest(req, "warehouse_adjust", { meta: result });
    res.json({ success: true, ...result });
  })
);

router.get(
  "/admin/security/overview",
  read,
  ...requireAdmin,
  wrap(async (req, res) => {
    const [summary, events] = await Promise.all([audit.summary(), audit.recent(100)]);
    res.json({ success: true, summary, events });
  })
);

module.exports = router;