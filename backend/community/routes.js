"use strict";

const router = require("express").Router();
const { requireAuth, optionalAuth } = require("../firebaseAdmin");
const requireAdmin = require("../middleware/requireAdmin");
const { rateLimit } = require("../lib/rateLimit");
const { wrap, CommerceError } = require("../commerce/common");
const { validateBody } = require("../lib/validation");
const service = require("./service");

const read = rateLimit({ name: "community-read", windowMs: 60_000, max: 200 });
const write = rateLimit({ name: "community-write", windowMs: 60_000, max: 40 });

router.get(
  "/community/feed",
  read,
  optionalAuth,
  wrap(async (req, res) => {
    const posts = await service.feed({
      limit: req.query.limit,
      offset: req.query.offset,
      viewerId: req.user?.id,
    });
    res.json({ success: true, posts });
  })
);

router.get(
  "/community/trending",
  read,
  optionalAuth,
  wrap(async (req, res) => {
    const posts = await service.trending(Number(req.query.limit) || 12, req.user?.id);
    res.json({ success: true, posts });
  })
);

router.get(
  "/community/search",
  read,
  optionalAuth,
  wrap(async (req, res) => {
    const posts = await service.searchPosts(req.query.q);
    res.json({ success: true, posts });
  })
);

router.get(
  "/community/profiles/:handle",
  read,
  optionalAuth,
  wrap(async (req, res) => {
    const data = await service.getProfileByHandle(req.params.handle, req.user?.id);
    res.json({ success: true, ...data });
  })
);

router.get(
  "/community/posts/:id/comments",
  read,
  wrap(async (req, res) => {
    res.json({ success: true, comments: await service.listComments(req.params.id) });
  })
);

router.get(
  "/me/community/profile",
  read,
  requireAuth,
  wrap(async (req, res) => {
    res.json({ success: true, profile: await service.ensureProfile(req.user) });
  })
);

router.put(
  "/me/community/profile",
  write,
  requireAuth,
  wrap(async (req, res) => {
    res.json({ success: true, profile: await service.updateProfile(req.user, req.body || {}) });
  })
);

router.post(
  "/community/posts",
  write,
  requireAuth,
  validateBody({ caption: { type: "string", max: 2000, optional: true } }),
  wrap(async (req, res) => {
    const post = await service.createPost(req.user, { ...req.body, caption: req.validated.caption || "" });
    res.status(201).json({ success: true, post });
  })
);

router.post(
  "/community/posts/:id/like",
  write,
  requireAuth,
  wrap(async (req, res) => {
    res.json({ success: true, ...(await service.toggleLike(req.user, req.params.id)) });
  })
);

router.post(
  "/community/posts/:id/bookmark",
  write,
  requireAuth,
  wrap(async (req, res) => {
    res.json({ success: true, ...(await service.toggleBookmark(req.user, req.params.id)) });
  })
);

router.post(
  "/community/posts/:id/comments",
  write,
  requireAuth,
  validateBody({ body: { type: "string", max: 1200 } }),
  wrap(async (req, res) => {
    const comment = await service.addComment(req.user, req.params.id, req.validated);
    res.status(201).json({ success: true, comment });
  })
);

router.post(
  "/community/profiles/:handle/follow",
  write,
  requireAuth,
  wrap(async (req, res) => {
    res.json({ success: true, ...(await service.toggleFollow(req.user, req.params.handle)) });
  })
);

router.post(
  "/community/posts/:id/report",
  write,
  requireAuth,
  validateBody({ reason: { type: "string", max: 200 } }),
  wrap(async (req, res) => {
    res.json({ success: true, ...(await service.reportPost(req.user, req.params.id, req.validated)) });
  })
);

router.patch(
  "/admin/community/posts/:id",
  write,
  ...requireAdmin,
  wrap(async (req, res) => {
    res.json({ success: true, ...(await service.adminModerate(req.user, req.params.id, req.body || {})) });
  })
);

router.get(
  "/admin/community/reports",
  read,
  ...requireAdmin,
  wrap(async (req, res) => {
    res.json({ success: true, reports: await service.adminReports() });
  })
);

module.exports = router;