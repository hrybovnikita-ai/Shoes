"use strict";

const { productRow } = require("../db");

const PRODUCT_SELECT = `
  SELECT p.*,
         COALESCE(r.cnt, 0) AS review_count,
         r.avg AS review_avg,
         COALESCE(s.units, 0) AS units_sold
  FROM shoes_products p
  LEFT JOIN (SELECT product_id, COUNT(*) AS cnt, ROUND(AVG(rating)::numeric, 1) AS avg
             FROM shoes_reviews GROUP BY product_id) r ON r.product_id = p.id
  LEFT JOIN (SELECT (item->>'id')::int AS product_id, SUM((item->>'quantity')::int) AS units
             FROM shoes_orders o, jsonb_array_elements(o.items) item
             WHERE o.status IN ('DEMO_CONFIRMED', 'PAID')
             GROUP BY 1) s ON s.product_id = p.id`;

module.exports = { productRow, PRODUCT_SELECT };