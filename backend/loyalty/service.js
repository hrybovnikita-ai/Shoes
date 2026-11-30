"use strict";

const { pool } = require("../db");
const audit = require("../audit/general");

const TIERS = [
  { name: "bronze", min: 0, discount: 0 },
  { name: "silver", min: 500, discount: 3 },
  { name: "gold", min: 2000, discount: 7 },
  { name: "diamond", min: 5000, discount: 12 },
];

function tierForLifetime(lifetime) {
  let tier = TIERS[0];
  for (const t of TIERS) {
    if (lifetime >= t.min) tier = t;
  }
  return tier;
}

let ready = null;

async function tableReady() {
  if (ready !== null) return ready;
  const { rows } = await pool.query("SELECT to_regclass('public.shoes_loyalty_accounts') AS t");
  ready = Boolean(rows[0]?.t);
  return ready;
}

async function ensureAccount(userId, client = pool) {
  if (!(await tableReady())) return null;
  await client.query(
    `INSERT INTO shoes_loyalty_accounts (user_id) VALUES ($1)
     ON CONFLICT (user_id) DO NOTHING`,
    [userId]
  );
  const { rows } = await client.query(`SELECT * FROM shoes_loyalty_accounts WHERE user_id = $1`, [userId]);
  return rows[0] || null;
}

async function getAccount(userId) {
  const row = await ensureAccount(userId);
  if (!row) return null;
  const tier = tierForLifetime(row.lifetime_points);
  return {
    points: row.points,
    lifetimePoints: row.lifetime_points,
    tier: row.tier,
    computedTier: tier.name,
    discountPercent: Number(row.discount_percent) || tier.discount,
    tiers: TIERS,
  };
}

async function listLedger(userId, limit = 50) {
  if (!(await tableReady())) return [];
  const { rows } = await pool.query(
    `SELECT id, delta, balance_after, reason, order_id, meta, created_at
     FROM shoes_loyalty_ledger WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
    [userId, Math.min(limit, 100)]
  );
  return rows.map((r) => ({
    id: String(r.id),
    delta: r.delta,
    balanceAfter: r.balance_after,
    reason: r.reason,
    orderId: r.order_id,
    meta: r.meta || {},
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

async function awardPurchase(userId, orderId, totalCents) {
  if (!(await tableReady()) || !userId) return null;
  const points = Math.max(1, Math.floor(Number(totalCents) / 100));
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await ensureAccount(userId, client);
    const { rows } = await client.query(
      `UPDATE shoes_loyalty_accounts
         SET points = points + $2,
             lifetime_points = lifetime_points + $2,
             updated_at = NOW()
       WHERE user_id = $1
       RETURNING *`,
      [userId, points]
    );
    const row = rows[0];
    const tier = tierForLifetime(row.lifetime_points);
    await client.query(
      `UPDATE shoes_loyalty_accounts SET tier = $2, discount_percent = $3 WHERE user_id = $1`,
      [userId, tier.name, tier.discount]
    );
    await client.query(
      `INSERT INTO shoes_loyalty_ledger (user_id, delta, balance_after, reason, order_id, meta)
       VALUES ($1,$2,$3,'purchase_completed',$4,$5)`,
      [userId, points, row.points + points, orderId, JSON.stringify({ totalCents })]
    );
    await client.query("COMMIT");
    await audit.recordAction({
      actorUserId: userId,
      actorRole: "customer",
      action: "loyalty.points_awarded",
      entityType: "order",
      entityId: orderId,
      meta: { points, tier: tier.name },
    });
    return { pointsAwarded: points, tier: tier.name };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

async function redeemPoints(userId, points) {
  const redeem = Math.floor(Number(points));
  if (!Number.isInteger(redeem) || redeem < 50) {
    const err = new Error("Minimum redemption is 50 points");
    err.status = 400;
    throw err;
  }
  if (!(await tableReady())) {
    const err = new Error("Loyalty is not available yet");
    err.status = 503;
    throw err;
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(`SELECT points FROM shoes_loyalty_accounts WHERE user_id = $1 FOR UPDATE`, [userId]);
    const balance = rows[0]?.points || 0;
    if (balance < redeem) {
      const err = new Error("Not enough points");
      err.status = 400;
      throw err;
    }
    const next = balance - redeem;
    await client.query(`UPDATE shoes_loyalty_accounts SET points = $2, updated_at = NOW() WHERE user_id = $1`, [userId, next]);
    const creditCents = redeem;
    await client.query(
      `INSERT INTO shoes_loyalty_ledger (user_id, delta, balance_after, reason, meta)
       VALUES ($1,$2,$3,'redeem_store_credit',$4)`,
      [userId, -redeem, next, JSON.stringify({ creditCents })]
    );
    await client.query("COMMIT");
    await audit.recordAction({
      actorUserId: userId,
      actorRole: "customer",
      action: "loyalty.redeemed",
      meta: { points: redeem, creditCents },
    });
    return { pointsRedeemed: redeem, storeCreditCents: creditCents, balance: next };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { TIERS, getAccount, listLedger, awardPurchase, redeemPoints, tableReady };