"use strict";

const { pool } = require("../db");
const { clientIp } = require("../lib/rateLimit");
const audit = require("./audit");

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS = 12;

let tableReady = null;

async function ready() {
  if (tableReady !== null) return tableReady;
  try {
    const { rows } = await pool.query("SELECT to_regclass('public.shoes_auth_attempts') AS t");
    tableReady = Boolean(rows[0]?.t);
  } catch {
    tableReady = false;
  }
  return tableReady;
}

async function recordAttempt(key, req, success) {
  if (!(await ready())) return;
  const ip = clientIp(req);
  await pool.query(
    `INSERT INTO shoes_auth_attempts (attempt_key, ip, success, route) VALUES ($1,$2,$3,$4)`,
    [String(key).slice(0, 120), ip || null, Boolean(success), String(req.path || "").slice(0, 200)]
  );
  if (!success) {
    const { rows } = await pool.query(
      `SELECT COUNT(*)::int AS n FROM shoes_auth_attempts
       WHERE attempt_key = $1 AND success = FALSE AND created_at > NOW() - INTERVAL '15 minutes'`,
      [String(key).slice(0, 120)]
    );
    const fails = rows[0]?.n || 0;
    if (fails >= MAX_FAILS) {
      await audit.record("brute_force_threshold", {
        severity: "high",
        ip,
        userAgent: req.get("user-agent"),
        meta: { key: String(key).slice(0, 40), fails, route: req.path },
      });
    } else if (fails >= 6) {
      await audit.record("suspicious_auth_activity", {
        severity: "warn",
        ip,
        meta: { key: String(key).slice(0, 40), fails },
      });
    }
  }
}

async function isBlocked(key) {
  if (!(await ready())) return false;
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS n FROM shoes_auth_attempts
     WHERE attempt_key = $1 AND success = FALSE AND created_at > NOW() - INTERVAL '15 minutes'`,
    [String(key).slice(0, 120)]
  );
  return (rows[0]?.n || 0) >= MAX_FAILS;
}

function bruteGuard(keyFromReq) {
  return async (req, res, next) => {
    const key = keyFromReq(req);
    if (await isBlocked(key)) {
      audit.fromRequest(req, "brute_force_blocked", { severity: "warn", meta: { key: String(key).slice(0, 40) } });
      return res.status(429).json({
        success: false,
        code: "TOO_MANY_ATTEMPTS",
        message: "Too many attempts. Please wait and try again.",
        requestId: req.id,
      });
    }
    next();
  };
}

module.exports = { recordAttempt, isBlocked, bruteGuard, WINDOW_MS, MAX_FAILS };