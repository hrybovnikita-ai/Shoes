"use strict";

const router = require("express").Router();
const { requireAuth, optionalAuth } = require("../firebaseAdmin");
const { rateLimit } = require("../lib/rateLimit");
const { wrap } = require("../commerce/common");
const service = require("./service");

const read = rateLimit({ name: "swap-read", windowMs: 60_000, max: 200 });
const write = rateLimit({ name: "swap-write", windowMs: 60_000, max: 40 });

router.get(
  "/swap/listings",
  read,
  optionalAuth,
  wrap(async (req, res) => {
    const listings = await service.listPublic({
      productId: req.query.productId,
      sizeEu: req.query.sizeEu || req.query.size,
      limit: req.query.limit,
      offset: req.query.offset,
    });
    res.json({ success: true, listings });
  })
);

router.get(
  "/me/swap/listings",
  read,
  requireAuth,
  wrap(async (req, res) => {
    res.json({ success: true, listings: await service.listMyListings(req.user) });
  })
);

router.get(
  "/me/swap/offers",
  read,
  requireAuth,
  wrap(async (req, res) => {
    res.json({ success: true, offers: await service.listMyOffers(req.user) });
  })
);

router.post(
  "/me/swap/listings",
  write,
  requireAuth,
  wrap(async (req, res) => {
    const listing = await service.createListing(req.user, req.body || {}, req);
    res.status(201).json({ success: true, listing });
  })
);

router.post(
  "/me/swap/listings/:id/cancel",
  write,
  requireAuth,
  wrap(async (req, res) => {
    res.json({ success: true, listing: await service.cancelListing(req.user, Number(req.params.id)) });
  })
);

router.post(
  "/me/swap/listings/:id/offers",
  write,
  requireAuth,
  wrap(async (req, res) => {
    const offer = await service.createOffer(req.user, Number(req.params.id), req.body || {}, req);
    res.status(201).json({ success: true, offer });
  })
);

router.patch(
  "/me/swap/offers/:id",
  write,
  requireAuth,
  wrap(async (req, res) => {
    res.json({
      success: true,
      offer: await service.decideOffer(req.user, Number(req.params.id), req.body?.action, req),
    });
  })
);

module.exports = router;