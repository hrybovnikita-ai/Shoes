"use strict";

const { pool } = require("../db");
const log = require("../lib/logger");
const email = require("../email");
const { CATEGORIES, DEFAULT_PREFS, ICON_BY_CATEGORY } = require("./constants");
const { publishToUser } = require("./publish");

let schemaReady = null;

async function isReady(db = pool) {
  if (schemaReady !== null) return schemaReady;
  try {
    const { rows } = await db.query("SELECT to_regclass('public.shoes_notifications') AS t");
    schemaReady = Boolean(rows[0]?.t);
  } catch {
    schemaReady = false;
  }
  return schemaReady;
}

function mergePrefs(raw) {
  const base = JSON.parse(JSON.stringify(DEFAULT_PREFS));
  if (!raw || typeof raw !== "object") return base;
  for (const cat of CATEGORIES) {
    if (raw[cat] && typeof raw[cat] === "object") {
      base[cat] = { ...base[cat], ...raw[cat] };
    }
  }
  return base;
}

async function getPreferences(userId, db = pool) {
  if (!(await isReady(db))) return mergePrefs(null);
  const { rows } = await db.query(
    `SELECT prefs FROM shoes_notification_preferences WHERE user_id = $1`,
    [userId]
  );
  return mergePrefs(rows[0]?.prefs);
}

async function updatePreferences(userId, patch, db = pool) {
  if (!(await isReady(db))) return mergePrefs(null);
  const current = await getPreferences(userId, db);
  for (const cat of CATEGORIES) {
    if (patch?.[cat] && typeof patch[cat] === "object") {
      current[cat] = {
        inApp: Boolean(patch[cat].inApp ?? current[cat].inApp),
        email: Boolean(patch[cat].email ?? current[cat].email),
      };
    }
  }
  await db.query(
    `INSERT INTO shoes_notification_preferences (user_id, prefs, updated_at)
     VALUES ($1,$2::jsonb,NOW())
     ON CONFLICT (user_id) DO UPDATE SET prefs = EXCLUDED.prefs, updated_at = NOW()`,
    [userId, JSON.stringify(current)]
  );
  return current;
}

function rowToDto(row) {
  return {
    id: String(row.id),
    category: row.category,
    title: row.title,
    body: row.body,
    meta: row.meta || {},
    icon: ICON_BY_CATEGORY[row.category] || "bell",
    read: Boolean(row.read_at),
    readAt: row.read_at ? new Date(row.read_at).toISOString() : null,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

async function create(
  db,
  { userId, category, title, body, meta = {}, idempotencyKey }
) {
  if (!userId || !(await isReady(db))) return { created: false, skipped: true };
  if (!CATEGORIES.includes(category)) throw new Error(`Invalid category: ${category}`);
  const prefs = await getPreferences(userId, db);
  if (!prefs[category]?.inApp) return { created: false, skipped: true, reason: "in_app_disabled" };

  const key =
    idempotencyKey ||
    `${category}:${userId}:${title}`.slice(0, 220);

  const { rows } = await db.query(
    `INSERT INTO shoes_notifications
       (user_id, category, title, body, meta, idempotency_key)
     VALUES ($1,$2,$3,$4,$5::jsonb,$6)
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING *`,
    [userId, category, String(title).slice(0, 200), String(body).slice(0, 2000), JSON.stringify(meta || {}), key]
  );

  if (!rows[0]) return { created: false, duplicate: true, idempotencyKey: key };

  const dto = rowToDto(rows[0]);

  if (prefs[category]?.email) {
    const user = (
      await db.query(`SELECT email, email_verified FROM shoes_users WHERE id = $1`, [userId])
    ).rows[0];
    if (user?.email && user.email_verified && email.emailEnabled()) {
      email
        .send(
          {
            to: user.email,
            subject: `SHOES: ${title}`,
            text: `${body}\n\nManage notification preferences in your SHOES account.`,
            html: `<p style="font-family:Arial,sans-serif">${body}</p><p><a href="#">Open SHOES notifications</a></p>`,
          },
          `shoes-notify-${key}`.slice(0, 200)
        )
        .catch((err) => log.warn("notifications.email_failed", { userId, error: err?.message }));
    }
  }

  publishToUser(userId, { action: "created", notification: dto, unreadDelta: 1 }).catch(() => {});

  return { created: true, notification: dto };
}

async function listForUser(userId, { limit = 40, category, unreadOnly, since } = {}) {
  if (!(await isReady())) return [];
  const cap = Math.min(100, Math.max(1, Number(limit) || 40));
  const clauses = ["user_id = $1"];
  const params = [userId];
  let i = 2;
  if (category && CATEGORIES.includes(category)) {
    clauses.push(`category = $${i++}`);
    params.push(category);
  }
  if (unreadOnly) clauses.push("read_at IS NULL");
  if (since) {
    clauses.push(`created_at > $${i++}`);
    params.push(since);
  }
  params.push(cap);
  const { rows } = await pool.query(
    `SELECT * FROM shoes_notifications
     WHERE ${clauses.join(" AND ")}
     ORDER BY created_at DESC
     LIMIT $${i}`,
    params
  );
  return rows.map(rowToDto);
}

async function countUnread(userId) {
  if (!(await isReady())) return 0;
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS n FROM shoes_notifications WHERE user_id = $1 AND read_at IS NULL`,
    [userId]
  );
  return rows[0]?.n || 0;
}

async function assertOwned(userId, notificationId) {
  const { rows } = await pool.query(
    `SELECT * FROM shoes_notifications WHERE id = $1 AND user_id = $2`,
    [notificationId, userId]
  );
  return rows[0] || null;
}

async function markRead(userId, notificationId) {
  if (!(await isReady())) return null;
  const row = await assertOwned(userId, notificationId);
  if (!row) return null;
  if (row.read_at) return rowToDto(row);
  const { rows } = await pool.query(
    `UPDATE shoes_notifications SET read_at = NOW()
     WHERE id = $1 AND user_id = $2
     RETURNING *`,
    [notificationId, userId]
  );
  const dto = rowToDto(rows[0]);
  publishToUser(userId, { action: "read", notification: dto, unreadDelta: -1 }).catch(() => {});
  return dto;
}

async function markAllRead(userId) {
  if (!(await isReady())) return { updated: 0 };
  const res = await pool.query(
    `UPDATE shoes_notifications SET read_at = NOW()
     WHERE user_id = $1 AND read_at IS NULL`,
    [userId]
  );
  publishToUser(userId, { action: "mark_all_read", unreadDelta: -res.rowCount }).catch(() => {});
  return { updated: res.rowCount };
}

async function remove(userId, notificationId) {
  if (!(await isReady())) return false;
  const row = await assertOwned(userId, notificationId);
  if (!row) return false;
  await pool.query(`DELETE FROM shoes_notifications WHERE id = $1 AND user_id = $2`, [
    notificationId,
    userId,
  ]);
  const unreadDelta = row.read_at ? 0 : -1;
  publishToUser(userId, { action: "deleted", id: String(notificationId), unreadDelta }).catch(() => {});
  return true;
}

module.exports = {
  isReady,
  create,
  listForUser,
  countUnread,
  markRead,
  markAllRead,
  remove,
  getPreferences,
  updatePreferences,
  rowToDto,
  CATEGORIES,
};