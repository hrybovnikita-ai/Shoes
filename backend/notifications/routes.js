"use strict";

const router = require("express").Router();
const { requireAuth } = require("../firebaseAdmin");
const { rateLimit } = require("../lib/rateLimit");
const notifications = require("./service");
const { CATEGORIES } = require("./constants");

const read = rateLimit({ name: "notifications-read", windowMs: 60_000, max: 240 });
const write = rateLimit({ name: "notifications-write", windowMs: 60_000, max: 120 });

const wrap = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (e) {
    if (e.status === 404) return res.status(404).json({ success: false, message: e.message });
    next(e);
  }
};

router.get(
  "/me/notifications",
  read,
  requireAuth,
  wrap(async (req, res) => {
    const category = req.query.category;
    if (category && !CATEGORIES.includes(category)) {
      return res.status(400).json({ success: false, message: "Invalid category" });
    }
    const list = await notifications.listForUser(req.user.id, {
      limit: req.query.limit,
      category,
      unreadOnly: req.query.unread === "1" || req.query.unread === "true",
      since: req.query.since,
    });
    const unreadCount = await notifications.countUnread(req.user.id);
    res.json({ success: true, notifications: list, unreadCount });
  })
);

router.get(
  "/me/notifications/unread-count",
  read,
  requireAuth,
  wrap(async (req, res) => {
    const unreadCount = await notifications.countUnread(req.user.id);
    res.json({ success: true, unreadCount });
  })
);

router.patch(
  "/me/notifications/:id/read",
  write,
  requireAuth,
  wrap(async (req, res) => {
    const row = await notifications.markRead(req.user.id, req.params.id);
    if (!row) return res.status(404).json({ success: false, message: "Notification not found" });
    res.json({ success: true, notification: row });
  })
);

router.post(
  "/me/notifications/mark-all-read",
  write,
  requireAuth,
  wrap(async (req, res) => {
    const result = await notifications.markAllRead(req.user.id);
    res.json({ success: true, ...result, unreadCount: 0 });
  })
);

router.delete(
  "/me/notifications/:id",
  write,
  requireAuth,
  wrap(async (req, res) => {
    const ok = await notifications.remove(req.user.id, req.params.id);
    if (!ok) return res.status(404).json({ success: false, message: "Notification not found" });
    const unreadCount = await notifications.countUnread(req.user.id);
    res.json({ success: true, unreadCount });
  })
);

router.get(
  "/me/notification-preferences",
  read,
  requireAuth,
  wrap(async (req, res) => {
    const prefs = await notifications.getPreferences(req.user.id);
    res.json({ success: true, preferences: prefs, categories: CATEGORIES });
  })
);

router.put(
  "/me/notification-preferences",
  write,
  requireAuth,
  wrap(async (req, res) => {
    const prefs = await notifications.updatePreferences(req.user.id, req.body?.preferences || req.body);
    res.json({ success: true, preferences: prefs });
  })
);

module.exports = router;