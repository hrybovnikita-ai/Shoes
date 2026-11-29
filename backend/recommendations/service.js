"use strict";

const { pool, productRow } = require("../db");
const searchInsights = require("../commerce/searchInsights");
const cache = require("../cache/service");

async function viewsReady() {
  const { rows } = await pool.query("SELECT to_regclass('public.shoes_product_views') AS t");
  return Boolean(rows[0]?.t);
}

async function recordView({ productId, userId, deviceKey }) {
  if (!(await viewsReady())) return { recorded: false };
  const pid = Number(productId);
  if (!Number.isInteger(pid) || pid < 1) return { recorded: false };
  await pool.query(
    `INSERT INTO shoes_product_views (user_id, device_key, product_id) VALUES ($1,$2,$3)`,
    [userId || null, deviceKey || null, pid]
  );
  if (userId) {
    try {
      const meta = await pool.query("SELECT brand, category FROM shoes_products WHERE id=$1", [pid]);
      const p = meta.rows[0];
      if (p) {
        await pool.query(
          `INSERT INTO shoes_user_style_preferences (user_id, brands, categories, updated_at)
           VALUES ($1, jsonb_build_array($2), jsonb_build_array($3), NOW())
           ON CONFLICT (user_id) DO UPDATE SET
             brands = (
               SELECT COALESCE(jsonb_agg(DISTINCT val), '[]'::jsonb)
               FROM (
                 SELECT jsonb_array_elements_text(COALESCE(shoes_user_style_preferences.brands, '[]'::jsonb)) AS val
                 UNION SELECT $2::text
               ) merged
             ),
             categories = (
               SELECT COALESCE(jsonb_agg(DISTINCT val), '[]'::jsonb)
               FROM (
                 SELECT jsonb_array_elements_text(COALESCE(shoes_user_style_preferences.categories, '[]'::jsonb)) AS val
                 UNION SELECT $3::text
               ) merged
             ),
             updated_at = NOW()`,
          [userId, p.brand, p.category]
        );
      }
    } catch {
      /* preference merge is best-effort */
    }
  }
  return { recorded: true };
}

async function gatherSignals(userId, deviceKey) {
  const favoriteIds = [];
  const viewIds = [];
  const purchaseBrands = new Map();
  const purchaseCategories = new Map();

  if (userId) {
    const [fav, views, orders, prefs] = await Promise.all([
      pool.query("SELECT product_id FROM shoes_favorites WHERE user_id = $1", [userId]),
      pool.query(
        `SELECT product_id FROM (
           SELECT product_id, MAX(viewed_at) AS last_at
           FROM shoes_product_views WHERE user_id = $1
           GROUP BY product_id
           ORDER BY last_at DESC LIMIT 24
         ) v`,
        [userId]
      ).catch(() => ({ rows: [] })),
      pool.query(
        `SELECT items FROM shoes_orders WHERE user_id = $1 AND status IN ('DEMO_CONFIRMED','PAID') ORDER BY created_at DESC LIMIT 20`,
        [userId]
      ),
      pool.query("SELECT brands, categories FROM shoes_user_style_preferences WHERE user_id = $1", [userId]),
    ]);
    favoriteIds.push(...fav.rows.map((r) => r.product_id));
    viewIds.push(...views.rows.map((r) => r.product_id));
    for (const row of orders.rows) {
      const items = Array.isArray(row.items) ? row.items : JSON.parse(row.items || "[]");
      for (const item of items) {
        if (item.brand) purchaseBrands.set(item.brand, (purchaseBrands.get(item.brand) || 0) + 1);
        if (item.category) purchaseCategories.set(item.category, (purchaseCategories.get(item.category) || 0) + 1);
      }
    }
    const pref = prefs.rows[0];
    if (pref) {
      for (const b of pref.brands || []) purchaseBrands.set(b, (purchaseBrands.get(b) || 0) + 2);
      for (const c of pref.categories || []) purchaseCategories.set(c, (purchaseCategories.get(c) || 0) + 2);
    }
  } else if (deviceKey) {
    const views = await pool.query(
      `SELECT product_id FROM (
         SELECT product_id, MAX(viewed_at) AS last_at
         FROM shoes_product_views WHERE device_key = $1
         GROUP BY product_id ORDER BY last_at DESC LIMIT 16
       ) v`,
      [deviceKey]
    );
    viewIds.push(...views.rows.map((r) => r.product_id));
  }

  return { favoriteIds, viewIds, purchaseBrands, purchaseCategories };
}

async function scoreProducts({ userId, deviceKey, limit = 12, excludeIds = [] }) {
  const cacheKey = `${userId || "anon"}:${deviceKey || "none"}:${excludeIds.join(",")}:${limit}`;
  return cache.cachedRecommendations(cacheKey, () => scoreProductsUncached({ userId, deviceKey, limit, excludeIds }));
}

async function scoreProductsUncached({ userId, deviceKey, limit = 12, excludeIds = [] }) {
  const { favoriteIds, viewIds, purchaseBrands, purchaseCategories } = await gatherSignals(userId, deviceKey);
  const exclude = new Set(excludeIds.map(Number));

  const { rows } = await pool.query(
    `SELECT p.*, COALESCE(s.units, 0)::int AS units_sold
     FROM shoes_products p
     LEFT JOIN (
       SELECT (i->>'id')::int AS id, SUM((i->>'quantity')::int) units
       FROM shoes_orders o, jsonb_array_elements(o.items) i
       WHERE o.status IN ('DEMO_CONFIRMED','PAID')
       GROUP BY 1
     ) s ON s.id = p.id
     WHERE p.stock > 0
     ORDER BY p.id
     LIMIT 500`
  );

  const seedIds = [...new Set([...favoriteIds, ...viewIds])].filter((id) => !exclude.has(id));
  const seedMeta = new Map();
  if (seedIds.length) {
    const metaRows = await pool.query("SELECT id, brand, category FROM shoes_products WHERE id = ANY($1::int[])", [
      seedIds,
    ]);
    for (const r of metaRows.rows) seedMeta.set(r.id, r);
  }

  const scored = rows
    .filter((p) => !exclude.has(p.id))
    .map((p) => {
      let score = Number(p.rating) || 0;
      score += Math.min(3, (Number(p.units_sold) || 0) / 20);
      if (favoriteIds.includes(p.id)) score += 5;
      if (viewIds.includes(p.id)) score += 3;
      score += (purchaseBrands.get(p.brand) || 0) * 1.5;
      score += (purchaseCategories.get(p.category) || 0) * 1.2;
      for (const id of seedIds) {
        const seed = seedMeta.get(id);
        if (!seed) continue;
        if (seed.brand === p.brand) score += 1.2;
        if (seed.category === p.category) score += 0.8;
      }
      return { p, score };
    })
    .sort((a, b) => b.score - a.score || a.p.id - b.p.id)
  ;

  const popular = await searchInsights.popularSearches({ limit: 3 });
  for (const pop of popular) {
    for (const entry of scored) {
      if (entry.p.name.toLowerCase().includes(pop.query) || entry.p.brand.toLowerCase().includes(pop.query)) {
        entry.score += 0.5;
      }
    }
  }

  scored.sort((a, b) => b.score - a.score || a.p.id - b.p.id);

  return scored.slice(0, limit).map((s) => productRow(s.p));
}

async function similarProducts(productId, limit = 8) {
  const id = Number(productId);
  const base = (await pool.query("SELECT * FROM shoes_products WHERE id = $1", [id])).rows[0];
  if (!base) return [];
  const { rows } = await pool.query(
    `SELECT p.* FROM shoes_products p
     WHERE p.id <> $1 AND p.stock > 0
     ORDER BY (p.category = $2)::int * 3 + (p.brand = $3)::int * 2 + ABS(p.price - $4) ASC, p.rating DESC, p.id
     LIMIT $5`,
    [id, base.category, base.brand, base.price, Math.min(limit, 20)]
  );
  return rows.map(productRow);
}

module.exports = { recordView, scoreProducts, similarProducts };