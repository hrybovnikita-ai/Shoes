"use strict";

const { pool, productRow } = require("../db");
const { CommerceError, number, text, transaction } = require("../commerce/common");
const outbox = require("../events/outbox");

const LOW_THRESHOLD = Number(process.env.WAREHOUSE_LOW_STOCK || 3);

async function ready() {
  const { rows } = await pool.query("SELECT to_regclass('public.shoes_warehouses') AS t");
  return Boolean(rows[0]?.t);
}

async function listWarehouses() {
  const { rows } = await pool.query("SELECT * FROM shoes_warehouses ORDER BY id");
  return rows;
}

async function inventoryByWarehouse() {
  const { rows } = await pool.query(
    `SELECT w.id AS warehouse_id, w.code, w.name, w.region,
            p.id AS product_id, p.name, p.brand, v.id AS variant_id, v.size, v.color, v.stock
     FROM shoes_warehouses w
     LEFT JOIN shoes_variants v ON v.warehouse_id = w.id
     LEFT JOIN shoes_products p ON p.id = v.product_id
     ORDER BY w.id, p.id, v.size, v.color`
  );
  return rows;
}

async function recordMovement(db, {
  warehouseId,
  productId,
  variantId,
  type,
  quantity,
  balanceAfter,
  note,
  actorUserId,
}) {
  await db.query(
    `INSERT INTO shoes_stock_movements
      (warehouse_id, product_id, variant_id, movement_type, quantity, balance_after, note, actor_user_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [warehouseId, productId, variantId, type, quantity, balanceAfter, note, actorUserId || null]
  );
}

async function ensureLowStockAlert(db, variantId, stock) {
  if (stock > LOW_THRESHOLD) {
    await db.query(
      `UPDATE shoes_stock_alerts SET resolved_at = NOW() WHERE variant_id = $1 AND resolved_at IS NULL`,
      [variantId]
    );
    return;
  }
  const ins = await db.query(
    `INSERT INTO shoes_stock_alerts (variant_id, threshold)
     SELECT $1, $2
     WHERE NOT EXISTS (
       SELECT 1 FROM shoes_stock_alerts WHERE variant_id = $1 AND resolved_at IS NULL
     )
     RETURNING id`,
    [variantId, LOW_THRESHOLD]
  );
  if (ins.rowCount) {
    await outbox.publish(db, {
      eventType: "inventory.low_stock",
      aggregateType: "variant",
      aggregateId: String(variantId),
      payload: { stock, threshold: LOW_THRESHOLD },
      idempotencyKey: `inventory.low_stock:${variantId}:${stock}`,
    });
  }
}

async function adjustVariant(adminUser, variantId, body) {
  const stock = number(body.stock, 0, 1000000, "stock", true);
  const note = body.note ? text(body.note, 300, "note") : "Manual adjustment";
  const warehouseId = body.warehouseId ? number(body.warehouseId, 1, 9999, "warehouse", true) : null;

  return transaction(pool, async (db) => {
    const { rows } = await db.query("SELECT * FROM shoes_variants WHERE id = $1 FOR UPDATE", [variantId]);
    const v = rows[0];
    if (!v) throw new CommerceError("Variant not found", 404);
    const delta = stock - Number(v.stock);
    await db.query(
      `UPDATE shoes_variants SET stock = $2, version = version + 1,
         warehouse_id = COALESCE($3, warehouse_id) WHERE id = $1`,
      [variantId, stock, warehouseId]
    );
    await recordMovement(db, {
      warehouseId: warehouseId || v.warehouse_id,
      productId: v.product_id,
      variantId,
      type: "adjustment",
      quantity: delta,
      balanceAfter: stock,
      note,
      actorUserId: adminUser.id,
    });
    await ensureLowStockAlert(db, variantId, stock);
    const productStock = (
      await db.query("SELECT COALESCE(SUM(stock),0)::int AS n FROM shoes_variants WHERE product_id=$1", [v.product_id])
    ).rows[0].n;
    await db.query("UPDATE shoes_products SET stock = $2 WHERE id = $1", [v.product_id, productStock]);
    return { variantId, stock, delta };
  });
}

async function movementHistory(limit = 100) {
  const { rows } = await pool.query(
    `SELECT m.*, p.name AS product_name, w.code AS warehouse_code
     FROM shoes_stock_movements m
     LEFT JOIN shoes_products p ON p.id = m.product_id
     LEFT JOIN shoes_warehouses w ON w.id = m.warehouse_id
     ORDER BY m.created_at DESC
     LIMIT $1`,
    [Math.min(limit, 300)]
  );
  return rows.map((r) => ({
    id: String(r.id),
    type: r.movement_type,
    quantity: r.quantity,
    balanceAfter: r.balance_after,
    note: r.note,
    productName: r.product_name,
    warehouse: r.warehouse_code,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

async function lowStockAlerts() {
  const { rows } = await pool.query(
    `SELECT a.id, a.threshold, v.id AS variant_id, v.size, v.color, v.stock, p.id AS product_id, p.name, p.brand, w.code AS warehouse
     FROM shoes_stock_alerts a
     JOIN shoes_variants v ON v.id = a.variant_id
     JOIN shoes_products p ON p.id = v.product_id
     LEFT JOIN shoes_warehouses w ON w.id = v.warehouse_id
     WHERE a.resolved_at IS NULL AND v.stock <= a.threshold
     ORDER BY v.stock ASC, p.name
     LIMIT 200`
  );
  return rows;
}

async function shortagePredictions() {
  const { rows } = await pool.query(
    `WITH sold AS (
       SELECT (i->>'id')::int AS product_id, SUM((i->>'quantity')::int) AS units
       FROM shoes_orders o, jsonb_array_elements(o.items) i
       WHERE o.created_at > NOW() - INTERVAL '30 days'
         AND o.status IN ('DEMO_CONFIRMED', 'PAID')
       GROUP BY 1
     )
     SELECT p.id, p.name, p.brand, p.stock, COALESCE(s.units, 0)::int AS sold_30d,
            CASE WHEN COALESCE(s.units,0) = 0 THEN NULL
                 ELSE GREATEST(0, CEIL(COALESCE(s.units,0)::numeric / 30 * 14)::int)
            END AS predicted_need_14d
     FROM shoes_products p
     LEFT JOIN sold s ON s.product_id = p.id
     WHERE p.stock <= GREATEST(3, COALESCE(s.units,0) / 10)
     ORDER BY p.stock ASC, sold_30d DESC NULLS LAST
     LIMIT 40`
  );
  return rows.map((r) => ({
    productId: r.id,
    name: r.name,
    brand: r.brand,
    stock: r.stock,
    sold30d: r.sold_30d,
    predictedNeed14d: r.predicted_need_14d,
  }));
}

async function logSaleFromOrder(client, items, actorUserId) {
  if (!(await ready())) return;
  for (const item of items) {
    if (!item.variantId) continue;
    const v = (
      await client.query("SELECT * FROM shoes_variants WHERE id = $1", [item.variantId])
    ).rows[0];
    if (!v) continue;
    await recordMovement(client, {
      warehouseId: v.warehouse_id,
      productId: v.product_id,
      variantId: v.id,
      type: "sale",
      quantity: -Number(item.quantity || 1),
      balanceAfter: Number(v.stock),
      note: "Demo order",
      actorUserId,
    });
    await ensureLowStockAlert(client, v.id, Number(v.stock));
  }
}

module.exports = {
  listWarehouses,
  inventoryByWarehouse,
  adjustVariant,
  movementHistory,
  lowStockAlerts,
  shortagePredictions,
  logSaleFromOrder,
  recordMovement,
};