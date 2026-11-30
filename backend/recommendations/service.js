"use strict";

const { pool, productRow } = require("../db");

async function viewsReady() {
  const { rows } = await pool.query("SELECT to_regclass('public.shoes_product_views') AS t");
  return Boolean(rows[0]?.t);
}

async function recordView({ productId, userId, deviceKey }) {
  if (!(await viewsReady())) return { recorded: false };
  const pid = Number(productId);
  if (!Number.isInteger(pid) || pid < 1) return { recorded: false };
  await pool.query(
    `INSERT INTO shoes_product_views (user_id, device_key, product_id) SELECT $1,$2,id FROM shoes_products WHERE id=$3`,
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

// Local, deterministic content ranking. No external model or paid API.
const { number } = require('../commerce/common');
const boundedLimit = value => number(value, 1, 24, 'limit', true);
const trendCTE = `sales AS (
  SELECT (i->>'id')::int id, SUM((i->>'quantity')::numeric) units
  FROM shoes_orders o CROSS JOIN LATERAL jsonb_array_elements(o.items) i
  WHERE o.payment_status='paid' AND o.payment_provider <> 'demo'
    AND o.paid_at >= NOW()-INTERVAL '30 days' GROUP BY 1
), views AS (
  SELECT product_id id, COUNT(DISTINCT COALESCE(user_id::text,device_key)) viewers
  FROM shoes_product_views WHERE viewed_at >= NOW()-INTERVAL '7 days' GROUP BY 1
)`;

async function scoreProducts({ userId, deviceKey, limit = 12, excludeIds = [] }) {
  limit = boundedLimit(limit);
  const { rows } = await pool.query(`WITH ${trendCTE},
    signals AS (
      SELECT product_id id,6::numeric weight FROM shoes_favorites WHERE user_id=$1
      UNION ALL
      SELECT product_id, LEAST(COUNT(*),4)::numeric FROM shoes_product_views
        WHERE (($1::bigint IS NOT NULL AND user_id=$1) OR ($1::bigint IS NULL AND device_key=$2))
        AND viewed_at >= NOW()-INTERVAL '90 days' GROUP BY product_id
      UNION ALL
      SELECT (i->>'id')::int,10::numeric FROM shoes_orders o CROSS JOIN LATERAL jsonb_array_elements(o.items) i
        WHERE o.user_id=$1 AND o.payment_status='paid' AND o.payment_provider <> 'demo'
        AND o.paid_at >= NOW()-INTERVAL '365 days'
    ), seeds AS (
      SELECT p.*,LEAST(SUM(s.weight),20) weight FROM signals s JOIN shoes_products p ON p.id=s.id GROUP BY p.id
    ), profile AS (
      SELECT p.id, SUM(s.weight * (
        CASE WHEN p.brand=s.brand THEN 3 ELSE 0 END +
        CASE WHEN p.category=s.category THEN 3 ELSE 0 END +
        CASE WHEN p.style IS NOT NULL AND p.style=s.style THEN 2 ELSE 0 END +
        CASE WHEN p.color IS NOT NULL AND p.color=s.color THEN 1 ELSE 0 END +
        1/(1+ABS(p.price-s.price)/GREATEST(s.price,1))
      )) / GREATEST(SUM(s.weight),1) score
      FROM shoes_products p CROSS JOIN seeds s WHERE p.stock>0 GROUP BY p.id
    )
    SELECT p.* FROM shoes_products p LEFT JOIN profile r ON r.id=p.id
      LEFT JOIN sales s ON s.id=p.id LEFT JOIN views v ON v.id=p.id
    WHERE p.stock>0 AND NOT(p.id=ANY($3::int[]))
    ORDER BY COALESCE(r.score,0)*10 + LN(1+COALESCE(s.units,0))*2 + LN(1+COALESCE(v.viewers,0)) + COALESCE(p.rating,0)/5 DESC,p.id
    LIMIT $4`, [userId || null, deviceKey || null, excludeIds.slice(0,100), limit]);
  return rows.map(productRow);
}

async function similarProducts(productId, limit = 8) {
  const { rows } = await pool.query(`SELECT p.* FROM shoes_products p JOIN shoes_products b ON b.id=$1
    WHERE p.id<>b.id AND p.stock>0
    ORDER BY (
      CASE WHEN p.category=b.category THEN 3 ELSE 0 END +
      CASE WHEN p.brand=b.brand THEN 2 ELSE 0 END +
      CASE WHEN p.style IS NOT NULL AND p.style=b.style THEN 2 ELSE 0 END +
      CASE WHEN p.color IS NOT NULL AND p.color=b.color THEN 1 ELSE 0 END +
      1/(1+ABS(p.price-b.price)/GREATEST(b.price,1))
    ) DESC,p.rating DESC NULLS LAST,p.id LIMIT $2`, [productId,boundedLimit(limit)]);
  return rows.map(productRow);
}

async function trendingProducts(limit = 12) {
  const { rows } = await pool.query(`WITH ${trendCTE}
    SELECT p.* FROM shoes_products p LEFT JOIN sales s ON s.id=p.id LEFT JOIN views v ON v.id=p.id
    WHERE p.stock>0 ORDER BY LN(1+COALESCE(s.units,0))*2 + LN(1+COALESCE(v.viewers,0)) DESC,
    p.rating DESC NULLS LAST,p.id LIMIT $1`, [boundedLimit(limit)]);
  return rows.map(productRow);
}
module.exports = { recordView, scoreProducts, similarProducts, trendingProducts, boundedLimit };
