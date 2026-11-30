"use strict";

const { pool } = require("../db");
const audit = require("../security/audit");

let ready = null;

async function tableReady() {
  if (ready !== null) return ready;
  const { rows } = await pool.query("SELECT to_regclass('public.shoes_fraud_reviews') AS t");
  ready = Boolean(rows[0]?.t);
  return ready;
}

function scoreFlags(flags) {
  let score = 0;
  for (const f of flags) {
    score += f.severity === "high" ? 40 : f.severity === "warn" ? 20 : 5;
  }
  return Math.min(100, score);
}

async function openCase({ orderId, userId, ip, flags }) {
  if (!(await tableReady())) return null;
  const riskScore = scoreFlags(flags);
  const { rows } = await pool.query(
    `INSERT INTO shoes_fraud_reviews (order_id, user_id, risk_score, flags, status, ip)
     VALUES ($1,$2,$3,$4,'open',$5)
     RETURNING *`,
    [orderId || null, userId || null, riskScore, JSON.stringify(flags || []), ip || null]
  );
  await audit.record("fraud_case_opened", {
    severity: riskScore >= 60 ? "high" : "warn",
    userId,
    ip,
    meta: { orderId, riskScore, flags },
  });
  return mapRow(rows[0]);
}

async function listCases({ status = "open", limit = 50, offset = 0 } = {}) {
  if (!(await tableReady())) return { total: 0, cases: [] };
  const lim = Math.min(Number(limit) || 50, 200);
  const off = Math.max(0, Number(offset) || 0);
  const { rows } = await pool.query(
    `SELECT * FROM shoes_fraud_reviews
     WHERE ($1::text IS NULL OR status = $1)
     ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
    [status || null, lim, off]
  );
  const { rows: c } = await pool.query(
    `SELECT COUNT(*)::int AS n FROM shoes_fraud_reviews WHERE ($1::text IS NULL OR status = $1)`,
    [status || null]
  );
  return { total: c[0]?.n || 0, cases: rows.map(mapRow) };
}

async function reviewCase(id, reviewerId, { status, notes }) {
  if (!(await tableReady())) return null;
  const allowed = new Set(["reviewed", "dismissed", "escalated", "open"]);
  const next = allowed.has(status) ? status : "reviewed";
  const { rows } = await pool.query(
    `UPDATE shoes_fraud_reviews
        SET status = $2, reviewer_id = $3, notes = $4, updated_at = NOW()
      WHERE id = $1
      RETURNING *`,
    [id, next, reviewerId, notes ? String(notes).slice(0, 2000) : null]
  );
  const row = rows[0];
  if (row) {
    await audit.record("fraud_case_reviewed", {
      severity: "info",
      userId: reviewerId,
      meta: { caseId: id, status: next },
    });
  }
  return row ? mapRow(row) : null;
}

function mapRow(r) {
  return {
    id: String(r.id),
    orderId: r.order_id,
    userId: r.user_id,
    riskScore: r.risk_score,
    flags: r.flags || [],
    status: r.status,
    reviewerId: r.reviewer_id,
    notes: r.notes,
    ip: r.ip,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

/** Rule-based risk screen — never auto-bans; only blocks highest-risk checkout. */
async function assessExtended(req, base) {
  const flags = [...(base.flags || [])];
  const ip = base.ip;
  let dupPay = 0;
  try {
    const { rows } = await pool.query(
      `SELECT COUNT(*)::int AS n FROM shoes_orders
       WHERE created_at > NOW() - INTERVAL '1 hour'
         AND payment_status = 'paid'
         AND customer_email IS NOT NULL
         AND lower(customer_email) = lower($1)`,
      [base.email || ""]
    );
    dupPay = rows[0]?.n || 0;
  } catch {
    /* ignore */
  }
  if (dupPay >= 3) flags.push({ code: "duplicate_paid_email", severity: "warn", detail: `${dupPay} paid in 1h` });

  const promo = String(req.body?.promoCode || "").trim();
  if (promo) {
    try {
      const { rows } = await pool.query(
        `SELECT COUNT(*)::int AS n FROM shoes_orders
         WHERE created_at > NOW() - INTERVAL '24 hours'
           AND promo_code IS NOT NULL AND lower(promo_code) = lower($1)`,
        [promo]
      );
      if ((rows[0]?.n || 0) >= 12) {
        flags.push({ code: "promo_abuse", severity: "warn", detail: promo });
      }
    } catch {
      /* ignore */
    }
  }

  const riskScore = scoreFlags(flags);
  return {
    allowed: base.allowed,
    flags,
    severity: flags.some((f) => f.severity === "high") ? "high" : flags.length ? "warn" : "info",
    riskScore,
    ip,
  };
}

module.exports = {
  openCase,
  listCases,
  reviewCase,
  assessExtended,
  scoreFlags,
  tableReady,
};