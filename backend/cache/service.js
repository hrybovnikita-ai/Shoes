"use strict";

const { cache, cacheMetrics, invalidatePrefix } = require("../commerce/redis");
const { pool } = require("../db");

const TTL = Object.freeze({
  products: 90,
  categories: 300,
  search: 60,
  recommendations: 45,
});

const KEYS = Object.freeze({
  productsAll: "shoes:cache:products:all:v2",
  categories: "shoes:cache:categories:v1",
  searchPrefix: "shoes:cache:search:",
  recoPrefix: "shoes:cache:reco:",
});

async function snapshotMetrics() {
  const m = cacheMetrics();
  try {
    if (await outboxReady()) {
      await pool.query(
        `INSERT INTO shoes_cache_metrics (namespace, hits, misses, redis_available)
         VALUES ('aggregate', $1, $2, $3)`,
        [m.hits, m.misses, m.redisConnected]
      );
    }
  } catch {
    /* metrics table optional */
  }
  return m;
}

async function outboxReady() {
  const { rows } = await pool.query("SELECT to_regclass('public.shoes_cache_metrics') AS t");
  return Boolean(rows[0]?.t);
}

function cachedProducts(load) {
  return cache(KEYS.productsAll, TTL.products, load, "products");
}

function cachedCategories(load) {
  return cache(KEYS.categories, TTL.categories, load, "categories");
}

function cachedSearch(key, load) {
  return cache(`${KEYS.searchPrefix}${key}`, TTL.search, load, "search");
}

function cachedRecommendations(key, load) {
  return cache(`${KEYS.recoPrefix}${key}`, TTL.recommendations, load, "recommendations");
}

async function invalidateProducts() {
  await invalidatePrefix("shoes:cache:products:");
  await invalidatePrefix(KEYS.categories);
}

async function invalidateSearch() {
  await invalidatePrefix(KEYS.searchPrefix);
}

async function invalidateRecommendations() {
  await invalidatePrefix(KEYS.recoPrefix);
}

async function invalidateAll() {
  await invalidatePrefix("shoes:cache:");
}

module.exports = {
  TTL,
  KEYS,
  cachedProducts,
  cachedCategories,
  cachedSearch,
  cachedRecommendations,
  invalidateProducts,
  invalidateSearch,
  invalidateRecommendations,
  invalidateAll,
  snapshotMetrics,
};