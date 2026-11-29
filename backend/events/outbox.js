"use strict";

const { pool } = require("../db");
const log = require("../lib/logger");

const EVENT_TYPES = new Set([
  "order.created",
  "order.shipped",
  "payment.completed",
  "inventory.low_stock",
  "customer.registered",
  "refund.completed",
  "product.changed",
]);

let schemaReady = null;

async function isReady(db = pool) {
  if (schemaReady !== null) return schemaReady;
  try {
    const { rows } = await db.query("SELECT to_regclass('public.shoes_event_outbox') AS t");
    schemaReady = Boolean(rows[0]?.t);
  } catch {
    schemaReady = false;
  }
  return schemaReady;
}

async function publish(db, { eventType, aggregateType, aggregateId, payload, idempotencyKey }) {
  if (!EVENT_TYPES.has(eventType)) throw new Error(`Unknown event type: ${eventType}`);
  if (!(await isReady(db))) return { inserted: false, skipped: true };
  const key =
    idempotencyKey ||
    `${eventType}:${aggregateType}:${aggregateId}:${payload?.nonce || ""}`.slice(0, 240);
  const { rows } = await db.query(
    `INSERT INTO shoes_event_outbox
       (event_type, aggregate_type, aggregate_id, payload, idempotency_key)
     VALUES ($1,$2,$3,$4::jsonb,$5)
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING id, event_type, idempotency_key`,
    [eventType, aggregateType, String(aggregateId), JSON.stringify(payload || {}), key]
  );
  return { inserted: Boolean(rows[0]), row: rows[0] || null, duplicate: !rows[0] };
}

async function listHistory({ limit = 50, eventType } = {}) {
  if (!(await isReady())) return [];
  const cap = Math.min(200, Math.max(1, Number(limit) || 50));
  const { rows } = await pool.query(
    eventType
      ? `SELECT * FROM shoes_event_history WHERE event_type = $2 ORDER BY processed_at DESC LIMIT $1`
      : `SELECT * FROM shoes_event_history ORDER BY processed_at DESC LIMIT $1`,
    eventType ? [cap, eventType] : [cap]
  );
  return rows;
}

async function listPending({ limit = 30 } = {}) {
  if (!(await isReady())) return [];
  const cap = Math.min(100, Math.max(1, Number(limit) || 30));
  const { rows } = await pool.query(
    `SELECT * FROM shoes_event_outbox
     WHERE status IN ('pending','failed') AND next_attempt_at <= NOW()
     ORDER BY id ASC LIMIT $1`,
    [cap]
  );
  return rows;
}

function resetSchemaCache() {
  schemaReady = null;
}

module.exports = {
  EVENT_TYPES,
  isReady,
  publish,
  listHistory,
  listPending,
  resetSchemaCache,
};