"use strict";
const Redis = require("ioredis");

let client;
const metrics = { hits: 0, misses: 0, memoryHits: 0 };
const memory = new Map();
const MEMORY_MAX = 400;

function memoryGet(key) {
  const row = memory.get(key);
  if (!row) return null;
  if (row.exp <= Date.now()) {
    memory.delete(key);
    return null;
  }
  return row.value;
}

function memorySet(key, value, ttl) {
  if (memory.size >= MEMORY_MAX) {
    const oldest = memory.keys().next().value;
    if (oldest) memory.delete(oldest);
  }
  memory.set(key, { value, exp: Date.now() + ttl * 1000 });
}

function memoryInvalidate(prefix) {
  let n = 0;
  for (const key of memory.keys()) {
    if (key.startsWith(prefix)) {
      memory.delete(key);
      n += 1;
    }
  }
  return n;
}

function redis() {
  if (!process.env.REDIS_URL) return null;
  if (!client) {
    client = new Redis(process.env.REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      connectTimeout: 1500,
      commandTimeout: 2000,
      enableOfflineQueue: false,
      retryStrategy: (n) => Math.min(n * 500, 5000),
    });
    client.on("error", () => {});
    client.connect().catch(() => {});
  }
  return client;
}

function cacheMetrics() {
  const r = redis();
  return {
    hits: metrics.hits,
    misses: metrics.misses,
    redisConfigured: Boolean(process.env.REDIS_URL),
    redisConnected: r?.status === "ready",
    memoryEntries: memory.size,
    memoryHits: metrics.memoryHits,
  };
}

async function cache(key, ttl, load, namespace = "default") {
  const r = redis();
  if (r?.status === "ready") {
    try {
      const value = await r.get(key);
      if (value) {
        metrics.hits += 1;
        return JSON.parse(value);
      }
    } catch {
      /* PostgreSQL remains authoritative */
    }
  }
  const mem = memoryGet(key);
  if (mem) {
    metrics.hits += 1;
    metrics.memoryHits += 1;
    return mem;
  }
  metrics.misses += 1;
  const value = await load();
  memorySet(key, value, ttl);
  if (r?.status === "ready") {
    await r.set(key, JSON.stringify(value), "EX", ttl).catch(() => {});
  }
  return value;
}

async function invalidatePrefix(prefix) {
  const r = redis();
  const local = memoryInvalidate(prefix);
  if (!r || r.status !== "ready" || !prefix) return local;
  let cursor = "0";
  let removed = 0;
  do {
    // SCAN keeps invalidation safe on large key spaces.
    const [next, keys] = await r.scan(cursor, "MATCH", `${prefix}*`, "COUNT", 50).catch(() => ["0", []]);
    cursor = next;
    if (keys.length) {
      removed += await r.del(...keys).catch(() => 0);
    }
  } while (cursor !== "0");
  return removed;
}

async function close() {
  if (client) {
    client.disconnect();
    client = null;
  }
}

module.exports = { redis, cache, close, cacheMetrics, invalidatePrefix, metrics };
