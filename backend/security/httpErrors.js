"use strict";

const { pool } = require("../db");

const buckets = { 500: 0, 502: 0, 503: 0 };
let lastFlush = Date.now();

function recordStatus(status) {
  if (status === 500 || status === 502 || status === 503) {
    buckets[status] = (buckets[status] || 0) + 1;
  }
}

function trackErrorsMiddleware(req, res, next) {
  res.on("finish", () => {
    recordStatus(res.statusCode);
    if (Date.now() - lastFlush > 60_000) flushSnapshot().catch(() => {});
  });
  next();
}

async function flushSnapshot() {
  lastFlush = Date.now();
  const total = buckets[500] + buckets[502] + buckets[503];
  if (!total) return;
  try {
    const { rows } = await pool.query("SELECT to_regclass('public.shoes_health_snapshots') AS t");
    if (!rows[0]?.t) return;
    await pool.query(
      `INSERT INTO shoes_health_snapshots
         (status, error_5xx_15m, error_502_15m, error_503_15m, meta)
       VALUES ('degraded', $1, $2, $3, $4)`,
      [total, buckets[500] + buckets[502], buckets[503], JSON.stringify({ window: "rolling" })]
    );
  } catch {
    /* optional table */
  }
  buckets[500] = 0;
  buckets[502] = 0;
  buckets[503] = 0;
}

function snapshot() {
  return { ...buckets };
}

module.exports = { recordStatus, trackErrorsMiddleware, snapshot, flushSnapshot };