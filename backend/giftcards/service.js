"use strict";

const crypto = require("node:crypto");
const { pool } = require("../db");
const { CommerceError, number, text, transaction } = require("../commerce/common");
const email = require("../email");

const AMOUNTS = new Set([2500, 5000, 10000, 20000]);
const hash = (v) => crypto.createHash("sha256").update(String(v)).digest("hex");

const GIFT_CODE_RE = /^GC-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{8}$/;

function isCompleteGiftCode(raw) {
  return GIFT_CODE_RE.test(String(raw || "").trim().toUpperCase());
}

function normalizeGiftCode(raw) {
  const code = String(raw || "").trim().toUpperCase();
  if (!GIFT_CODE_RE.test(code)) {
    throw new CommerceError("Invalid gift card code");
  }
  return code;
}

function generateCode() {
  const raw = crypto.randomBytes(8).toString("hex").toUpperCase();
  return `GC-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 16)}`;
}

async function ready() {
  const { rows } = await pool.query("SELECT to_regclass('public.shoes_gift_cards') AS t");
  return Boolean(rows[0]?.t);
}

async function purchaseDemo(user, body) {
  if (!(await ready())) throw new CommerceError("Gift cards are not available yet", 503);
  const amountCents = number(body.amountCents ?? body.amount, 1, 99999999, "amount", true);
  if (!AMOUNTS.has(amountCents)) throw new CommerceError("Choose $25, $50, $100 or $200 demo gift card");
  const recipient = body.recipientEmail ? text(body.recipientEmail, 254, "recipient email") : user.email;
  const code = generateCode();
  const id = `GCARD-${crypto.randomUUID()}`;
  const last4 = code.slice(-4);

  await transaction(pool, async (db) => {
    await db.query(
      `INSERT INTO shoes_gift_cards
        (id, code_hash, code_last4, amount_cents, balance_cents, purchaser_user_id, recipient_email, plain_code_sent)
       VALUES ($1,$2,$3,$4,$4,$5,$6,TRUE)`,
      [id, hash(code), last4, amountCents, user.id, recipient]
    );
    await db.query(
      `INSERT INTO shoes_gift_card_ledger (gift_card_id, delta_cents, balance_after, kind, user_id)
       VALUES ($1,$2,$2,'issue',$3)`,
      [id, amountCents, user.id]
    );
  });

  await email.sendGiftCard({ to: recipient, code, amountCents, demo: true }).catch(() => {});

  try {
    const { notifyGiftCard } = require("../notifications/fromEvents");
    const usd = (amountCents / 100).toFixed(0);
    await notifyGiftCard(user.id, {
      title: "Gift card purchased",
      body: `Your $${usd} SHOES gift card is ready to share.`,
      meta: { giftCardId: id, last4 },
      idempotencyKey: `notify:gift:purchase:${id}`,
    });
  } catch {
    /* optional */
  }

  return {
    id,
    last4,
    amountCents,
    balanceCents: amountCents,
    code,
    notice: "Demo gift card — no real payment. Save this code; it is shown once.",
  };
}

async function lookupByCode(rawCode, userId) {
  const code = normalizeGiftCode(rawCode);
  const { rows } = await pool.query(
    `SELECT * FROM shoes_gift_cards WHERE code_hash = $1 AND status = 'active'`,
    [hash(code)]
  );
  const card = rows[0];
  if (!card) throw new CommerceError("Gift card not found or inactive", 404);
  if (card.balance_cents <= 0) throw new CommerceError("Gift card has no balance left");
  return {
    id: card.id,
    last4: card.code_last4,
    balanceCents: card.balance_cents,
    amountCents: card.amount_cents,
    userId,
  };
}

async function applyToTotal(db, code, userId, totalCents) {
  if (!code) return { appliedCents: 0, giftCardId: null, balanceAfter: 0 };
  const normalized = normalizeGiftCode(code);
  const cardRow = (await db.query(`SELECT * FROM shoes_gift_cards WHERE code_hash = $1 FOR UPDATE`, [hash(normalized)]))
    .rows[0];
  if (!cardRow || cardRow.status !== "active") throw new CommerceError("Invalid gift card");
  if (cardRow.balance_cents <= 0) throw new CommerceError("Gift card depleted");
  const applied = Math.min(cardRow.balance_cents, Math.max(0, totalCents));
  const balanceAfter = cardRow.balance_cents - applied;
  return { appliedCents: applied, giftCardId: cardRow.id, balanceAfter, card: cardRow };
}

async function commitRedemption(db, { giftCardId, appliedCents, balanceAfter, orderId, userId }) {
  if (!giftCardId || !appliedCents) return;
  await db.query(
    `UPDATE shoes_gift_cards SET balance_cents = $2, status = CASE WHEN $2 = 0 THEN 'depleted' ELSE status END
     WHERE id = $1`,
    [giftCardId, balanceAfter]
  );
  await db.query(
    `INSERT INTO shoes_gift_card_ledger (gift_card_id, delta_cents, balance_after, kind, order_id, user_id)
     VALUES ($1,$2,$3,'redeem',$4,$5)`,
    [giftCardId, -appliedCents, balanceAfter, orderId, userId || null]
  );
}

async function listForUser(userId) {
  if (!(await ready())) return [];
  const { rows } = await pool.query(
    `SELECT g.*,
       (SELECT jsonb_agg(jsonb_build_object(
          'id', l.id, 'deltaCents', l.delta_cents, 'balanceAfter', l.balance_after,
          'kind', l.kind, 'orderId', l.order_id, 'createdAt', l.created_at
        ) ORDER BY l.created_at DESC)
        FROM shoes_gift_card_ledger l WHERE l.gift_card_id = g.id) AS ledger
     FROM shoes_gift_cards g
     WHERE g.purchaser_user_id = $1 OR g.recipient_email IN (
       SELECT email FROM shoes_users WHERE id = $1
     )
     ORDER BY g.issued_at DESC
     LIMIT 50`,
    [userId]
  );
  return rows.map((r) => ({
    id: r.id,
    last4: r.code_last4,
    amountCents: r.amount_cents,
    balanceCents: r.balance_cents,
    status: r.status,
    issuedAt: new Date(r.issued_at).toISOString(),
    ledger: r.ledger || [],
  }));
}

module.exports = {
  purchaseDemo,
  lookupByCode,
  applyToTotal,
  commitRedemption,
  listForUser,
  isCompleteGiftCode,
  AMOUNTS,
};