"use strict";

const { pool } = require("../db");
const { CommerceError, text, number, transaction } = require("../commerce/common");
const audit = require("../audit/general");
const fraudCases = require("../fraud/service");
const { publishToUser } = require("../notifications/publish");
const userBlocks = require("../lib/userBlocks");
const { clientIp } = require("../lib/rateLimit");

const CONDITIONS = new Set(["new", "like_new", "worn"]);

let ready = null;

async function tablesReady() {
  if (ready !== null) return ready;
  const { rows } = await pool.query("SELECT to_regclass('public.shoes_swap_listings') AS t");
  ready = Boolean(rows[0]?.t);
  return ready;
}

function assertReady() {
  if (!ready && ready !== false) return tablesReady();
  if (!ready) throw new CommerceError("Swap marketplace is not available yet", 503);
}

function mapListing(row, extra = {}) {
  return {
    id: String(row.id),
    userId: row.user_id,
    productId: row.product_id,
    productName: row.product_name || row.name,
    sizeEu: row.size_eu,
    condition: row.shoe_condition,
    notes: row.notes || "",
    status: row.status,
    ownerName: row.display_name || row.customer_name || "Member",
    ownerEmail: row.email,
    createdAt: new Date(row.created_at).toISOString(),
    offerCount: row.offer_count != null ? Number(row.offer_count) : undefined,
    ...extra,
  };
}

async function listPublic({ productId, sizeEu, limit = 30, offset = 0 } = {}) {
  await assertReady();
  const lim = Math.min(Number(limit) || 30, 60);
  const off = Math.max(0, Number(offset) || 0);
  const params = [lim, off];
  let where = "l.status = 'active'";
  if (productId) {
    params.push(Number(productId));
    where += ` AND l.product_id = $${params.length}`;
  }
  if (sizeEu) {
    params.push(Number(sizeEu));
    where += ` AND l.size_eu = $${params.length}`;
  }
  const { rows } = await pool.query(
    `SELECT l.*, p.name AS product_name, u.email,
            COALESCE(o.customer_name, split_part(u.email,'@',1)) AS display_name,
            (SELECT COUNT(*)::int FROM shoes_swap_offers o WHERE o.listing_id = l.id AND o.status = 'pending') AS offer_count
     FROM shoes_swap_listings l
     JOIN shoes_products p ON p.id = l.product_id
     JOIN shoes_users u ON u.id = l.user_id
     LEFT JOIN LATERAL (
       SELECT customer_name FROM shoes_orders WHERE user_id = u.id ORDER BY created_at DESC LIMIT 1
     ) o ON TRUE
     WHERE ${where}
     ORDER BY l.created_at DESC
     LIMIT $1 OFFSET $2`,
    params
  );
  return rows.map((r) => mapListing(r));
}

async function createListing(user, body, req) {
  await assertReady();
  const productId = number(body.productId, 1, 2147483647, "product");
  const sizeEu = number(body.sizeEu ?? body.size, 35, 50, "size");
  const condition = CONDITIONS.has(body.condition) ? body.condition : "like_new";
  const notes = body.notes ? text(body.notes, 500, "notes") : "";
  const { rows: prod } = await pool.query("SELECT id FROM shoes_products WHERE id = $1", [productId]);
  if (!prod[0]) throw new CommerceError("Product not found", 404);

  const recent = await pool.query(
    `SELECT COUNT(*)::int AS n FROM shoes_swap_listings
     WHERE user_id = $1 AND created_at > NOW() - INTERVAL '1 hour'`,
    [user.id]
  );
  if ((recent.rows[0]?.n || 0) >= 8) {
    await fraudCases.openCase({
      userId: user.id,
      ip: clientIp(req),
      flags: [{ code: "swap_spam", severity: "warn", detail: "many listings in 1h" }],
    });
    throw new CommerceError("Too many listings — try again later", 429);
  }

  const { rows } = await pool.query(
    `INSERT INTO shoes_swap_listings (user_id, product_id, size_eu, shoe_condition, notes)
     VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [user.id, productId, sizeEu, condition, notes || null]
  );
  const listing = rows[0];
  const full = await pool.query(
    `SELECT l.*, p.name AS product_name FROM shoes_swap_listings l
     JOIN shoes_products p ON p.id = l.product_id WHERE l.id = $1`,
    [listing.id]
  );
  await audit.recordAction({
    actorUserId: user.id,
    action: "swap.listing_created",
    entityType: "swap_listing",
    entityId: String(listing.id),
    ip: clientIp(req),
  });
  return mapListing(full.rows[0]);
}

async function cancelListing(user, listingId) {
  await assertReady();
  const { rows } = await pool.query(
    `UPDATE shoes_swap_listings SET status = 'cancelled', updated_at = NOW()
     WHERE id = $1 AND user_id = $2 AND status = 'active' RETURNING *`,
    [listingId, user.id]
  );
  if (!rows[0]) throw new CommerceError("Listing not found or not active", 404);
  await pool.query(
    `UPDATE shoes_swap_offers SET status = 'cancelled', updated_at = NOW()
     WHERE listing_id = $1 AND status = 'pending'`,
    [listingId]
  );
  return mapListing(rows[0]);
}

async function createOffer(user, listingId, body, req) {
  await assertReady();
  const productId = number(body.productId, 1, 2147483647, "product");
  const sizeEu = number(body.sizeEu ?? body.size, 35, 50, "size");
  const message = body.message ? text(body.message, 500, "message") : "";

  const { rows: listings } = await pool.query(
    `SELECT * FROM shoes_swap_listings WHERE id = $1 AND status = 'active'`,
    [listingId]
  );
  const listing = listings[0];
  if (!listing) throw new CommerceError("Listing not found", 404);
  if (listing.user_id === user.id) throw new CommerceError("Cannot offer on your own listing");
  await userBlocks.assertCanInteract(user.id, listing.user_id);

  let offerRowId;
  try {
    const { rows: ins } = await pool.query(
      `INSERT INTO shoes_swap_offers (listing_id, offerer_id, product_id, size_eu, message)
       VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [listingId, user.id, productId, sizeEu, message || null]
    );
    offerRowId = ins[0].id;
  } catch (e) {
    if (e.code === "23505") throw new CommerceError("You already have a pending offer on this listing", 409);
    throw e;
  }

  await publishToUser(listing.user_id, {
    action: "created",
    notification: {
      id: `swap-offer-${listingId}-${user.id}`,
      category: "swap",
      icon: "bell",
      title: "New swap offer",
      body: message.slice(0, 100) || "Someone wants to trade sizes with you.",
      meta: { listingId: String(listingId) },
      read: false,
      createdAt: new Date().toISOString(),
    },
  });

  await audit.recordAction({
    actorUserId: user.id,
    action: "swap.offer_created",
    entityType: "swap_listing",
    entityId: String(listingId),
    ip: clientIp(req),
  });

  return getOfferForUser(user, offerRowId);
}

function mapOffer(row, extra = {}) {
  return {
    id: String(row.id),
    listingId: String(row.listing_id),
    offererId: row.offerer_id,
    productId: row.product_id,
    productName: row.product_name,
    sizeEu: row.size_eu,
    message: row.message || "",
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
    listingOwnerId: row.listing_owner_id,
    ...extra,
  };
}

async function getOfferForUser(user, offerId) {
  const { rows } = await pool.query(
    `SELECT o.*, p.name AS product_name, l.user_id AS listing_owner_id
     FROM shoes_swap_offers o
     JOIN shoes_products p ON p.id = o.product_id
     JOIN shoes_swap_listings l ON l.id = o.listing_id
     WHERE o.id = $1`,
    [offerId]
  );
  const row = rows[0];
  if (!row) throw new CommerceError("Offer not found", 404);
  if (row.offerer_id !== user.id && row.listing_owner_id !== user.id) {
    throw new CommerceError("Not allowed", 403);
  }
  return mapOffer(row);
}

async function listMyListings(user) {
  await assertReady();
  const { rows } = await pool.query(
    `SELECT l.*, p.name AS product_name,
            (SELECT COUNT(*)::int FROM shoes_swap_offers o WHERE o.listing_id = l.id AND o.status = 'pending') AS offer_count
     FROM shoes_swap_listings l
     JOIN shoes_products p ON p.id = l.product_id
     WHERE l.user_id = $1
     ORDER BY l.created_at DESC LIMIT 100`,
    [user.id]
  );
  return rows.map((r) => mapListing(r));
}

async function listMyOffers(user) {
  const { rows } = await pool.query(
    `SELECT o.*, p.name AS product_name, l.user_id AS listing_owner_id
     FROM shoes_swap_offers o
     JOIN shoes_products p ON p.id = o.product_id
     JOIN shoes_swap_listings l ON l.id = o.listing_id
     WHERE o.offerer_id = $1 OR l.user_id = $1
     ORDER BY o.created_at DESC LIMIT 100`,
    [user.id]
  );
  return rows.map((r) =>
    mapOffer(r, {
      canAccept: r.listing_owner_id === user.id && r.status === "pending",
      canCancel: r.offerer_id === user.id && r.status === "pending",
    })
  );
}

async function decideOffer(owner, offerId, action, req) {
  const act = action === "accept" ? "accept" : action === "reject" ? "reject" : action === "cancel" ? "cancel" : null;
  if (!act) throw new CommerceError("Invalid action");

  let notifyOffererId = null;

  await transaction(pool, async (db) => {
    const { rows } = await db.query(
      `SELECT o.*, l.user_id AS listing_owner_id, l.status AS listing_status
       FROM shoes_swap_offers o
       JOIN shoes_swap_listings l ON l.id = o.listing_id
       WHERE o.id = $1 FOR UPDATE`,
      [offerId]
    );
    const offer = rows[0];
    if (!offer) throw new CommerceError("Offer not found", 404);

    if (act === "cancel") {
      if (offer.offerer_id !== owner.id) throw new CommerceError("Only the offerer can cancel", 403);
      if (offer.status !== "pending") throw new CommerceError("Offer is not pending");
      await db.query(`UPDATE shoes_swap_offers SET status = 'cancelled', updated_at = NOW() WHERE id = $1`, [offerId]);
      return;
    }

    if (offer.listing_owner_id !== owner.id) throw new CommerceError("Only the listing owner can decide", 403);
    if (offer.status !== "pending") throw new CommerceError("Offer is not pending");

    if (act === "accept") {
      await db.query(`UPDATE shoes_swap_offers SET status = 'accepted', updated_at = NOW() WHERE id = $1`, [offerId]);
      await db.query(
        `UPDATE shoes_swap_offers SET status = 'rejected', updated_at = NOW()
         WHERE listing_id = $1 AND id <> $2 AND status = 'pending'`,
        [offer.listing_id, offerId]
      );
      await db.query(`UPDATE shoes_swap_listings SET status = 'matched', updated_at = NOW() WHERE id = $1`, [offer.listing_id]);
      notifyOffererId = offer.offerer_id;
    } else {
      await db.query(`UPDATE shoes_swap_offers SET status = 'rejected', updated_at = NOW() WHERE id = $1`, [offerId]);
    }
  });

  if (notifyOffererId) {
    await publishToUser(notifyOffererId, {
      action: "created",
      notification: {
        id: `swap-accepted-${offerId}`,
        category: "swap",
        icon: "spark",
        title: "Swap offer accepted",
        body: "Your size swap offer was accepted (demo).",
        meta: { offerId: String(offerId) },
        read: false,
        createdAt: new Date().toISOString(),
      },
    });
  }

  await audit.recordAction({
    actorUserId: owner.id,
    action: `swap.offer_${act}`,
    entityType: "swap_offer",
    entityId: String(offerId),
    ip: clientIp(req),
  });

  return getOfferForUser(owner, offerId);
}

module.exports = {
  tablesReady,
  listPublic,
  createListing,
  cancelListing,
  createOffer,
  listMyListings,
  listMyOffers,
  decideOffer,
};