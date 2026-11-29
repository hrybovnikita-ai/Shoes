"use strict";

const crypto = require("node:crypto");
const { pool } = require("../db");
const { text, CommerceError } = require("../commerce/common");
const { publishSupport } = require("./publish");

function guestToken() {
  return crypto.randomBytes(24).toString("hex");
}

function constantEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
  } catch {
    return false;
  }
}

async function getThread(threadId) {
  const { rows } = await pool.query("SELECT * FROM shoes_support_threads WHERE id = $1", [threadId]);
  return rows[0] || null;
}

function assertThreadAccess(thread, { user, guestToken: token, admin }) {
  if (!thread) throw new CommerceError("Conversation not found", 404);
  if (admin) return;
  if (user && thread.user_id === user.id) return;
  if (token && thread.guest_token && constantEqual(thread.guest_token, token)) return;
  throw new CommerceError("Forbidden", 403);
}

async function findOpenThreadForUser(userId) {
  const { rows } = await pool.query(
    `SELECT * FROM shoes_support_threads WHERE user_id = $1 AND status = 'open' ORDER BY updated_at DESC LIMIT 1`,
    [userId]
  );
  return rows[0] || null;
}

async function openThread({ user, guestName, guestEmail }) {
  if (user) {
    const existing = await findOpenThreadForUser(user.id);
    if (existing) return summarizeThread(existing, { includeGuestToken: false });
    const { rows } = await pool.query(
      `INSERT INTO shoes_support_threads(user_id, status) VALUES ($1, 'open') RETURNING *`,
      [user.id]
    );
    const thread = rows[0];
    await pool.query(
      `INSERT INTO shoes_support_messages(thread_id, sender_role, body, read_by_admin)
       VALUES ($1, 'system', $2, TRUE)`,
      [thread.id, "Welcome to SHOES Live Support. An agent will reply shortly."]
    );
    return summarizeThread(thread, { includeGuestToken: false });
  }

  const name = text(guestName, 80, "name");
  const email = text(guestEmail, 254, "email").toLowerCase();
  const token = guestToken();
  const { rows } = await pool.query(
    `INSERT INTO shoes_support_threads(guest_name, guest_email, guest_token, status)
     VALUES ($1, $2, $3, 'open') RETURNING *`,
    [name, email, token]
  );
  const thread = rows[0];
  await pool.query(
    `INSERT INTO shoes_support_messages(thread_id, sender_role, body, read_by_admin)
     VALUES ($1, 'system', $2, TRUE)`,
    [thread.id, "Welcome to SHOES Live Support. An agent will reply shortly."]
  );
  return summarizeThread(thread, { includeGuestToken: true });
}

function summarizeThread(thread, { includeGuestToken }) {
  return {
    id: thread.id,
    status: thread.status,
    guestName: thread.guest_name,
    guestEmail: thread.guest_email,
    userId: thread.user_id,
    updatedAt: new Date(thread.updated_at).toISOString(),
    ...(includeGuestToken && thread.guest_token ? { guestToken: thread.guest_token } : {}),
  };
}

async function listMessages(threadId, access) {
  const thread = await getThread(threadId);
  assertThreadAccess(thread, access);
  const { rows } = await pool.query(
    `SELECT id, sender_role, sender_user_id, body, read_by_customer, read_by_admin, created_at
     FROM shoes_support_messages WHERE thread_id = $1 ORDER BY created_at ASC, id ASC`,
    [threadId]
  );
  return rows.map((r) => ({
    id: r.id,
    role: r.sender_role,
    body: r.body,
    at: new Date(r.created_at).toISOString(),
    readByCustomer: r.read_by_customer,
    readByAdmin: r.read_by_admin,
  }));
}

async function sendMessage({ threadId, body, user, guestToken: token, asAdmin }) {
  const thread = await getThread(threadId);
  assertThreadAccess(thread, { user, guestToken: token, admin: asAdmin });
  if (thread.status !== "open") throw new CommerceError("This conversation is closed", 409);
  const messageBody = text(body, 2000, "message");
  const role = asAdmin ? "admin" : "customer";
  const senderId = asAdmin ? user?.id : user?.id || null;
  const readByCustomer = role === "customer";
  const readByAdmin = role === "admin";

  const { rows } = await pool.query(
    `INSERT INTO shoes_support_messages(thread_id, sender_role, sender_user_id, body, read_by_customer, read_by_admin)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, sender_role, body, created_at`,
    [threadId, role, senderId, messageBody, readByCustomer, readByAdmin]
  );
  await pool.query(`UPDATE shoes_support_threads SET updated_at = NOW() WHERE id = $1`, [threadId]);

  const payload = {
    threadId,
    message: {
      id: rows[0].id,
      role: rows[0].sender_role,
      body: rows[0].body,
      at: new Date(rows[0].created_at).toISOString(),
    },
  };
  await publishSupport(payload);
  return payload.message;
}

async function markRead({ threadId, user, guestToken: token, asAdmin }) {
  const thread = await getThread(threadId);
  assertThreadAccess(thread, { user, guestToken: token, admin: asAdmin });
  if (asAdmin) {
    await pool.query(
      `UPDATE shoes_support_messages SET read_by_admin = TRUE
       WHERE thread_id = $1 AND sender_role = 'customer' AND read_by_admin = FALSE`,
      [threadId]
    );
  } else {
    await pool.query(
      `UPDATE shoes_support_messages SET read_by_customer = TRUE
       WHERE thread_id = $1 AND sender_role IN ('admin', 'system') AND read_by_customer = FALSE`,
      [threadId]
    );
  }
  return { ok: true };
}

async function unreadForCustomer(userId) {
  const { rows } = await pool.query(
    `SELECT t.id AS thread_id, COUNT(m.id)::int AS unread
     FROM shoes_support_threads t
     JOIN shoes_support_messages m ON m.thread_id = t.id
     WHERE t.user_id = $1 AND t.status = 'open'
       AND m.sender_role IN ('admin', 'system') AND m.read_by_customer = FALSE
     GROUP BY t.id
     ORDER BY t.updated_at DESC
     LIMIT 1`,
    [userId]
  );
  if (!rows.length) return { threadId: null, unread: 0 };
  return { threadId: rows[0].thread_id, unread: rows[0].unread };
}

async function unreadForAdmin() {
  const { rows } = await pool.query(
    `SELECT COUNT(m.id)::int AS unread
     FROM shoes_support_messages m
     JOIN shoes_support_threads t ON t.id = m.thread_id
     WHERE t.status = 'open' AND m.sender_role = 'customer' AND m.read_by_admin = FALSE`
  );
  return { unread: rows[0]?.unread || 0 };
}

async function listThreadsForAdmin({ status = "open" } = {}) {
  const st = status === "closed" ? "closed" : "open";
  const { rows } = await pool.query(
    `SELECT t.id, t.status, t.guest_name, t.guest_email, t.user_id, t.updated_at,
            u.display_name AS user_name, u.email AS user_email,
            (SELECT COUNT(*)::int FROM shoes_support_messages m
             WHERE m.thread_id = t.id AND m.sender_role = 'customer' AND m.read_by_admin = FALSE) AS unread
     FROM shoes_support_threads t
     LEFT JOIN shoes_users u ON u.id = t.user_id
     WHERE t.status = $1
     ORDER BY t.updated_at DESC
     LIMIT 50`,
    [st]
  );
  return rows.map((r) => ({
    id: r.id,
    status: r.status,
    guestName: r.guest_name,
    guestEmail: r.guest_email,
    userId: r.user_id,
    userName: r.user_name,
    userEmail: r.user_email,
    unread: r.unread,
    updatedAt: new Date(r.updated_at).toISOString(),
  }));
}

async function setThreadStatus(threadId, status) {
  if (!["open", "closed"].includes(status)) throw new CommerceError("Invalid status");
  const { rowCount } = await pool.query(
    `UPDATE shoes_support_threads SET status = $2, updated_at = NOW() WHERE id = $1`,
    [threadId, status]
  );
  if (!rowCount) throw new CommerceError("Conversation not found", 404);
  await publishSupport({ threadId, status });
  return { ok: true };
}

async function setPresence(userId, online) {
  await pool.query(
    `INSERT INTO shoes_support_admin_presence(user_id, online, last_seen_at)
     VALUES ($1, $2, NOW())
     ON CONFLICT (user_id) DO UPDATE SET online = EXCLUDED.online, last_seen_at = NOW()`,
    [userId, Boolean(online)]
  );
  await publishSupport({ type: "presence" });
  return { online: Boolean(online) };
}

async function publicStatus() {
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS online FROM shoes_support_admin_presence WHERE online = TRUE`
  );
  const online = (rows[0]?.online || 0) > 0;
  return { online, agentsOnline: rows[0]?.online || 0 };
}

module.exports = {
  openThread,
  getThread,
  assertThreadAccess,
  listMessages,
  sendMessage,
  markRead,
  unreadForCustomer,
  unreadForAdmin,
  listThreadsForAdmin,
  setThreadStatus,
  setPresence,
  publicStatus,
  findOpenThreadForUser,
  summarizeThread,
};