"use strict";

const { pool } = require("../db");
const { clientIp } = require("../lib/rateLimit");

let ready = null;

async function tableReady() {
  if (ready !== null) return ready;
  try {
    const { rows } = await pool.query("SELECT to_regclass('public.shoes_security_audit') AS t");
    ready = Boolean(rows[0]?.t);
  } catch {
    ready = false;
  }
  return ready;
}

async function record(eventType, { severity = "info", userId = null, ip = null, userAgent = null, meta = {} } = {}) {
  if (!(await tableReady())) return;
  await pool.query(
    `INSERT INTO shoes_security_audit (event_type, severity, user_id, ip, user_agent, meta)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [eventType, severity, userId, ip, userAgent, JSON.stringify(meta || {})]
  );
}

function fromRequest(req, eventType, extra = {}) {
  const userId = req.user?.id || null;
  const ip = clientIp(req);
  const userAgent = String(req.get("user-agent") || "").slice(0, 300);
  void record(eventType, {
    severity: extra.severity || "info",
    userId,
    ip,
    userAgent,
    meta: { path: req.path, method: req.method, ...extra.meta },
  });
}

async function recent(limit = 80) {
  if (!(await tableReady())) return [];
  const { rows } = await pool.query(
    `SELECT id, event_type, severity, user_id, ip, user_agent, meta, created_at
     FROM shoes_security_audit
     ORDER BY created_at DESC
     LIMIT $1`,
    [Math.min(limit, 200)]
  );
  return rows.map((r) => ({
    id: String(r.id),
    eventType: r.event_type,
    severity: r.severity,
    userId: r.user_id,
    ip: r.ip,
    userAgent: r.user_agent,
    meta: r.meta || {},
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

async function summary() {
  if (!(await tableReady())) return { events: 0, high: 0, warn: 0 };
  const { rows } = await pool.query(
    `SELECT
       COUNT(*)::int AS total,
       COUNT(*) FILTER (WHERE severity = 'high')::int AS high,
       COUNT(*) FILTER (WHERE severity = 'warn')::int AS warn,
       COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '24 hours')::int AS last24h
     FROM shoes_security_audit`
  );
  return rows[0];
}

module.exports = { record, fromRequest, recent, summary, tableReady };