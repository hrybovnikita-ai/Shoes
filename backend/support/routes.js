"use strict";

const router = require("express").Router();
const { requireAuth, optionalAuth } = require("../firebaseAdmin");
const requireAdmin = require("../middleware/requireAdmin");
const { rateLimit } = require("../lib/rateLimit");
const { wrap, CommerceError } = require("../commerce/common");
const service = require("./service");

const read = rateLimit({ name: "support-read", windowMs: 60_000, max: 180 });
const write = rateLimit({ name: "support-write", windowMs: 60_000, max: 60 });

router.use((req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

function guestTokenFromReq(req) {
  return req.get("x-support-token") || req.body?.guestToken || null;
}

router.get(
  "/support/status",
  read,
  wrap(async (_req, res) => {
    res.json({ success: true, ...(await service.publicStatus()) });
  })
);

router.post(
  "/support/threads",
  write,
  optionalAuth,
  wrap(async (req, res) => {
    if (req.user) {
      const thread = await service.openThread({ user: req.user });
      return res.status(201).json({ success: true, thread });
    }
    const guestName = req.body?.guestName;
    const guestEmail = req.body?.guestEmail;
    if (!guestName || !guestEmail) {
      throw new CommerceError("Sign in or provide name and email for guest chat");
    }
    const thread = await service.openThread({ guestName, guestEmail });
    res.status(201).json({ success: true, thread });
  })
);

router.get(
  "/support/threads/current",
  read,
  requireAuth,
  wrap(async (req, res) => {
    const thread = await service.findOpenThreadForUser(req.user.id);
    if (!thread) return res.json({ success: true, thread: null });
    res.json({ success: true, thread: service.summarizeThread(thread, { includeGuestToken: false }) });
  })
);

router.get(
  "/support/threads/:id/messages",
  read,
  optionalAuth,
  wrap(async (req, res) => {
    const guestToken = guestTokenFromReq(req);
    if (!req.user && !guestToken) throw new CommerceError("Authentication required", 401);
    const messages = await service.listMessages(req.params.id, {
      user: req.user,
      guestToken,
      admin: false,
    });
    res.json({ success: true, messages });
  })
);

router.post(
  "/support/threads/:id/messages",
  write,
  optionalAuth,
  wrap(async (req, res) => {
    const guestToken = guestTokenFromReq(req);
    if (!req.user && !guestToken) throw new CommerceError("Authentication required", 401);
    const message = await service.sendMessage({
      threadId: req.params.id,
      body: req.body?.body,
      user: req.user,
      guestToken,
      asAdmin: false,
    });
    res.status(201).json({ success: true, message });
  })
);

router.post(
  "/support/threads/:id/read",
  write,
  optionalAuth,
  wrap(async (req, res) => {
    const guestToken = guestTokenFromReq(req);
    if (!req.user && !guestToken) throw new CommerceError("Authentication required", 401);
    await service.markRead({
      threadId: req.params.id,
      user: req.user,
      guestToken,
      asAdmin: false,
    });
    res.json({ success: true });
  })
);

router.get(
  "/me/support/summary",
  read,
  requireAuth,
  wrap(async (req, res) => {
    const summary = await service.unreadForCustomer(req.user.id);
    res.json({ success: true, ...summary });
  })
);

router.get(
  "/admin/support/summary",
  read,
  ...requireAdmin,
  wrap(async (_req, res) => {
    res.json({ success: true, ...(await service.unreadForAdmin()) });
  })
);

router.get(
  "/admin/support/threads",
  read,
  ...requireAdmin,
  wrap(async (req, res) => {
    const threads = await service.listThreadsForAdmin({
      status: req.query.status === "closed" ? "closed" : "open",
    });
    res.json({ success: true, threads });
  })
);

router.get(
  "/admin/support/threads/:id/messages",
  read,
  ...requireAdmin,
  wrap(async (req, res) => {
    const messages = await service.listMessages(req.params.id, { admin: true });
    res.json({ success: true, messages });
  })
);

router.post(
  "/admin/support/threads/:id/messages",
  write,
  ...requireAdmin,
  wrap(async (req, res) => {
    const message = await service.sendMessage({
      threadId: req.params.id,
      body: req.body?.body,
      user: req.user,
      asAdmin: true,
    });
    res.status(201).json({ success: true, message });
  })
);

router.post(
  "/admin/support/threads/:id/read",
  write,
  ...requireAdmin,
  wrap(async (req, res) => {
    await service.markRead({ threadId: req.params.id, user: req.user, asAdmin: true });
    res.json({ success: true });
  })
);

router.patch(
  "/admin/support/threads/:id",
  write,
  ...requireAdmin,
  wrap(async (req, res) => {
    const status = req.body?.status;
    if (status !== "open" && status !== "closed") throw new CommerceError("Status must be open or closed");
    await service.setThreadStatus(req.params.id, status);
    res.json({ success: true });
  })
);

router.put(
  "/admin/support/presence",
  write,
  ...requireAdmin,
  wrap(async (req, res) => {
    const online = Boolean(req.body?.online);
    const result = await service.setPresence(req.user.id, online);
    res.json({ success: true, ...result });
  })
);

router.post(
  "/admin/support/presence/heartbeat",
  write,
  ...requireAdmin,
  wrap(async (req, res) => {
    await service.setPresence(req.user.id, true);
    res.json({ success: true });
  })
);

module.exports = router;