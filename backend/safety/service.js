"use strict";

const { pool } = require("../db");
const { CommerceError, text } = require("../commerce/common");
const audit = require("../audit/general");
const { clientIp } = require("../lib/rateLimit");
const userBlocks = require("../lib/userBlocks");

const CATEGORIES = new Set(["user", "community_post", "swap_listing", "other"]);

let ready = null;

async function tablesReady() {
  if (ready !== null) return ready;
  const { rows } = await pool.query("SELECT to_regclass('public.shoes_safety_reports') AS t");
  ready = Boolean(rows[0]?.t);
  return ready;
}

function assertReady() {
  if (!ready && ready !== false) return tablesReady();
  if (!ready) throw new CommerceError("Safety center is not available yet", 503);
}

const POLICY = {
  version: "2026-11-30",
  summary:
    "SHOES is a demo storefront. We simulate moderation, blocks, and appeals — no automated account bans.",
  community:
    "Report posts from the feed. Hidden or removed content is logged for admins. Appeals are reviewed manually in demo mode.",
  swap: "Size swap listings are peer-to-peer demos only — no shipping or payments. Fraud flags may open on spammy listing behavior.",
  blocks: "Blocking prevents swap offers and community comments between two accounts.",
  appeals: "If action was taken on your report, you may file one appeal per report.",
};

function mapReport(row) {
  return {
    id: String(row.id),
    category: row.category,
    targetId: row.target_id,
    reason: row.reason,
    details: row.details || "",
    status: row.status,
    appealStatus: row.appeal_status,
    appealBody: row.appeal_body || "",
    appealAt: row.appeal_at ? new Date(row.appeal_at).toISOString() : null,
    adminNote: row.admin_note || "",
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function policy() {
  return POLICY;
}

async function stats() {
  await assertReady();
  const { rows } = await pool.query(
    `SELECT
       (SELECT COUNT(*)::int FROM shoes_safety_reports WHERE status = 'open') AS open_reports,
       (SELECT COUNT(*)::int FROM shoes_user_blocks) AS total_blocks,
       (SELECT COUNT(*)::int FROM shoes_safety_reports WHERE appeal_status = 'pending') AS pending_appeals`
  );
  return rows[0] || { open_reports: 0, total_blocks: 0, pending_appeals: 0 };
}

async function createReport(user, body, req) {
  await assertReady();
  const category = CATEGORIES.has(body.category) ? body.category : "other";
  const targetId = text(body.targetId, 80, "target");
  const reason = text(body.reason, 200, "reason");
  const details = body.details ? text(body.details, 1000, "details") : null;
  const { rows } = await pool.query(
    `INSERT INTO shoes_safety_reports (reporter_id, category, target_id, reason, details)
     VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [user.id, category, targetId, reason, details]
  );
  await audit.recordAction({
    actorUserId: user.id,
    action: "safety.report",
    entityType: category,
    entityId: targetId,
    severity: "warn",
    ip: clientIp(req),
    meta: { reason },
  });
  return mapReport(rows[0]);
}

async function listMyReports(user) {
  const { rows } = await pool.query(
    `SELECT * FROM shoes_safety_reports WHERE reporter_id = $1 ORDER BY created_at DESC LIMIT 100`,
    [user.id]
  );
  return rows.map(mapReport);
}

async function fileAppeal(user, reportId, body) {
  const appealBody = text(body.body, 1000, "appeal");
  const { rows } = await pool.query(
    `UPDATE shoes_safety_reports
     SET appeal_status = 'pending', appeal_body = $3, appeal_at = NOW(), updated_at = NOW()
     WHERE id = $1 AND reporter_id = $2 AND appeal_status IN ('none', 'rejected')
     RETURNING *`,
    [reportId, user.id, appealBody]
  );
  if (!rows[0]) throw new CommerceError("Cannot appeal this report", 400);
  await audit.recordAction({
    actorUserId: user.id,
    action: "safety.appeal",
    entityType: "report",
    entityId: String(reportId),
  });
  return mapReport(rows[0]);
}

async function blockUser(user, blockedId, req) {
  await assertReady();
  const target = Number(blockedId);
  if (target === user.id) throw new CommerceError("Cannot block yourself");
  const exists = await pool.query("SELECT id FROM shoes_users WHERE id = $1", [target]);
  if (!exists.rows[0]) throw new CommerceError("User not found", 404);
  try {
    await pool.query(`INSERT INTO shoes_user_blocks (blocker_id, blocked_id) VALUES ($1,$2)`, [user.id, target]);
  } catch (e) {
    if (e.code === "23505") return { blocked: true, userId: String(target) };
    throw e;
  }
  await audit.recordAction({
    actorUserId: user.id,
    action: "safety.block",
    entityType: "user",
    entityId: String(target),
    ip: clientIp(req),
  });
  return { blocked: true, userId: String(target) };
}

async function unblockUser(user, blockedId) {
  await pool.query(`DELETE FROM shoes_user_blocks WHERE blocker_id = $1 AND blocked_id = $2`, [user.id, Number(blockedId)]);
  return { blocked: false, userId: String(blockedId) };
}

async function listBlocks(user) {
  const { rows } = await pool.query(
    `SELECT b.blocked_id, b.created_at, u.email
     FROM shoes_user_blocks b
     JOIN shoes_users u ON u.id = b.blocked_id
     WHERE b.blocker_id = $1
     ORDER BY b.created_at DESC`,
    [user.id]
  );
  return rows.map((r) => ({
    userId: String(r.blocked_id),
    email: r.email,
    blockedAt: new Date(r.created_at).toISOString(),
  }));
}

async function listAdminReports() {
  const { rows } = await pool.query(
    `SELECT r.*, u.email AS reporter_email
     FROM shoes_safety_reports r
     JOIN shoes_users u ON u.id = r.reporter_id
     ORDER BY r.created_at DESC LIMIT 200`
  );
  return rows.map((r) => ({ ...mapReport(r), reporterEmail: r.reporter_email }));
}

async function adminResolve(admin, reportId, body) {
  const status = ["dismissed", "action_taken", "reviewing", "open"].includes(body.status) ? body.status : "reviewing";
  const appealStatus = ["approved", "rejected", "pending", "none"].includes(body.appealStatus)
    ? body.appealStatus
    : undefined;
  const adminNote = body.adminNote ? text(body.adminNote, 500, "admin note") : null;
  const { rows } = await pool.query(
    `UPDATE shoes_safety_reports
     SET status = $2,
         appeal_status = COALESCE($3, appeal_status),
         admin_note = COALESCE($4, admin_note),
         updated_at = NOW()
     WHERE id = $1 RETURNING *`,
    [reportId, status, appealStatus || null, adminNote]
  );
  if (!rows[0]) throw new CommerceError("Report not found", 404);
  await audit.recordAction({
    actorUserId: admin.id,
    actorRole: "admin",
    action: "safety.admin_resolve",
    entityType: "report",
    entityId: String(reportId),
    meta: { status, appealStatus },
  });
  return mapReport(rows[0]);
}

module.exports = {
  tablesReady,
  policy,
  stats,
  createReport,
  listMyReports,
  fileAppeal,
  blockUser,
  unblockUser,
  listBlocks,
  listAdminReports,
  adminResolve,
  assertCanInteract: userBlocks.assertCanInteract,
};