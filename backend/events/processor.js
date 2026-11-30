"use strict";

const { pool } = require("../db");
const log = require("../lib/logger");
const cache = require("../cache/service");
const outbox = require("./outbox");
const { handleOutboxEvent } = require("../notifications/fromEvents");
const loyalty = require("../loyalty/service");

const MAX_ATTEMPTS = 12;

async function handleEvent(row) {
  const payload = row.payload || {};
  switch (row.event_type) {
    case "product.changed":
      await cache.invalidateProducts();
      await cache.invalidateSearch();
      await handleOutboxEvent(row);
      break;
    case "inventory.low_stock":
      await cache.invalidateProducts();
      break;
    case "payment.completed": {
      await handleOutboxEvent(row);
      if (await loyalty.tableReady()) {
        try {
          const orderId = row.aggregate_id;
          const { rows } = await pool.query(
            `SELECT user_id, total, payment_status FROM shoes_orders WHERE id = $1`,
            [orderId]
          );
          const order = rows[0];
          if (order?.user_id && order.payment_status === "paid") {
            await loyalty.awardPurchase(order.user_id, orderId, Math.round(Number(order.total) * 100));
          }
        } catch (err) {
          log.warn("loyalty.award_failed", { error: err.message, orderId: row.aggregate_id });
        }
      }
      break;
    }
    case "order.created":
    case "order.shipped":
    case "refund.completed":
    case "customer.registered":
      await handleOutboxEvent(row);
      break;
    default:
      break;
  }
  log.info("event.processed", {
    type: row.event_type,
    aggregate: row.aggregate_id,
    note: payload.note,
  });
}

async function finalize(client, row, ok, errMsg) {
  if (ok) {
    await client.query(
      `INSERT INTO shoes_event_history
         (outbox_id, event_type, aggregate_type, aggregate_id, payload, idempotency_key,
          status, attempts, last_error, created_at, processed_at)
       VALUES ($1,$2,$3,$4,$5::jsonb,$6,'completed',$7,NULL,$8,NOW())`,
      [
        row.id,
        row.event_type,
        row.aggregate_type,
        row.aggregate_id,
        JSON.stringify(row.payload || {}),
        row.idempotency_key,
        row.attempts + 1,
        row.created_at,
      ]
    );
    await client.query(`DELETE FROM shoes_event_outbox WHERE id = $1`, [row.id]);
    return;
  }
  const attempts = row.attempts + 1;
  const dead = attempts >= MAX_ATTEMPTS;
  const delaySec = Math.min(3600, 2 ** Math.min(attempts, 8));
  await client.query(
    `UPDATE shoes_event_outbox
       SET status = $2,
           attempts = $3,
           last_error = $4,
           next_attempt_at = NOW() + ($5::int * INTERVAL '1 second')
     WHERE id = $1`,
    [row.id, dead ? "dead" : "failed", attempts, errMsg?.slice(0, 500) || "handler_error", delaySec]
  );
  if (dead) {
    await client.query(
      `INSERT INTO shoes_event_history
         (outbox_id, event_type, aggregate_type, aggregate_id, payload, idempotency_key,
          status, attempts, last_error, created_at, processed_at)
       VALUES ($1,$2,$3,$4,$5::jsonb,$6,'dead',$7,$8,$9,NOW())`,
      [
        row.id,
        row.event_type,
        row.aggregate_type,
        row.aggregate_id,
        JSON.stringify(row.payload || {}),
        row.idempotency_key,
        attempts,
        errMsg?.slice(0, 500),
        row.created_at,
      ]
    );
  }
}

async function processOne(row) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      `SELECT * FROM shoes_event_outbox WHERE id = $1 FOR UPDATE`,
      [row.id]
    );
    const current = rows[0];
    if (!current || !["pending", "failed"].includes(current.status)) {
      await client.query("ROLLBACK");
      return { skipped: true };
    }
    await client.query(
      `UPDATE shoes_event_outbox SET status = 'processing' WHERE id = $1`,
      [current.id]
    );
    let ok = true;
    let errMsg = null;
    try {
      await handleEvent(current);
    } catch (err) {
      ok = false;
      errMsg = String(err?.message || err);
    }
    await finalize(client, current, ok, errMsg);
    await client.query("COMMIT");
    return { ok, id: current.id, type: current.event_type };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function processBatch(limit = 25) {
  if (!(await outbox.isReady())) return { processed: 0, results: [] };
  const pending = await outbox.listPending({ limit });
  const results = [];
  for (const row of pending) {
    results.push(await processOne(row));
  }
  return { processed: results.filter((r) => !r.skipped).length, results };
}

module.exports = { processBatch, processOne, MAX_ATTEMPTS };