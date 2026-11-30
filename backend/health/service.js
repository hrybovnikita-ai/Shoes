"use strict";

const { pool } = require("../db");
const { cacheMetrics } = require("../commerce/redis");
const { pendingMigrations } = require("../lib/migrate");
const httpErrors = require("../security/httpErrors");

let socketReady = false;

function setSocketReady(value) {
  socketReady = Boolean(value);
}

async function probeDatabase() {
  const start = Date.now();
  await pool.query("SELECT 1");
  return { ok: true, latencyMs: Date.now() - start };
}

function probeRedis() {
  const m = cacheMetrics();
  return {
    ok: !m.redisConfigured || m.redisConnected,
    configured: m.redisConfigured,
    connected: m.redisConnected,
    metrics: m,
  };
}

async function buildReadiness() {
  let db = { ok: false, latencyMs: null };
  let pending = null;
  try {
    db = await probeDatabase();
    pending = (await pendingMigrations(pool)).length;
  } catch (err) {
    db = { ok: false, error: err.code || err.message };
  }
  const redis = probeRedis();
  const ready = db.ok && pending === 0;
  return {
    ready,
    database: db,
    redis,
    socket: { ready: socketReady },
    pendingMigrations: pending,
    errors: httpErrors.snapshot(),
    timestamp: new Date().toISOString(),
  };
}

async function buildLiveness() {
  return {
    alive: true,
    uptimeSec: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  };
}

async function recentSnapshots(limit = 20) {
  const { rows } = await pool.query("SELECT to_regclass('public.shoes_health_snapshots') AS t");
  if (!rows[0]?.t) return [];
  const { rows: snaps } = await pool.query(
    `SELECT id, status, db_latency_ms, redis_ok, socket_ready, error_5xx_15m,
            error_502_15m, error_503_15m, avg_response_ms, created_at
     FROM shoes_health_snapshots ORDER BY created_at DESC LIMIT $1`,
    [Math.min(limit, 100)]
  );
  return snaps;
}

module.exports = {
  setSocketReady,
  probeDatabase,
  probeRedis,
  buildReadiness,
  buildLiveness,
  recentSnapshots,
};