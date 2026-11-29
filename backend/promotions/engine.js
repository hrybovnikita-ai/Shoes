"use strict";

const { pool } = require("../db");
const pricing = require("../lib/pricing");
const { CommerceError } = require("../commerce/common");

let ready = null;

async function schemaReady(db = pool) {
  if (ready !== null) return ready;
  try {
    const { rows } = await db.query("SELECT to_regclass('public.shoes_promotions') AS t");
    ready = Boolean(rows[0]?.t);
  } catch {
    ready = false;
  }
  return ready;
}

function inWindow(row, now = new Date()) {
  if (!row.active) return false;
  if (row.starts_at && new Date(row.starts_at) > now) return false;
  if (row.ends_at && new Date(row.ends_at) < now) return false;
  if (row.usage_limit != null && row.usage_count >= row.usage_limit) return false;
  return true;
}

async function loadActive(db) {
  if (!(await schemaReady(db))) return [];
  const { rows } = await db.query(
    `SELECT * FROM shoes_promotions WHERE active = TRUE ORDER BY id ASC`
  );
  const now = new Date();
  return rows.filter((r) => inWindow(r, now));
}

async function findPromotionByCode(db, code, userId) {
  const c = pricing.normalizePromoCode(code);
  if (!c) return null;
  if (pricing.PROMO_CODES[c] && !(await schemaReady(db))) {
    return { kind: "legacy", code: c, percent_off: pricing.PROMO_CODES[c], id: null };
  }
  if (!(await schemaReady(db))) {
    if (pricing.PROMO_CODES[c]) return { kind: "legacy", code: c, percent_off: pricing.PROMO_CODES[c], id: null };
    return null;
  }
  const { rows } = await db.query(`SELECT * FROM shoes_promotions WHERE UPPER(code) = $1 LIMIT 1`, [c]);
  let promo = rows[0];
  if (promo && inWindow(promo)) {
    if (promo.kind === "personal" && userId && Number(promo.user_id) !== Number(userId)) {
      throw new CommerceError("This promo code is not available for your account", 403);
    }
    if (promo.kind === "birthday") {
      await assertBirthdayEligibility(db, userId, c);
    }
    return promo;
  }
  if (pricing.PROMO_CODES[c]) return { kind: "legacy", code: c, percent_off: pricing.PROMO_CODES[c], id: null };
  return null;
}

async function assertBirthdayEligibility(db, userId, code) {
  if (!userId) throw new CommerceError("Sign in to use a birthday discount");
  const { rows } = await db.query(
    `SELECT birthday_month, birthday_day FROM shoes_users WHERE id = $1`,
    [userId]
  );
  const u = rows[0];
  if (!u?.birthday_month || !u?.birthday_day) {
    throw new CommerceError("Add your birthday in account settings to unlock BDAY15");
  }
  const now = new Date();
  if (Number(u.birthday_month) !== now.getUTCMonth() + 1 || Number(u.birthday_day) !== now.getUTCDate()) {
    throw new CommerceError("Birthday code is only valid on your birthday (demo uses UTC)", 403);
  }
}

function bogoDiscountCents(lines, buyQty, getQty) {
  const units = [];
  for (const line of lines) {
    const price = Math.max(0, Math.round(line.unitPriceCents || 0));
    for (let i = 0; i < (line.quantity || 0); i++) units.push(price);
  }
  units.sort((a, b) => a - b);
  const group = buyQty + getQty;
  if (group < 2 || units.length < group) return 0;
  let free = 0;
  const sets = Math.floor(units.length / group);
  for (let set = 0; set < sets; set++) {
    const start = set * group;
    free += units.slice(start + buyQty, start + group).reduce((s, p) => s + p, 0);
  }
  return free;
}

function applyLineDiscounts(lines, promos) {
  let extra = 0;
  const labels = [];
  for (const promo of promos) {
    if (promo.kind === "brand" && promo.percent_off) {
      let slice = 0;
      for (const line of lines) {
        if (String(line.brand || "").toLowerCase() === String(promo.brand).toLowerCase()) {
          slice += Math.round((line.unitPriceCents * line.quantity * promo.percent_off) / 100);
        }
      }
      if (slice > 0) {
        extra += slice;
        labels.push(`${promo.brand} ${promo.percent_off}%`);
      }
    }
    if (promo.kind === "category" && promo.percent_off) {
      let slice = 0;
      for (const line of lines) {
        if (String(line.category || "").toLowerCase() === String(promo.category).toLowerCase()) {
          slice += Math.round((line.unitPriceCents * line.quantity * promo.percent_off) / 100);
        }
      }
      if (slice > 0) {
        extra += slice;
        labels.push(`${promo.category} ${promo.percent_off}%`);
      }
    }
  }
  return { extra, labels };
}

async function priceCartTotals(db, lines, rawPromo, userId = null) {
  const promoInput = pricing.normalizePromoCode(rawPromo);
  const codePromo = promoInput ? await findPromotionByCode(db, promoInput, userId) : null;

  if (promoInput && !codePromo) {
    throw new CommerceError("Invalid or expired promo code", 400);
  }

  let baseCode = "";
  let basePercent = 0;
  if (codePromo?.kind === "legacy" || codePromo?.kind === "percent" || codePromo?.kind === "personal" || codePromo?.kind === "birthday") {
    baseCode = codePromo.code || promoInput;
    basePercent = codePromo.percent_off || pricing.promoPercent(baseCode);
  } else if (codePromo?.kind === "code") {
    baseCode = codePromo.code;
    basePercent = codePromo.percent_off || 0;
  }

  const baseTotals = pricing.calculateTotals(lines, basePercent ? baseCode : "");

  const automatic = (await loadActive(db)).filter((p) => ["brand", "category"].includes(p.kind));
  const { extra: autoExtra, labels: autoLabels } = applyLineDiscounts(lines, automatic);

  let bogoExtra = 0;
  let promoCodeLabel = baseTotals.promoCode;
  let appliedPromotionId = codePromo?.id || null;

  if (codePromo?.kind === "bogo") {
    bogoExtra = bogoDiscountCents(lines, codePromo.buy_qty || 2, codePromo.get_qty || 1);
    promoCodeLabel = codePromo.code;
    appliedPromotionId = codePromo.id;
  }

  const discountCents = Math.min(
    baseTotals.subtotalCents,
    baseTotals.discountCents + autoExtra + bogoExtra
  );
  const shippingCents = baseTotals.shippingCents;
  const totalCents = Math.max(0, baseTotals.subtotalCents - discountCents + shippingCents);

  return {
    ...baseTotals,
    discountCents,
    totalCents,
    promoCode: promoCodeLabel || (autoLabels.length ? autoLabels.join(" + ") : ""),
    promoPercent: basePercent,
    promotionId: appliedPromotionId,
    promotionMeta: {
      autoLabels,
      codePromo: codePromo?.kind || null,
    },
  };
}

async function isValidPromoCode(db, code, userId = null) {
  const c = pricing.normalizePromoCode(code);
  if (!c) return true;
  if (!pricing.isValidPromoCodeFormat(c)) return false;
  if (pricing.PROMO_CODES[c]) return true;
  try {
    const promo = await findPromotionByCode(db, c, userId);
    return Boolean(promo);
  } catch {
    return false;
  }
}

async function redeemPromotion(db, { promotionId, orderId, userId }) {
  if (!promotionId || !(await schemaReady(db))) return;
  await db.query(
    `UPDATE shoes_promotions SET usage_count = usage_count + 1, updated_at = NOW() WHERE id = $1`,
    [promotionId]
  );
  await db.query(
    `INSERT INTO shoes_promotion_redemptions (promotion_id, user_id, order_id)
     VALUES ($1,$2,$3) ON CONFLICT (promotion_id, order_id) DO NOTHING`,
    [promotionId, userId || null, orderId]
  );
}

async function adminList() {
  if (!(await schemaReady())) return [];
  const { rows } = await pool.query(`SELECT * FROM shoes_promotions ORDER BY id DESC`);
  return rows.map(mapPromo);
}

function mapPromo(row) {
  return {
    id: Number(row.id),
    name: row.name,
    kind: row.kind,
    code: row.code,
    brand: row.brand,
    category: row.category,
    percentOff: row.percent_off,
    buyQty: row.buy_qty,
    getQty: row.get_qty,
    active: row.active,
    usageLimit: row.usage_limit,
    usageCount: row.usage_count,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    userId: row.user_id,
  };
}

async function adminUpsert(body) {
  if (!(await schemaReady())) throw new CommerceError("Promotion engine not migrated", 503);
  const id = body.id ? Number(body.id) : null;
  const fields = {
    name: String(body.name || "").trim().slice(0, 120),
    kind: body.kind,
    code: body.code ? pricing.normalizePromoCode(body.code) : null,
    brand: body.brand || null,
    category: body.category || null,
    percentOff: body.percentOff != null ? Number(body.percentOff) : null,
    buyQty: body.buyQty != null ? Number(body.buyQty) : null,
    getQty: body.getQty != null ? Number(body.getQty) : null,
    active: body.active !== false,
    usageLimit: body.usageLimit != null ? Number(body.usageLimit) : null,
    startsAt: body.startsAt || null,
    endsAt: body.endsAt || null,
    userId: body.userId || null,
  };
  if (!fields.name || !fields.kind) throw new CommerceError("Name and kind are required");

  if (id) {
    const { rows } = await pool.query(
      `UPDATE shoes_promotions SET
         name=$2, kind=$3, code=$4, brand=$5, category=$6, percent_off=$7,
         buy_qty=$8, get_qty=$9, active=$10, usage_limit=$11, starts_at=$12, ends_at=$13,
         user_id=$14, updated_at=NOW()
       WHERE id=$1 RETURNING *`,
      [
        id,
        fields.name,
        fields.kind,
        fields.code,
        fields.brand,
        fields.category,
        fields.percentOff,
        fields.buyQty,
        fields.getQty,
        fields.active,
        fields.usageLimit,
        fields.startsAt,
        fields.endsAt,
        fields.userId,
      ]
    );
    return mapPromo(rows[0]);
  }

  const { rows } = await pool.query(
    `INSERT INTO shoes_promotions
       (name, kind, code, brand, category, percent_off, buy_qty, get_qty, active,
        usage_limit, starts_at, ends_at, user_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     RETURNING *`,
    [
      fields.name,
      fields.kind,
      fields.code,
      fields.brand,
      fields.category,
      fields.percentOff,
      fields.buyQty,
      fields.getQty,
      fields.active,
      fields.usageLimit,
      fields.startsAt,
      fields.endsAt,
      fields.userId,
    ]
  );
  return mapPromo(rows[0]);
}

module.exports = {
  schemaReady,
  priceCartTotals,
  isValidPromoCode,
  redeemPromotion,
  loadActive,
  adminList,
  adminUpsert,
};