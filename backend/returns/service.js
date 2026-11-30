"use strict";

const crypto = require("node:crypto");
const { pool, orderRow, parseItems } = require("../db");
const { CommerceError, text, number, transaction } = require("../commerce/common");
const inventory = require("../commerce/inventory");
const email = require("../email");
const outbox = require("../events/outbox");
const audit = require("../audit/general");
const fraudCases = require("../fraud/service");

const RETURN_WINDOW_DAYS = 30;
const REASONS = new Set([
  "wrong_size",
  "damaged",
  "not_as_described",
  "changed_mind",
  "exchange_color",
  "other",
]);

const PHOTO_RE = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\s]{40,180000}$/;

function returnId() {
  return `RET-${crypto.randomUUID()}`;
}

function rowsReady() {
  return pool.query("SELECT to_regclass('public.shoes_return_requests') AS t").then((r) => Boolean(r.rows[0]?.t));
}

function sanitizePhotos(photos) {
  if (!Array.isArray(photos)) return [];
  const list = photos.slice(0, 3);
  return list.filter((p) => typeof p === "string" && PHOTO_RE.test(p.trim()));
}

const ACTIVE_STATUSES = new Set([
  "pending",
  "under_review",
  "approved",
  "processing",
  "requested",
  "received",
  "approved",
]);

function displayStatus(status) {
  if (status === "requested") return "pending";
  if (status === "received") return "processing";
  if (status === "refunded") return "completed";
  return status;
}

function mapReturn(row, events = []) {
  return {
    id: row.id,
    orderId: row.order_id,
    type: row.request_type,
    status: displayStatus(row.status),
    rawStatus: row.status,
    reason: row.reason,
    description: row.description || "",
    photos: Array.isArray(row.photos)
      ? row.photos
      : typeof row.photos === "string"
        ? JSON.parse(row.photos)
        : row.photos || [],
    items: parseItems(row.items),
    refundAmount: Number(row.refund_amount),
    refundStatus: row.refund_status,
    adminNote: row.admin_note || "",
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    exchangeMeta: row.exchange_meta || {},
    timeline: events.map((e) => ({
      status: displayStatus(e.status),
      message: e.message || "",
      at: new Date(e.created_at).toISOString(),
    })),
  };
}

async function loadEvents(returnId) {
  const { rows } = await pool.query(
    "SELECT * FROM shoes_return_events WHERE return_id = $1 ORDER BY created_at ASC, id ASC",
    [returnId]
  );
  return rows;
}

async function assertOrderOwned(orderId, userId) {
  const { rows } = await pool.query(
    "SELECT * FROM shoes_orders WHERE id = $1 AND user_id = $2",
    [orderId, userId]
  );
  const order = rows[0];
  if (!order) throw new CommerceError("Order not found", 404);
  return order;
}

function assertEligible(order) {
  if (!["DEMO_CONFIRMED", "PAID"].includes(order.status)) {
    throw new CommerceError("This order is not eligible for returns");
  }
  const ageMs = Date.now() - new Date(order.created_at).getTime();
  if (ageMs > RETURN_WINDOW_DAYS * 86400000) {
    throw new CommerceError(`Returns are only available within ${RETURN_WINDOW_DAYS} days of purchase`);
  }
}

async function eligibility(orderId, userId) {
  if (!(await rowsReady())) return { eligible: false, reason: "Returns are not available yet" };
  const order = await assertOrderOwned(orderId, userId);
  try {
    assertEligible(order);
  } catch (e) {
    return { eligible: false, reason: e.message, order: orderRow(order) };
  }
  const active = await pool.query(
    `SELECT id, status FROM shoes_return_requests
     WHERE order_id = $1 AND status NOT IN ('rejected','cancelled','completed','refunded')`,
    [orderId]
  );
  if (active.rowCount) {
    return {
      eligible: false,
      reason: "A return request already exists for this order",
      existingReturnId: active.rows[0].id,
      order: orderRow(order),
    };
  }
  return {
    eligible: true,
    windowDays: RETURN_WINDOW_DAYS,
    reasons: [...REASONS],
    order: orderRow(order),
  };
}

function pickItems(order, bodyItems) {
  const orderItems = parseItems(order.items);
  if (!Array.isArray(bodyItems) || !bodyItems.length) throw new CommerceError("Select at least one item to return");
  const picked = [];
  for (const line of bodyItems) {
    const idx = number(line.index ?? line.lineIndex, 0, 50, "line", true);
    const qty = number(line.quantity ?? 1, 1, 10, "quantity", true);
    const source = orderItems[idx];
    if (!source) throw new CommerceError("Invalid order line");
    if (qty > (Number(source.quantity) || 1)) throw new CommerceError("Return quantity exceeds purchased quantity");
    picked.push({
      index: idx,
      id: source.id,
      name: source.name,
      size: source.size,
      color: source.color,
      quantity: qty,
      variantId: source.variantId || null,
      unitPrice: Number(source.price) || 0,
    });
  }
  return picked;
}

function refundTotal(picked) {
  return picked.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0);
}

async function createRequest(user, body) {
  if (!(await rowsReady())) throw new CommerceError("Returns are not available yet", 503);
  const orderId = text(body.orderId, 40, "order id");
  const requestType = body.type === "exchange" ? "exchange" : "return";
  const reason = text(body.reason, 80, "reason");
  if (!REASONS.has(reason)) throw new CommerceError("Invalid return reason");
  const description = body.description ? text(body.description, 2000, "description") : "";
  const photos = sanitizePhotos(body.photos);

  const order = await assertOrderOwned(orderId, user.id);
  assertEligible(order);

  const existing = await pool.query(
    `SELECT id FROM shoes_return_requests WHERE order_id = $1 AND status NOT IN ('rejected','cancelled','completed','refunded')`,
    [orderId]
  );
  if (existing.rowCount) throw new CommerceError("A return request already exists for this order", 409);

  const exchangeMeta =
    requestType === "exchange"
      ? {
          targetSize: body.exchangeSize != null ? Number(body.exchangeSize) : null,
          targetProductId: body.exchangeProductId != null ? Number(body.exchangeProductId) : null,
          notes: body.exchangeNotes ? text(body.exchangeNotes, 500, "notes") : "",
        }
      : {};

  if (requestType === "exchange") {
    const size = exchangeMeta.targetSize;
    if (!Number.isInteger(size) || size < 35 || size > 48) {
      throw new CommerceError("Select a valid EU exchange size");
    }
  }

  const items = pickItems(order, body.items);
  const id = returnId();
  const refundAmount = requestType === "return" ? refundTotal(items) : 0;

  await transaction(pool, async (db) => {
    await db.query(
      `INSERT INTO shoes_return_requests
        (id, order_id, user_id, request_type, status, reason, description, photos, items, refund_amount, refund_status, exchange_meta)
       VALUES ($1,$2,$3,$4,'pending',$5,$6,$7,$8,$9,$10,$11)`,
      [
        id,
        orderId,
        user.id,
        requestType,
        reason,
        description,
        JSON.stringify(photos),
        JSON.stringify(items),
        refundAmount,
        requestType === "return" ? "pending" : "none",
        JSON.stringify(exchangeMeta),
      ]
    );
    await db.query(
      `INSERT INTO shoes_return_events (return_id, status, message, actor_user_id)
       VALUES ($1,'pending',$2,$3)`,
      [id, requestType === "exchange" ? "Exchange request submitted" : "Return request submitted", user.id]
    );
  });

  await fraudCases.openCase({
    orderId,
    userId: user.id,
    ip: null,
    flags: [{ code: "return_request", severity: requestType === "exchange" ? "warn" : "info" }],
  }).catch(() => {});
  await audit.recordAction({
    actorUserId: user.id,
    actorRole: "customer",
    action: "return.requested",
    entityType: "return",
    entityId: id,
    meta: { orderId, requestType },
  });

  const row = (await pool.query("SELECT * FROM shoes_return_requests WHERE id = $1", [id])).rows[0];
  const mapped = mapReturn(row, await loadEvents(id));
  const orderMapped = orderRow(order);
  await email.sendReturnStatusUpdate({
    to: order.customer_email,
    customerName: order.customer_name,
    request: mapped,
    order: orderMapped,
  }).catch(() => {});
  return mapped;
}

async function listForUser(userId) {
  if (!(await rowsReady())) return [];
  const { rows } = await pool.query(
    "SELECT * FROM shoes_return_requests WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100",
    [userId]
  );
  return Promise.all(
    rows.map(async (r) => mapReturn(r, await loadEvents(r.id)))
  );
}

async function getForUser(userId, returnId) {
  const { rows } = await pool.query(
    "SELECT * FROM shoes_return_requests WHERE id = $1 AND user_id = $2",
    [returnId, userId]
  );
  if (!rows[0]) throw new CommerceError("Return not found", 404);
  return mapReturn(rows[0], await loadEvents(returnId));
}

async function cancelForUser(userId, returnId) {
  await transaction(pool, async (db) => {
    const { rows } = await db.query(
      "SELECT * FROM shoes_return_requests WHERE id = $1 AND user_id = $2 FOR UPDATE",
      [returnId, userId]
    );
    const row = rows[0];
    if (!row) throw new CommerceError("Return not found", 404);
    if (!["pending", "requested", "under_review", "approved"].includes(row.status)) {
      throw new CommerceError("This return can no longer be cancelled");
    }
    await db.query(
      "UPDATE shoes_return_requests SET status = 'cancelled', updated_at = NOW() WHERE id = $1",
      [returnId]
    );
    await db.query(
      `INSERT INTO shoes_return_events (return_id, status, message, actor_user_id) VALUES ($1,'cancelled',$2,$3)`,
      [returnId, "Cancelled by customer", userId]
    );
  });
  return getForUser(userId, returnId);
}

async function restockItems(items) {
  const normalized = items.map((i) => ({
    id: Number(i.id),
    size: Number(i.size),
    color: String(i.color || ""),
    quantity: Number(i.quantity) || 1,
    variantId: i.variantId || null,
  }));
  await transaction(pool, async (db) => {
    await inventory.restock(db, normalized);
    const byProduct = new Map();
    for (const line of normalized) {
      byProduct.set(line.id, (byProduct.get(line.id) || 0) + line.quantity);
    }
    for (const [pid, qty] of byProduct) {
      await db.query("UPDATE shoes_products SET stock = stock + $1 WHERE id = $2", [qty, pid]);
    }
  });
}

async function listAdmin() {
  const { rows } = await pool.query(
    `SELECT r.*, o.customer_name, o.customer_email
     FROM shoes_return_requests r
     JOIN shoes_orders o ON o.id = r.order_id
     ORDER BY r.created_at DESC
     LIMIT 200`
  );
  return Promise.all(rows.map(async (r) => ({
    ...mapReturn(r, await loadEvents(r.id)),
    customerName: r.customer_name,
    customerEmail: r.customer_email,
  })));
}

async function adminAction(adminUser, returnId, body) {
  const action = text(body.action, 40, "action");
  const note = body.note ? text(body.note, 500, "admin note") : "";
  let nextStatus;
  let message = note || "";
  let items;
  let customerEmail;
  let customerName;
  let orderId;

  await transaction(pool, async (db) => {
    const { rows } = await db.query(
      `SELECT r.*, o.customer_email, o.customer_name
       FROM shoes_return_requests r
       JOIN shoes_orders o ON o.id = r.order_id
       WHERE r.id = $1 FOR UPDATE`,
      [returnId]
    );
    const row = rows[0];
    if (!row) throw new CommerceError("Return not found", 404);
    items = parseItems(row.items);
    customerEmail = row.customer_email;
    customerName = row.customer_name;
    orderId = row.order_id;
    nextStatus = row.status;

    if (action === "review") {
      if (!["pending", "requested"].includes(row.status)) throw new CommerceError("Only new requests can enter review");
      nextStatus = "under_review";
      message = message || "Request is under review";
    } else if (action === "approve") {
      if (!["pending", "requested", "under_review"].includes(row.status)) {
        throw new CommerceError("Only pending or in-review requests can be approved");
      }
      nextStatus = "approved";
      message = message || "Approved — follow packing instructions in your account";
    } else if (action === "reject") {
      if (!["pending", "requested", "under_review", "approved"].includes(row.status)) {
        throw new CommerceError("Cannot reject this return");
      }
      nextStatus = "rejected";
      message = message || "Request declined";
    } else if (action === "mark_received" || action === "mark_processing") {
      if (!["approved", "under_review"].includes(row.status) && !["approved", "requested"].includes(row.status)) {
        throw new CommerceError("Return must be approved first");
      }
      nextStatus = "processing";
      message = message || "Items received at SHOES warehouse (demo)";
    } else if (action === "complete_refund" || action === "complete") {
      if (!["processing", "received", "approved"].includes(row.status)) {
        throw new CommerceError("Mark processing before completing");
      }
      nextStatus = row.request_type === "return" ? "completed" : "completed";
      message =
        message ||
        (row.request_type === "return"
          ? "Simulated refund issued — no real money moved"
          : "Exchange completed (demo)");
    } else {
      throw new CommerceError("Unknown admin action");
    }

    await db.query(
      `UPDATE shoes_return_requests
       SET status = $2,
           admin_note = COALESCE(NULLIF($3, ''), admin_note),
           refund_status = CASE
             WHEN $2 IN ('completed','refunded') AND request_type = 'return' THEN 'simulated'
             ELSE refund_status
           END,
           updated_at = NOW()
       WHERE id = $1`,
      [returnId, nextStatus, note]
    );
    await db.query(
      `INSERT INTO shoes_return_events (return_id, status, message, actor_user_id)
       VALUES ($1,$2,$3,$4)`,
      [returnId, nextStatus, message, adminUser.id]
    );
    if (action === "complete_refund" || action === "complete") {
      await outbox.publish(db, {
        eventType: "refund.completed",
        aggregateType: "return",
        aggregateId: returnId,
        payload: { orderId, refundAmount: Number(row.refund_amount) || 0 },
        idempotencyKey: `refund.completed:${returnId}`,
      });
    }
  });

  if (action === "complete_refund" || action === "complete") {
    await restockItems(items);
    await audit.recordAction({
      actorUserId: adminUser.id,
      actorRole: "admin",
      action: "return.completed",
      entityType: "return",
      entityId: returnId,
      meta: { orderId, restocked: true },
    });
  }

  const updated = (await pool.query("SELECT * FROM shoes_return_requests WHERE id = $1", [returnId])).rows[0];
  const mapped = mapReturn(updated, await loadEvents(returnId));
  await email
    .sendReturnStatusUpdate({
      to: customerEmail,
      customerName,
      request: mapped,
      order: { id: orderId },
    })
    .catch(() => {});
  return mapped;
}

module.exports = {
  eligibility,
  createRequest,
  listForUser,
  getForUser,
  cancelForUser,
  listAdmin,
  adminAction,
  RETURN_WINDOW_DAYS,
};