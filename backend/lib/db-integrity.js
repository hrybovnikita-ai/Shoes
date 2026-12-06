"use strict";

/**
 * Read-only database integrity checks. Never mutates data.
 */

async function checkIntegrity(client) {
  const hasView = await client.query("SELECT to_regclass('public.shoes_db_integrity_snapshot') AS t");
  let snapshot = null;
  if (hasView.rows[0]?.t) {
    snapshot = (await client.query("SELECT * FROM shoes_db_integrity_snapshot")).rows[0];
  }

  const [orphanFav, orphanOrders, negStock, paidGap, dupEmails, cartOk] = await Promise.all([
    client.query(
      `SELECT COUNT(*)::int AS n FROM shoes_favorites f
       LEFT JOIN shoes_users u ON u.id = f.user_id
       LEFT JOIN shoes_products p ON p.id = f.product_id
       WHERE u.id IS NULL OR p.id IS NULL`
    ),
    client.query(
      `SELECT COUNT(*)::int AS n FROM shoes_orders o
       LEFT JOIN shoes_users u ON u.id = o.user_id
       WHERE o.user_id IS NOT NULL AND u.id IS NULL`
    ),
    client.query(`SELECT COUNT(*)::int AS n FROM shoes_products WHERE stock < 0`),
    client.query(
      `SELECT COUNT(*)::int AS n FROM shoes_orders WHERE payment_status = 'paid' AND paid_at IS NULL`
    ),
    client.query(
      `SELECT lower(email) AS email, COUNT(*)::int AS n
       FROM shoes_users WHERE email IS NOT NULL AND merged_into IS NULL
       GROUP BY 1 HAVING COUNT(*) > 1`
    ),
    client.query(`SELECT to_regclass('public.shoes_carts') AS t`),
  ]);

  const issues = [];
  if (orphanFav.rows[0].n > 0) issues.push({ code: "orphan_favorites", count: orphanFav.rows[0].n });
  if (orphanOrders.rows[0].n > 0) issues.push({ code: "orphan_orders", count: orphanOrders.rows[0].n });
  if (negStock.rows[0].n > 0) issues.push({ code: "negative_stock", count: negStock.rows[0].n });
  if (paidGap.rows[0].n > 0) issues.push({ code: "paid_missing_paid_at", count: paidGap.rows[0].n });
  // Duplicate emails are informational (multi-provider); identity linking resolves them.
  const duplicateEmails = dupEmails.rows;

  return {
    ok: issues.length === 0,
    issues,
    duplicateEmails,
    cartTablePresent: Boolean(cartOk.rows[0]?.t),
    snapshot,
  };
}

module.exports = { checkIntegrity };
