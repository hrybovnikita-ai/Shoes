"use strict";

const { pool } = require("../db");
const log = require("../lib/logger");
const eventProcessor = require("../events/processor");
const promotions = require("../promotions/scheduler");
const { expire } = require("../commerce/inventory");
const notifications = require("../commerce/notifications");
const cache = require("../cache/service");

let ready = null;

async function schemaReady() {
  if (ready !== null) return ready;
  try {
    const { rows } = await pool.query("SELECT to_regclass('public.shoes_background_jobs') AS t");
    ready = Boolean(rows[0]?.t);
  } catch {
    ready = false;
  }
  return ready;
}

async function enqueue({ queue, name, payload, idempotencyKey, delayMs = 0, maxAttempts = 8 }) {
  if (!(await schemaReady())) return { queued: false };
  const key = idempotencyKey || `${queue}:${name}:${JSON.stringify(payload)}`.slice(0, 200);
  const delay = Math.max(0, Number(delayMs) || 0);
  const { rows } = await pool.query(
    `INSERT INTO shoes_background_jobs (queue, name, payload, idempotency_key, scheduled_for, max_attempts)
     VALUES ($1,$2,$3::jsonb,$4, NOW() + ($5::int * INTERVAL '1 millisecond'), $6)
     ON CONFLICT (queue, idempotency_key) DO NOTHING
     RETURNING id, queue, name`,
    [queue, name, JSON.stringify(payload || {}), key, delay, maxAttempts]
  );
  return { queued: Boolean(rows[0]), job: rows[0] || null, duplicate: !rows[0] };
}

async function runHandler(name, payload) {
  switch (name) {
    case "events.process":
      return eventProcessor.processBatch(payload.limit || 25);
    case "reservations.expire":
      return expire();
    case "notifications.discover":
      return notifications.discover();
    case "promotions.activate":
      return promotions.activateScheduled();
    case "cache.metrics":
      return cache.snapshotMetrics();
  case "email.price-alert":
      return notifications.deliver(payload.id);
    default:
      throw new Error(`Unknown job: ${name}`);
  }
}

async function processPgJobs(limit = 20) {
  if (!(await schemaReady())) {
    await eventProcessor.processBatch(limit);
    await expire();
    return { processed: 0, fallback: true };
  }

  const { rows: idRows } = await pool.query(
    `SELECT id FROM shoes_background_jobs
     WHERE status IN ('pending','failed') AND scheduled_for <= NOW()
     ORDER BY id ASC LIMIT $1`,
    [limit]
  );

  const results = [];
  for (const { id: jobId } of idRows) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query(
        `SELECT * FROM shoes_background_jobs WHERE id = $1 FOR UPDATE`,
        [jobId]
      );
      const row = rows[0];
      if (!row || !["pending", "failed"].includes(row.status) || new Date(row.scheduled_for) > new Date()) {
        await client.query("ROLLBACK");
        continue;
      }
      await client.query(
        `UPDATE shoes_background_jobs SET status = 'processing', attempts = attempts + 1 WHERE id = $1`,
        [row.id]
      );
      let ok = true;
      let errMsg = null;
      try {
        const outcome = await runHandler(row.name, row.payload || {});
        results.push({ id: row.id, name: row.name, ok: true, outcome });
      } catch (err) {
        ok = false;
        errMsg = String(err?.message || err);
        results.push({ id: row.id, name: row.name, ok: false, error: errMsg });
      }

      if (ok) {
        await client.query(
          `UPDATE shoes_background_jobs
             SET status = 'completed', finished_at = NOW(), last_error = NULL
           WHERE id = $1`,
          [row.id]
        );
      } else {
        const dead = row.attempts + 1 >= row.max_attempts;
        const delayMs = Math.min(3600000, 1000 * 2 ** Math.min(row.attempts + 1, 8));
        await client.query(
          `UPDATE shoes_background_jobs
             SET status = $2,
                 last_error = $3,
                 scheduled_for = NOW() + ($4::int * INTERVAL '1 millisecond')
           WHERE id = $1`,
          [row.id, dead ? "dead" : "failed", errMsg?.slice(0, 500), delayMs]
        );
      }
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      log.warn("jobs.pg_failed", { error: err?.message });
    } finally {
      client.release();
    }
  }
  return { processed: results.length, results };
}

async function listJobs({ limit = 40, status } = {}) {
  if (!(await schemaReady())) return [];
  const cap = Math.min(100, Math.max(1, Number(limit) || 40));
  const { rows } = status
    ? await pool.query(
        `SELECT id, queue, name, status, attempts, max_attempts, scheduled_for, last_error, created_at, finished_at
         FROM shoes_background_jobs WHERE status = $2 ORDER BY id DESC LIMIT $1`,
        [cap, status]
      )
    : await pool.query(
        `SELECT id, queue, name, status, attempts, max_attempts, scheduled_for, last_error, created_at, finished_at
         FROM shoes_background_jobs ORDER BY id DESC LIMIT $1`,
        [cap]
      );
  return rows;
}

async function tick() {
  const events = await eventProcessor.processBatch(30);
  const jobs = await processPgJobs(25);
  await promotions.activateScheduled().catch(() => {});
  await cache.snapshotMetrics().catch(() => {});
  let drops = { live: 0, ended: 0, notified: 0 };
  try {
    drops = await require("../drops/service").processScheduled();
  } catch {
    /* optional schema */
  }
  return { events, jobs, drops };
}

module.exports = { enqueue, processPgJobs, listJobs, tick, schemaReady, runHandler };