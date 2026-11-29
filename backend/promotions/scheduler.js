"use strict";

const { pool } = require("../db");

async function activateScheduled() {
  const { rows } = await pool.query("SELECT to_regclass('public.shoes_promotions') AS t");
  if (!rows[0]?.t) return { toggled: 0 };
  const now = new Date();
  await pool.query(
    `UPDATE shoes_promotions SET active = FALSE, updated_at = NOW()
     WHERE active = TRUE AND ends_at IS NOT NULL AND ends_at < $1`,
    [now]
  );
  const res = await pool.query(
    `UPDATE shoes_promotions SET active = TRUE, updated_at = NOW()
     WHERE active = FALSE AND starts_at IS NOT NULL AND starts_at <= $1
       AND (ends_at IS NULL OR ends_at > $1)
     RETURNING id, name, code`,
    [now]
  );
  if (res.rows.length) {
    try {
      const { notifyPromoFlash } = require("../notifications/fromEvents");
      const { rows: users } = await pool.query(`SELECT id FROM shoes_users ORDER BY id DESC LIMIT 50`);
      for (const promo of res.rows) {
        const label = promo.code || promo.name || "Flash sale";
        for (const u of users) {
          await notifyPromoFlash(u.id, {
            title: "Flash sale",
            body: `${label} is live now at SHOES.`,
            promotionId: promo.id,
          });
        }
      }
    } catch {
      /* optional */
    }
  }
  return { toggled: res.rowCount };
}

module.exports = { activateScheduled };