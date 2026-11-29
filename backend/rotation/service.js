"use strict";

const { pool } = require("../db");
const { productRow, PRODUCT_SELECT } = require("./productQuery");
const { cache, invalidatePrefix } = require("../commerce/redis");
const { kyivDateKey, previousKyivDateKey, secondsUntilKyivMidnight, TZ } = require("./kyiv");

const PROMO_HEADLINES = [
  "Step into the future.",
  "Beyond comfort.",
  "Built for speed.",
  "Race-day energy.",
  "Icons never fade.",
  "Elevated cushion.",
];

const PROMO_DESCRIPTIONS = [
  "Next-level comfort. Unmatched style.",
  "Made for every movement.",
  "Run faster. Go further.",
  "Engineered for the final push.",
  "Max Air attitude for every day.",
  "Soft landings. Strong finishes.",
];

const GRADIENTS = [
  "linear-gradient(165deg, rgba(20, 28, 12, 0.92) 0%, rgba(8, 8, 8, 0.55) 55%, rgba(0, 0, 0, 0.25) 100%)",
  "linear-gradient(165deg, rgba(48, 20, 52, 0.88) 0%, rgba(12, 8, 16, 0.6) 50%, rgba(0, 0, 0, 0.2) 100%)",
  "linear-gradient(165deg, rgba(24, 40, 8, 0.9) 0%, rgba(6, 12, 4, 0.55) 48%, rgba(0, 0, 0, 0.22) 100%)",
  "linear-gradient(165deg, rgba(12, 18, 32, 0.92) 0%, rgba(8, 8, 12, 0.58) 52%, rgba(0, 0, 0, 0.24) 100%)",
  "linear-gradient(165deg, rgba(32, 8, 8, 0.9) 0%, rgba(14, 6, 6, 0.55) 50%, rgba(0, 0, 0, 0.22) 100%)",
  "linear-gradient(165deg, rgba(18, 22, 28, 0.9) 0%, rgba(8, 10, 14, 0.58) 52%, rgba(0, 0, 0, 0.24) 100%)",
];

let schemaReady = null;

async function isReady() {
  if (schemaReady !== null) return schemaReady;
  try {
    const { rows } = await pool.query("SELECT to_regclass('public.shoes_daily_rotation') AS t");
    schemaReady = Boolean(rows[0]?.t);
  } catch {
    schemaReady = false;
  }
  return schemaReady;
}

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(a) {
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffledIds(ids, seedLabel) {
  const rng = mulberry32(hashSeed(seedLabel));
  const arr = [...ids];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function heroImageUrl(product) {
  const img = product?.image || product?.images?.[0];
  if (!img || typeof img !== "string") return null;
  if (img.includes("/images/products/") && img.endsWith(".webp") && !img.includes("-800")) {
    return img.replace(/\.webp$/, "-800.webp");
  }
  return img;
}

function promoEyebrow(product) {
  const brand = String(product.brand || "SHOES").toUpperCase();
  const name = String(product.name || "").replace(new RegExp(`^${product.brand}\\s*`, "i"), "").trim();
  const model = name.split(/\s+/).slice(0, 3).join(" ");
  return [brand, model].filter(Boolean).join(" ").slice(0, 42).toUpperCase();
}

function teaserFromProduct(product) {
  const raw = product.shortIntro || product.description || "";
  const sentence = String(raw).split(/(?<=[.!?])\s+/)[0] || raw;
  return sentence.slice(0, 120);
}

function buildPromoSlides(products) {
  return products.map((p, i) => ({
    id: `daily-${p.id}`,
    productId: p.id,
    eyebrow: promoEyebrow(p),
    headline: PROMO_HEADLINES[i % PROMO_HEADLINES.length],
    description: PROMO_DESCRIPTIONS[i % PROMO_DESCRIPTIONS.length],
    teaser: teaserFromProduct(p),
    cta: i % 2 === 0 ? "Explore collection" : "Discover more",
    image: heroImageUrl(p) || p.image,
    imageAlt: p.name,
    gradient: GRADIENTS[i % GRADIENTS.length],
  }));
}

function selectionSignature(ids) {
  return ids.slice().sort((a, b) => a - b).join(",");
}

async function loadPreviousMeta() {
  if (!(await isReady())) return null;
  const { rows } = await pool.query(`SELECT last_date_key, last_hero_product_id, last_signature FROM shoes_daily_rotation_meta WHERE id = 1`);
  return rows[0] || null;
}

async function savePreviousMeta(dateKey, heroId, signature) {
  if (!(await isReady())) return;
  await pool.query(
    `UPDATE shoes_daily_rotation_meta
       SET last_date_key = $1, last_hero_product_id = $2, last_signature = $3, updated_at = NOW()
     WHERE id = 1`,
    [dateKey, heroId, signature]
  );
}

async function loadPgRotation(dateKey) {
  if (!(await isReady())) return null;
  const { rows } = await pool.query(`SELECT payload FROM shoes_daily_rotation WHERE date_key = $1`, [dateKey]);
  return rows[0]?.payload || null;
}

async function savePgRotation(dateKey, payload) {
  if (!(await isReady())) return;
  await pool.query(
    `INSERT INTO shoes_daily_rotation (date_key, payload) VALUES ($1, $2::jsonb)
     ON CONFLICT (date_key) DO UPDATE SET payload = EXCLUDED.payload, created_at = NOW()`,
    [dateKey, JSON.stringify(payload)]
  );
}

async function loadAllProducts() {
  const { rows } = await pool.query(`${PRODUCT_SELECT} ORDER BY p.id ASC`);
  return rows.map(productRow);
}

function pickDailyBundles(products, dateKey, previousMeta) {
  const ids = products.map((p) => p.id);
  const need = 1 + 4 + 4 + 6;
  let salt = 0;
  let heroId;
  let featuredIds;
  let trendingIds;
  let promoIds;
  let signature;

  const prevHero = previousMeta?.last_hero_product_id ? Number(previousMeta.last_hero_product_id) : null;
  const prevSig = previousMeta?.last_signature || null;

  do {
    const poolIds = shuffledIds(ids, `${dateKey}:pool:${salt}`);
    heroId = poolIds[0];
    const rest = poolIds.filter((id) => id !== heroId);
    featuredIds = rest.slice(0, 4);
    trendingIds = rest.slice(4, 8);
    promoIds = rest.slice(8, 14);
    while (promoIds.length < 6 && rest.length > promoIds.length) {
      promoIds.push(rest[(8 + promoIds.length) % rest.length]);
    }
    signature = selectionSignature([heroId, ...featuredIds, ...trendingIds, ...promoIds]);
    const heroRepeat = prevHero != null && heroId === prevHero && ids.length > 4;
    const sigRepeat = prevSig && signature === prevSig && ids.length > need + 2;
    if (!heroRepeat && !sigRepeat) break;
    salt += 1;
  } while (salt < 24);

  const byId = new Map(products.map((p) => [p.id, p]));
  const hero = byId.get(heroId);
  const featured = featuredIds.map((id) => byId.get(id)).filter(Boolean);
  const trending = trendingIds.map((id) => byId.get(id)).filter(Boolean);
  const promoProducts = promoIds.map((id) => byId.get(id)).filter(Boolean);

  return {
    dateKey,
    timezone: TZ,
    heroProductId: heroId,
    featuredProductIds: featuredIds,
    trendingProductIds: trendingIds,
    promoProductIds: promoIds,
    hero: hero
      ? {
          id: hero.id,
          name: hero.name,
          brand: hero.brand,
          description: hero.description,
          shortIntro: hero.shortIntro,
          image: heroImageUrl(hero) || hero.image,
          imageAlt: hero.name,
          path: `/product/${hero.id}`,
        }
      : null,
    promoSlides: buildPromoSlides(promoProducts),
    productsById: Object.fromEntries(
      [hero, ...featured, ...trending, ...promoProducts].filter(Boolean).map((p) => [String(p.id), p])
    ),
    generatedAt: new Date().toISOString(),
  };
}

async function computeRotation(dateKey) {
  const products = await loadAllProducts();
  if (!products.length) {
    return { dateKey, timezone: TZ, hero: null, featuredProductIds: [], trendingProductIds: [], promoSlides: [], productsById: {} };
  }
  const prev = await loadPreviousMeta();
  const onlyPrev = prev?.last_date_key === previousKyivDateKey() ? prev : null;
  const payload = pickDailyBundles(products, dateKey, onlyPrev);
  await savePgRotation(dateKey, payload);
  await savePreviousMeta(dateKey, payload.heroProductId, selectionSignature([
    payload.heroProductId,
    ...payload.featuredProductIds,
    ...payload.trendingProductIds,
    ...payload.promoProductIds,
  ]));
  return payload;
}

async function getDailyRotation() {
  const dateKey = kyivDateKey();
  const cacheKey = `shoes:rotation:${dateKey}`;
  const ttl = secondsUntilKyivMidnight();

  const cached = await cache(cacheKey, ttl, async () => {
    const fromPg = await loadPgRotation(dateKey);
    if (fromPg) return fromPg;
    return computeRotation(dateKey);
  });

  return { dateKey, timezone: TZ, ttlSeconds: ttl, rotation: cached };
}

async function invalidateDailyRotation() {
  await invalidatePrefix("shoes:rotation:");
}

module.exports = { getDailyRotation, computeRotation, invalidateDailyRotation, kyivDateKey, isReady };