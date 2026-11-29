"use strict";

const { pool } = require("../db");
const notifications = require("./service");
async function orderUserId(orderId, db = pool) {
  const { rows } = await db.query(
    `SELECT user_id, id, items::text AS items_json FROM shoes_orders WHERE id = $1`,
    [String(orderId)]
  );
  return rows[0] || null;
}

function firstItemName(itemsJson) {
  try {
    const items = JSON.parse(itemsJson || "[]");
    const name = items[0]?.name;
    return name ? String(name) : "your sneakers";
  } catch {
    return "your sneakers";
  }
}

async function handleOutboxEvent(row, db = pool) {
  if (!(await notifications.isReady(db))) return;
  const payload = row.payload || {};
  const aggregateId = String(row.aggregate_id);

  switch (row.event_type) {
    case "order.created": {
      const order = await orderUserId(aggregateId, db);
      if (!order?.user_id) return;
      const product = firstItemName(order.items_json);
      await notifications.create(db, {
        userId: order.user_id,
        category: "order",
        title: "Order confirmed",
        body: `Your ${product} order is confirmed.`,
        meta: { orderId: aggregateId, kind: "order_confirmed" },
        idempotencyKey: `notify:order.created:${aggregateId}`,
      });
      break;
    }
    case "payment.completed": {
      const order = await orderUserId(aggregateId, db);
      if (!order?.user_id) return;
      await notifications.create(db, {
        userId: order.user_id,
        category: "payment",
        title: "Payment successful",
        body:
          payload.provider === "demo"
            ? "Your demo payment was completed."
            : "Your payment was processed successfully.",
        meta: { orderId: aggregateId, provider: payload.provider || "unknown" },
        idempotencyKey: `notify:payment.completed:${aggregateId}`,
      });
      break;
    }
    case "order.shipped": {
      const order = await orderUserId(aggregateId, db);
      if (!order?.user_id) return;
      await notifications.create(db, {
        userId: order.user_id,
        category: "order",
        title: "Order shipped",
        body: "Your sneakers are on their way.",
        meta: {
          orderId: aggregateId,
          kind: "shipped",
          trackingNumber: payload.trackingNumber || null,
          carrier: payload.carrier || null,
        },
        idempotencyKey: `notify:order.shipped:${aggregateId}`,
      });
      break;
    }
    case "customer.registered": {
      const userId = Number(aggregateId) || payload.userId;
      if (!userId) return;
      await notifications.create(db, {
        userId,
        category: "promo",
        title: "Exclusive discount",
        body: "Get 20% off selected Nike sneakers with limited-time offers.",
        meta: { kind: "welcome", code: "WELCOME15" },
        idempotencyKey: `notify:customer.registered:${aggregateId}`,
      });
      break;
    }
    case "product.changed": {
      if (!payload.newArrival || !payload.productId) break;
      const productId = payload.productId;
      const { rows: prod } = await db.query(`SELECT name FROM shoes_products WHERE id = $1`, [productId]);
      const name = prod[0]?.name || "New sneaker";
      const { rows: fans } = await db.query(
        `SELECT DISTINCT user_id FROM shoes_favorites WHERE product_id = $1 AND user_id IS NOT NULL LIMIT 200`,
        [productId]
      );
      for (const { user_id } of fans) {
        await notifications.create(db, {
          userId: user_id,
          category: "arrival",
          title: "New sneaker arrival",
          body: `${name} just dropped in the SHOES catalog.`,
          meta: { productId: String(productId) },
          idempotencyKey: `notify:arrival:${productId}:${user_id}`,
        });
      }
      break;
    }
    default:
      break;
  }
}

async function notifyFulfillment(userId, orderId, status, extra = {}) {
  if (!userId) return;
  const labels = {
    delivered: { title: "Order delivered", body: "Your order has been delivered. Enjoy your new kicks!" },
    cancelled: { title: "Order cancelled", body: "Your order was cancelled." },
    out_for_delivery: { title: "Out for delivery", body: "Your package is out for delivery today." },
  };
  const copy = labels[status];
  if (!copy) return;
  await notifications.create(pool, {
    userId,
    category: "order",
    title: copy.title,
    body: copy.body,
    meta: { orderId: String(orderId), status, ...extra },
    idempotencyKey: `notify:fulfillment:${orderId}:${status}`,
  });
}

async function notifyPriceDrop(userId, { productName, price, productId, alertId }) {
  await notifications.create(pool, {
    userId,
    category: "price",
    title: "Price drop",
    body: `${productName} is now $${Number(price).toFixed(2)}.`,
    meta: { productId: String(productId), alertId: String(alertId) },
    idempotencyKey: `notify:price:${alertId}:${productId}`,
  });
}

async function notifyGiftCard(userId, { title, body, meta, idempotencyKey }) {
  await notifications.create(pool, {
    userId,
    category: "gift",
    title,
    body,
    meta: meta || {},
    idempotencyKey,
  });
}

async function notifyPromoFlash(userId, { title, body, promotionId }) {
  await notifications.create(pool, {
    userId,
    category: "promo",
    title,
    body,
    meta: { promotionId: String(promotionId) },
    idempotencyKey: `notify:promo:flash:${promotionId}:${userId}`,
  });
}

async function notifySecuritySignIn(userId, { deviceLabel, ip }) {
  await notifications.create(pool, {
    userId,
    category: "security",
    title: "Account security",
    body: ip ? `New successful sign-in from ${deviceLabel} (${ip}).` : `New successful sign-in from ${deviceLabel}.`,
    meta: { deviceLabel, ip: ip || null },
    idempotencyKey: `notify:security:${userId}:${deviceLabel}:${new Date().toISOString().slice(0, 13)}`,
  });
}

module.exports = {
  handleOutboxEvent,
  notifyFulfillment,
  notifyPriceDrop,
  notifyGiftCard,
  notifyPromoFlash,
  notifySecuritySignIn,
};