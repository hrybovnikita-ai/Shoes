"use strict";

const SQL_PROBE = /(\bUNION\b|\bSELECT\b.+\bFROM\b|\bDROP\b|\bINSERT\b|\bDELETE\b|\bUPDATE\b.+\bSET\b|--|;\s*--|\/\*)/i;

function str(value, { max = 500, emptyOk = false } = {}) {
  const s = value == null ? "" : String(value).trim();
  if (!emptyOk && !s) return null;
  return s.slice(0, max);
}

function positiveInt(value, { min = 1, max = 2 ** 31 - 1 } = {}) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) return null;
  return n;
}

function email(value) {
  const s = str(value, { max: 254 });
  if (!s || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return null;
  return s.toLowerCase();
}

function rejectSqlProbes(req, res, next) {
  const haystack = [req.url, JSON.stringify(req.query || {}), JSON.stringify(req.body || {})].join(" ");
  if (SQL_PROBE.test(haystack)) {
    const audit = require("../security/audit");
    audit.fromRequest(req, "sql_probe_blocked", { severity: "high", meta: { url: req.originalUrl?.slice(0, 200) } });
    return res.status(400).json({
      success: false,
      code: "INVALID_INPUT",
      message: "Invalid request parameters",
      requestId: req.id,
    });
  }
  next();
}

function validateBody(rules) {
  return (req, res, next) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const errors = [];
    const out = {};
    for (const [key, rule] of Object.entries(rules)) {
      const raw = body[key];
      let val = null;
      if (rule.type === "string") val = str(raw, { max: rule.max || 500, emptyOk: rule.optional });
      else if (rule.type === "int") val = positiveInt(raw, { min: rule.min ?? 0, max: rule.max ?? 2 ** 31 - 1 });
      else if (rule.type === "email") val = email(raw);
      else if (rule.type === "enum") {
        const s = str(raw, { max: 64 });
        if (s && rule.values?.includes(s)) val = s;
      }
      if (val == null && !rule.optional) errors.push(key);
      else if (val != null) out[key] = val;
    }
    if (errors.length) {
      return res.status(400).json({
        success: false,
        code: "VALIDATION_ERROR",
        message: `Invalid fields: ${errors.join(", ")}`,
        requestId: req.id,
      });
    }
    req.validated = { ...body, ...out };
    next();
  };
}

module.exports = { str, positiveInt, email, rejectSqlProbes, validateBody, SQL_PROBE };