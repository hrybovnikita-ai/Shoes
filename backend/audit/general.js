"use strict";

const { pool } = require("../db");
const { clientIp } = require("../lib/rateLimit");

const SENSITIVE = new Set(["password", "token", "secret", "authorization", "receipt_token", "stripe", "card"]);

let ready = null;

async function tableReady() {
  if (ready !== null) return ready;
  const { rows } = await pool.query("SELECT to_regclass('public.shoes_audit_log') AS t");
  ready = Boolean(rows[0]?.t);
  return ready;
}

function redactMeta(meta) {
  if (!meta || typeof meta !== "object") return {};
  const out = {};
  for (const [k, v] of Object.entries(meta)) {
    if (SENSITIVE.has(String(k).toLowerCase())) {
      out[k] = "[redacted]";
    } else if (typeof v === "string" && v.length > 200) {
      out[k] = `${v.slice(0, 200)}…`;
    } else {
      out[k] = v;
    }
  }
  return out;
}

async function recordAction({
  actorUserId = null,
  actorRole = null,
  action,
  entityType = null,
  entityId = null,
  severity = "info",
  ip = null,
  userAgent = null,
  meta = {},
}) {
  if (!(await tableReady())) return;
  await pool.query(
    `INSERT INTO shoes_audit_log
       (actor_user_id, actor_role, action, entity_type, entity_id, severity, ip, user_agent, meta)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      actorUserId,
      actorRole,
      action,
      entityType,
      entityId,
      severity,
      ip,
      userAgent ? String(userAgent).slice(0, 300) : null,
      JSON.stringify(redactMeta(meta)),
    ]
  );
}

function fromRequest(req, action, extra = {}) {
  return recordAction({
    actorUserId: req.user?.id || null,
    actorRole: req.user?.role || null,
    action,
    entityType: extra.entityType,
    entityId: extra.entityId,
    severity: extra.severity || "info",
    ip: clientIp(req),
    userAgent: req.get("user-agent"),
    meta: { path: req.path, method: req.method, ...extra.meta },
  });
}

async function search({ q = "", action = "", actorRole = "", severity = "", limit = 50, offset = 0 }) {
  if (!(await tableReady())) return { rows: [], total: 0 };
  const params = [];
  const where = ["1=1"];
  if (q) {
    params.push(`%${String(q).slice(0, 80)}%`);
    where.push(`(action ILIKE $${params.length} OR entity_id ILIKE $${params.length})`);
  }
  if (action) {
    params.push(action);
    where.push(`action = $${params.length}`);
  }
  if (actorRole) {
    params.push(actorRole);
    where.push(`actor_role = $${params.length}`);
  }
  if (severity) {
    params.push(severity);
    where.push(`severity = $${params.length}`);
  }
  const limitN = Math.min(Number(limit) || 50, 200);
  const offsetN = Math.max(0, Number(offset) || 0);
  params.push(limitN, offsetN);
  const sql = `SELECT id, actor_user_id, actor_role, action, entity_type, entity_id, severity, ip, created_at, meta
               FROM shoes_audit_log WHERE ${where.join(" AND ")}
               ORDER BY created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`;
  const { rows } = await pool.query(sql, params);
  const count = await pool.query(
    `SELECT COUNT(*)::int AS n FROM shoes_audit_log WHERE ${where.join(" AND ")}`,
    params.slice(0, -2)
  );
  return {
    total: count.rows[0]?.n || 0,
    rows: rows.map((r) => ({
      id: String(r.id),
      actorUserId: r.actor_user_id,
      actorRole: r.actor_role,
      action: r.action,
      entityType: r.entity_type,
      entityId: r.entity_id,
      severity: r.severity,
      ip: r.ip,
      meta: redactMeta(r.meta || {}),
      createdAt: new Date(r.created_at).toISOString(),
    })),
  };
}

async function exportCsv(filters) {
  const { rows } = await search({ ...filters, limit: 500, offset: 0 });
  const header = "id,action,actorRole,entityType,entityId,severity,createdAt\n";
  const body = rows
    .map((r) =>
      [r.id, r.action, r.actorRole, r.entityType, r.entityId, r.severity, r.createdAt]
        .map((c) => `"${String(c ?? "").replaceAll('"', '""')}"`)
        .join(",")
    )
    .join("\n");
  return header + body;
}

module.exports = { recordAction, fromRequest, search, exportCsv, redactMeta, tableReady };