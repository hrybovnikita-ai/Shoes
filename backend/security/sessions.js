"use strict";

const { pool } = require("../db");
const { clientIp } = require("../lib/rateLimit");

async function touch(req) {
  if (!req.user?.id) return;
  try {
    const { rows } = await pool.query("SELECT to_regclass('public.shoes_user_devices') AS t");
    if (!rows[0]?.t) return;
    const label =
      String(req.get("x-shoes-device") || "").slice(0, 80) ||
      String(req.get("user-agent") || "browser").slice(0, 80);
    const clerkHint = String(req.headers["x-clerk-auth-message"] || req.auth?.sessionId || "").slice(0, 120);
    const ua = String(req.get("user-agent") || "").slice(0, 300);
    const ip = clientIp(req);
    const updated = await pool.query(
      `UPDATE shoes_user_devices
       SET last_seen_at = NOW(), ip = $4, user_agent = $5, clerk_session_hint = COALESCE($3, clerk_session_hint)
       WHERE user_id = $1 AND device_label = $2 AND revoked_at IS NULL
       RETURNING id`,
      [req.user.id, label, clerkHint || null, ip, ua]
    );
    if (!updated.rowCount) {
      await pool.query(
        `INSERT INTO shoes_user_devices (user_id, device_label, clerk_session_hint, ip, user_agent, last_seen_at)
         VALUES ($1,$2,$3,$4,$5,NOW())`,
        [req.user.id, label, clerkHint || null, ip, ua]
      );
      try {
        const { notifySecuritySignIn } = require("../notifications/fromEvents");
        notifySecuritySignIn(req.user.id, { deviceLabel: label, ip }).catch(() => {});
      } catch {
        /* optional */
      }
    }
  } catch {
    /* best effort */
  }
}

async function listForUser(userId) {
  const { rows } = await pool.query("SELECT to_regclass('public.shoes_user_devices') AS t");
  if (!rows[0]?.t) return [];
  const devices = await pool.query(
    `SELECT id, device_label, ip, user_agent, last_seen_at, revoked_at
     FROM shoes_user_devices WHERE user_id = $1
     ORDER BY last_seen_at DESC LIMIT 30`,
    [userId]
  );
  return devices.rows.map((d) => ({
    id: String(d.id),
    label: d.device_label,
    ip: d.ip,
    userAgent: d.user_agent,
    lastSeenAt: new Date(d.last_seen_at).toISOString(),
    revoked: Boolean(d.revoked_at),
  }));
}

async function revoke(userId, deviceId) {
  await pool.query(
    `UPDATE shoes_user_devices SET revoked_at = NOW()
     WHERE user_id = $1 AND id = $2 AND revoked_at IS NULL`,
    [userId, deviceId]
  );
}

module.exports = { touch, listForUser, revoke };