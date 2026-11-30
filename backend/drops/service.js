"use strict";

const { pool } = require("../db");
const { CommerceError, text, number } = require("../commerce/common");
const audit = require("../audit/general");
const { publishToUser } = require("../notifications/publish");
const log = require("../lib/logger");

let ready = null;

async function tablesReady() {
  if (ready !== null) return ready;
  const { rows } = await pool.query("SELECT to_regclass('public.shoes_product_drops') AS t");
  ready = Boolean(rows[0]?.t);
  return ready;
}

function assertReady() {
  if (!ready && ready !== false) return tablesReady();
  if (!ready) throw new CommerceError("Drops calendar is not available yet", 503);
}

function mapDrop(row, extra = {}) {
  return {
    id: String(row.id),
    productId: row.product_id,
    title: row.title,
    slug: row.slug,
    blurb: row.blurb || "",
    startsAt: new Date(row.starts_at).toISOString(),
    endsAt: new Date(row.ends_at).toISOString(),
    status: row.status,
    productName: row.product_name,
    productImage: row.image,
    productPrice: row.price != null ? Number(row.price) : undefined,
    waitlistCount: row.waitlist_count != null ? Number(row.waitlist_count) : undefined,
    ...extra,
  };
}

async function listCalendar({ status } = {}) {
  await assertReady();
  let where = "1=1";
  const params = [];
  if (status) {
    params.push(String(status).slice(0, 20));
    where = `d.status = $${params.length}`;
  }
  const { rows } = await pool.query(
    `SELECT d.*, p.name AS product_name, p.image, p.price,
            (SELECT COUNT(*)::int FROM shoes_drop_waitlist w WHERE w.drop_id = d.id) AS waitlist_count
     FROM shoes_product_drops d
     JOIN shoes_products p ON p.id = d.product_id
     WHERE ${where}
     ORDER BY d.starts_at ASC
     LIMIT 60`,
    params
  );
  return rows.map((r) => mapDrop(r));
}

async function getDrop(slugOrId, viewerId) {
  await assertReady();
  const byId = /^\d+$/.test(String(slugOrId));
  const { rows } = await pool.query(
    `SELECT d.*, p.name AS product_name, p.image, p.price,
            (SELECT COUNT(*)::int FROM shoes_drop_waitlist w WHERE w.drop_id = d.id) AS waitlist_count
     FROM shoes_product_drops d
     JOIN shoes_products p ON p.id = d.product_id
     WHERE ${byId ? "d.id = $1" : "d.slug = $1"}`,
    [byId ? Number(slugOrId) : String(slugOrId)]
  );
  const row = rows[0];
  if (!row) throw new CommerceError("Drop not found", 404);
  let onWaitlist = false;
  if (viewerId) {
    const w = await pool.query(`SELECT 1 FROM shoes_drop_waitlist WHERE drop_id = $1 AND user_id = $2`, [row.id, viewerId]);
    onWaitlist = w.rowCount > 0;
  }
  return mapDrop(row, { onWaitlist });
}

async function joinWaitlist(user, dropId) {
  await assertReady();
  const drop = await pool.query(`SELECT * FROM shoes_product_drops WHERE id = $1`, [dropId]);
  if (!drop.rows[0]) throw new CommerceError("Drop not found", 404);
  if (drop.rows[0].status === "ended") throw new CommerceError("This drop has ended");
  try {
    await pool.query(`INSERT INTO shoes_drop_waitlist (drop_id, user_id) VALUES ($1,$2)`, [dropId, user.id]);
  } catch (e) {
    if (e.code === "23505") throw new CommerceError("Already on the waitlist", 409);
    throw e;
  }
  await audit.recordAction({
    actorUserId: user.id,
    action: "drop.waitlist_join",
    entityType: "drop",
    entityId: String(dropId),
  });
  return getDrop(dropId, user.id);
}

async function leaveWaitlist(user, dropId) {
  await pool.query(`DELETE FROM shoes_drop_waitlist WHERE drop_id = $1 AND user_id = $2`, [dropId, user.id]);
  return getDrop(dropId, user.id);
}

async function myWaitlist(user) {
  const { rows } = await pool.query(
    `SELECT d.*, p.name AS product_name, p.image, p.price, w.joined_at, w.notified_at
     FROM shoes_drop_waitlist w
     JOIN shoes_product_drops d ON d.id = w.drop_id
     JOIN shoes_products p ON p.id = d.product_id
     WHERE w.user_id = $1
     ORDER BY d.starts_at ASC`,
    [user.id]
  );
  return rows.map((r) => ({
    ...mapDrop(r),
    joinedAt: new Date(r.joined_at).toISOString(),
    notifiedAt: r.notified_at ? new Date(r.notified_at).toISOString() : null,
  }));
}

async function adminUpsert(admin, body) {
  await assertReady();
  const productId = number(body.productId, 1, 2147483647, "product");
  const title = text(body.title, 120, "title");
  const slug = text(body.slug, 80, "slug").toLowerCase().replace(/[^a-z0-9-]/g, "-");
  const blurb = body.blurb ? text(body.blurb, 600, "blurb") : "";
  const startsAt = new Date(body.startsAt);
  const endsAt = new Date(body.endsAt);
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || endsAt <= startsAt) {
    throw new CommerceError("Invalid schedule");
  }
  const status = ["scheduled", "live", "ended"].includes(body.status) ? body.status : "scheduled";
  if (body.id) {
    const { rows } = await pool.query(
      `UPDATE shoes_product_drops
       SET product_id = $2, title = $3, slug = $4, blurb = $5, starts_at = $6, ends_at = $7, status = $8, updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [body.id, productId, title, slug, blurb || null, startsAt, endsAt, status]
    );
    if (!rows[0]) throw new CommerceError("Drop not found", 404);
    return mapDrop(rows[0]);
  }
  const { rows } = await pool.query(
    `INSERT INTO shoes_product_drops (product_id, title, slug, blurb, starts_at, ends_at, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [productId, title, slug, blurb || null, startsAt, endsAt, status]
  );
  await audit.recordAction({
    actorUserId: admin.id,
    actorRole: "admin",
    action: "drop.created",
    entityType: "drop",
    entityId: String(rows[0].id),
  });
  const full = await pool.query(
    `SELECT d.*, p.name AS product_name, p.image, p.price FROM shoes_product_drops d
     JOIN shoes_products p ON p.id = d.product_id WHERE d.id = $1`,
    [rows[0].id]
  );
  return mapDrop(full.rows[0]);
}

async function processScheduled() {
  if (!(await tablesReady())) return { live: 0, ended: 0, notified: 0 };
  let notified = 0;

  const toLive = await pool.query(
    `UPDATE shoes_product_drops
     SET status = 'live', updated_at = NOW()
     WHERE status = 'scheduled' AND starts_at <= NOW() AND ends_at > NOW()
     RETURNING id, title, slug`
  );

  const toEnd = await pool.query(
    `UPDATE shoes_product_drops
     SET status = 'ended', updated_at = NOW()
     WHERE status IN ('scheduled','live') AND ends_at <= NOW()
     RETURNING id`
  );

  for (const drop of toLive.rows) {
    const waiters = await pool.query(
      `SELECT w.user_id FROM shoes_drop_waitlist w WHERE w.drop_id = $1 AND w.notified_at IS NULL`,
      [drop.id]
    );
    for (const w of waiters.rows) {
      await publishToUser(w.user_id, {
        action: "created",
        notification: {
          id: `drop-live-${drop.id}-${w.user_id}`,
          category: "drops",
          icon: "bell",
          title: "Drop is live",
          body: `${drop.title} is live now (demo).`,
          meta: { slug: drop.slug, dropId: String(drop.id) },
          read: false,
          createdAt: new Date().toISOString(),
        },
      });
      await pool.query(`UPDATE shoes_drop_waitlist SET notified_at = NOW() WHERE drop_id = $1 AND user_id = $2`, [
        drop.id,
        w.user_id,
      ]);
      notified++;
    }
  }

  log.info("drops.tick", { live: toLive.rowCount, ended: toEnd.rowCount, notified });
  return { live: toLive.rowCount, ended: toEnd.rowCount, notified };
}

module.exports = {
  tablesReady,
  listCalendar,
  getDrop,
  joinWaitlist,
  leaveWaitlist,
  myWaitlist,
  adminUpsert,
  processScheduled,
};