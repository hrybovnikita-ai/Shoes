"use strict";

const { pool } = require("../db");

function normalizeQuery(raw) {
  const q = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  if (!q || q.length > 100) return "";
  return q;
}

async function tableReady() {
  try {
    const { rows } = await pool.query("SELECT to_regclass('public.shoes_search_log') AS t");
    return Boolean(rows[0]?.t);
  } catch {
    return false;
  }
}

async function recordSearch({ query, userId, deviceKey }) {
  const normalized = normalizeQuery(query);
  if (!normalized || !(await tableReady())) return { recorded: false };
  await pool.query(
    `INSERT INTO shoes_search_log (normalized_query, user_id, device_key)
     VALUES ($1, $2, $3)`,
    [normalized, userId || null, deviceKey || null]
  );
  return { recorded: true, query: normalized };
}

async function recentSearches({ userId, deviceKey, limit = 8 }) {
  if (!(await tableReady())) return [];
  const values = [Math.min(limit, 20)];
  let scope = "";
  if (userId) {
    values.push(userId);
    scope = "user_id = $2";
  } else if (deviceKey) {
    values.push(deviceKey);
    scope = "device_key = $2";
  } else {
    return [];
  }
  values[0] = Math.min(limit, 20);
  const { rows } = await pool.query(
    `SELECT normalized_query AS query, MAX(created_at) AS last_at
     FROM shoes_search_log
     WHERE ${scope}
     GROUP BY normalized_query
     ORDER BY last_at DESC
     LIMIT $1`,
    values
  );
  return rows.map((r) => r.query);
}

async function popularSearches({ limit = 8, days = 30 } = {}) {
  if (!(await tableReady())) return defaultPopular();
  const { rows } = await pool.query(
    `SELECT normalized_query AS query, COUNT(*)::int AS hits
     FROM shoes_search_log
     WHERE created_at > NOW() - ($2::int || ' days')::interval
     GROUP BY normalized_query
     ORDER BY hits DESC, query ASC
     LIMIT $1`,
    [Math.min(limit, 20), Math.min(Math.max(days, 1), 90)]
  );
  if (!rows.length) return defaultPopular();
  return rows.map((r) => ({ query: r.query, hits: r.hits }));
}

async function defaultPopular() {
  const { rows } = await pool.query(
    `SELECT brand AS query, COUNT(*)::int AS hits
     FROM shoes_products
     GROUP BY brand
     ORDER BY hits DESC, brand ASC
     LIMIT 8`
  );
  return rows.map((r) => ({ query: String(r.query).toLowerCase(), hits: r.hits }));
}

async function querySuggestions(prefix, limit = 6) {
  const q = normalizeQuery(prefix);
  if (!q) return [];
  const { rows } = await pool.query(
    `(
      SELECT DISTINCT lower(brand) AS label, 'brand' AS kind
      FROM shoes_products
      WHERE lower(brand) LIKE $1
      LIMIT $2
    )
    UNION ALL
    (
      SELECT DISTINCT lower(category) AS label, 'category' AS kind
      FROM shoes_products
      WHERE lower(category) LIKE $1
      LIMIT $2
    )
    UNION ALL
    (
      SELECT DISTINCT lower(normalized_query) AS label, 'query' AS kind
      FROM shoes_search_log
      WHERE normalized_query LIKE $1 || '%'
      LIMIT $2
    )`,
    [`${q}%`, Math.min(limit, 8)]
  );
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    const label = String(row.label || "").trim();
    if (!label || seen.has(label)) continue;
    seen.add(label);
    out.push({ query: label, kind: row.kind });
    if (out.length >= limit) break;
  }
  return out;
}

function deviceKeyFromHeader(value) {
  const v = String(value || "").trim();
  if (!v || v.length > 80) return "";
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(v)) return "";
  return v;
}

module.exports = {
  normalizeQuery,
  recordSearch,
  recentSearches,
  popularSearches,
  querySuggestions,
  deviceKeyFromHeader,
};