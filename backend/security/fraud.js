"use strict";

const { pool } = require("../db");
const { clientIp } = require("../lib/rateLimit");
const audit = require("./audit");
const fraudCases = require("../fraud/service");

async function assessOrder(req, { items = [], customer = {}, userId = null }) {
  const ip = clientIp(req);
  const qty = (items || []).reduce((s, i) => s + (Number(i.quantity) || 0), 0);
  const flags = [];

  if (qty > 15) flags.push({ code: "high_quantity", severity: "warn", detail: `${qty} units` });

  let recentIp = 0;
  try {
    const { rows } = await pool.query(
      `SELECT COUNT(*)::int AS n FROM shoes_orders
       WHERE created_at > NOW() - INTERVAL '10 minutes'
         AND customer_email IS NOT NULL
         AND lower(customer_email) = lower($1)`,
      [customer.email || ""]
    );
    recentIp = rows[0]?.n || 0;
  } catch {
    /* ignore */
  }
  if (recentIp >= 8) flags.push({ code: "rapid_repeat_email", severity: "high", detail: `${recentIp} orders in 10m` });
  else if (recentIp >= 4) flags.push({ code: "rapid_repeat_email", severity: "warn", detail: `${recentIp} orders in 10m` });

  if (!userId && qty >= 8) flags.push({ code: "guest_bulk", severity: "warn" });

  const severity = flags.some((f) => f.severity === "high") ? "high" : flags.length ? "warn" : "info";

  if (flags.length) {
    await audit.record("order_fraud_screen", {
      severity,
      userId,
      ip,
      userAgent: req.get("user-agent"),
      meta: { flags, email: customer.email },
    });
  }

  const base = { allowed: severity !== "high", flags, severity, ip };
  const extended = await fraudCases.assessExtended(req, { ...base, email: customer.email });
  if (extended.riskScore >= 25 && extended.flags.length) {
    await fraudCases.openCase({ orderId: null, userId, ip, flags: extended.flags });
  }
  return {
    allowed: extended.allowed,
    flags: extended.flags,
    severity: extended.severity,
    riskScore: extended.riskScore,
  };
}

module.exports = { assessOrder };