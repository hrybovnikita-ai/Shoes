"use strict";
const { Pool } = require("pg");
const { products } = require("./data");
const { enrichProductGallery } = require("./data/productGalleryManifest");
const { PRODUCT_COPY } = require("./data/productCopy");
const { DEMO_STORE_NOTE } = require("./data/catalogMeta");

// The pool is created lazily so a missing DATABASE_URL never crashes the API
// at import time (on Vercel that surfaced as FUNCTION_INVOCATION_FAILED with no
// CORS headers). Queries then fail with DB_NOT_CONFIGURED -> JSON 503.
class DbNotConfiguredError extends Error {
  constructor() {
    super("DATABASE_URL is not configured");
    this.code = "DB_NOT_CONFIGURED";
    this.status = 503;
  }
}

// Local databases (localhost / 127.0.0.1 / ?sslmode=disable) connect without
// TLS; every other host requires verified TLS (Neon).
function sslConfig(url) {
  try {
    const u = new URL(url);
    const local = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(u.hostname);
    if (local || u.searchParams.get("sslmode") === "disable") return false;
  } catch {
    // fall through to TLS
  }
  return { rejectUnauthorized: true };
}

function isNeonPooler(url) {
  try {
    return String(new URL(url).hostname).includes("-pooler.");
  } catch {
    return false;
  }
}

function sessionGuardOptions(url) {
  const app = String(process.env.PG_APP_NAME || "shoes-api").replace(/[^\w.-]+/g, "_").slice(0, 64);
  // Neon transaction poolers reject statement_timeout / lock_timeout as startup options.
  if (isNeonPooler(url)) return `-c application_name=${app}`;
  const statementMs = Number(process.env.PG_STATEMENT_TIMEOUT_MS);
  const lockMs = Number(process.env.PG_LOCK_TIMEOUT_MS);
  const statement = Number.isFinite(statementMs) && statementMs > 0 ? Math.floor(statementMs) : 15_000;
  const lock = Number.isFinite(lockMs) && lockMs > 0 ? Math.floor(lockMs) : 8_000;
  return `-c statement_timeout=${statement} -c lock_timeout=${lock} -c application_name=${app}`;
}

function connectionStringWithGuards(url) {
  const u = new URL(url);
  const guards = sessionGuardOptions(url);
  const existing = u.searchParams.get("options");
  u.searchParams.set("options", existing ? `${existing} ${guards}` : guards);
  return u.toString();
}

function poolOptions(url) {
  const max = Number(process.env.PG_POOL_MAX);
  const idle = Number(process.env.PG_IDLE_TIMEOUT_MS);
  const connectMs = Number(process.env.PG_CONNECT_TIMEOUT_MS);
  // Neon serverless + Vercel: keep pools small, recycle idle clients quickly.
  return {
    connectionString: connectionStringWithGuards(url),
    ssl: sslConfig(url),
    max: Number.isFinite(max) && max > 0 ? Math.min(max, 20) : 5,
    idleTimeoutMillis: Number.isFinite(idle) && idle >= 0 ? idle : 10_000,
    connectionTimeoutMillis: Number.isFinite(connectMs) && connectMs > 0 ? connectMs : 10_000,
    allowExitOnIdle: true,
  };
}

let realPool = null;
function getPool() {
  if (realPool) return realPool;
  const url = process.env.DATABASE_URL;
  if (!url) throw new DbNotConfiguredError();
  realPool = new Pool(poolOptions(url));
  realPool.on("error", (err) => console.error("SHOES db pool error:", err.message));
  return realPool;
}

const lazy = (fn) => (...args) => {
  try {
    return fn(...args);
  } catch (err) {
    return Promise.reject(err);
  }
};
const pool = {
  query: lazy((...args) => getPool().query(...args)),
  connect: lazy(() => getPool().connect()),
  end: () => (realPool ? realPool.end() : Promise.resolve()),
  totalCount: () => (realPool ? realPool.totalCount : 0),
  idleCount: () => (realPool ? realPool.idleCount : 0),
  waitingCount: () => (realPool ? realPool.waitingCount : 0),
};

/** Run work in a single transaction; always ROLLBACK on error and release the client. */
async function withTransaction(fn, { isolationLevel } = {}) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (isolationLevel) {
      const allowed = new Set([
        "READ COMMITTED",
        "REPEATABLE READ",
        "SERIALIZABLE",
      ]);
      const level = String(isolationLevel).toUpperCase();
      if (!allowed.has(level)) throw new Error(`Unsupported isolation level: ${isolationLevel}`);
      await client.query(`SET TRANSACTION ISOLATION LEVEL ${level}`);
    }
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* ignore rollback errors */
    }
    throw err;
  } finally {
    client.release();
  }
}

const VARIANT_EU_SIZES = [36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46];

// Seeds size-level stock rows for EU 36–46. Never overwrites existing variant stock.
async function seedVariants(client = pool) {
  const table = await client.query("SELECT to_regclass('shoes_variants') AS t");
  if (!table.rows[0].t) return;
  const { rows } = await client.query("SELECT id, stock, color FROM shoes_products ORDER BY id");
  for (const p of rows) {
    const existing = await client.query(
      "SELECT size FROM shoes_variants WHERE product_id = $1 AND lower(color) = lower($2)",
      [p.id, p.color]
    );
    const have = new Set(existing.rows.map((r) => Number(r.size)));
    if (have.size === 0) {
      let remaining = Number(p.stock) || 0;
      for (let i = 0; i < VARIANT_EU_SIZES.length; i++) {
        const qty =
          i === VARIANT_EU_SIZES.length - 1
            ? remaining
            : Math.min(remaining, Math.max(0, Math.floor((Number(p.stock) || 0) / VARIANT_EU_SIZES.length)));
        remaining -= qty;
        await client.query(
          `INSERT INTO shoes_variants(product_id, size, color, stock)
           VALUES ($1,$2,$3,$4)
           ON CONFLICT (product_id, size, color) DO NOTHING`,
          [p.id, VARIANT_EU_SIZES[i], p.color, Math.max(0, qty)]
        );
      }
      continue;
    }
    for (const size of VARIANT_EU_SIZES) {
      if (have.has(size)) continue;
      await client.query(
        `INSERT INTO shoes_variants(product_id, size, color, stock)
         VALUES ($1,$2,$3,0)
         ON CONFLICT (product_id, size, color) DO NOTHING`,
        [p.id, size, p.color]
      );
    }
  }
}

async function catalogColumnsReady(client) {
  const { rows } = await client.query(
    `SELECT 1 FROM information_schema.columns
     WHERE table_schema='public' AND table_name='shoes_products' AND column_name='slug' LIMIT 1`
  );
  return rows.length > 0;
}

async function skuColumnReady(client) {
  const { rows } = await client.query(
    `SELECT 1 FROM information_schema.columns
     WHERE table_schema='public' AND table_name='shoes_products' AND column_name='sku' LIMIT 1`
  );
  return rows.length > 0;
}

async function seedProducts(client = pool) {
  const expanded = await catalogColumnsReady(client);
  const hasSku = expanded && (await skuColumnReady(client));
  const customizable = products.filter((p) => p.customizable).map((p) => p.id);
  for (const p of products) {
    const sku = p.sku || `SHOES-${String(p.id).padStart(4, "0")}`;
    if (expanded) {
      if (hasSku) {
        await client.query(
          `INSERT INTO shoes_products
             (id, sku, slug, name, brand, category, gender, price, old_price, color, colors, materials, description,
              size_eu, size_us, size_uk, images, rating, stock, image, customizable)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14::jsonb,$15::jsonb,$16::jsonb,$17::jsonb,$18,$19,$20,$21)
           ON CONFLICT (id) DO NOTHING`,
          [
            p.id,
            sku,
            p.slug,
            p.name,
            p.brand,
            p.category,
            p.gender,
            p.price,
            p.oldPrice,
            p.color,
            JSON.stringify(p.colors || [p.color]),
            p.materials,
            p.description,
            JSON.stringify(p.sizeEu),
            JSON.stringify(p.sizeUs),
            JSON.stringify(p.sizeUk),
            JSON.stringify(p.images || [p.image]),
            p.rating,
            p.stock,
            p.image,
            Boolean(p.customizable),
          ]
        );
      } else {
        await client.query(
          `INSERT INTO shoes_products
             (id, slug, name, brand, category, gender, price, old_price, color, colors, materials, description,
              size_eu, size_us, size_uk, images, rating, stock, image, customizable)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13::jsonb,$14::jsonb,$15::jsonb,$16::jsonb,$17,$18,$19,$20)
           ON CONFLICT (id) DO NOTHING`,
          [
            p.id,
            p.slug,
            p.name,
            p.brand,
            p.category,
            p.gender,
            p.price,
            p.oldPrice,
            p.color,
            JSON.stringify(p.colors || [p.color]),
            p.materials,
            p.description,
            JSON.stringify(p.sizeEu),
            JSON.stringify(p.sizeUs),
            JSON.stringify(p.sizeUk),
            JSON.stringify(p.images || [p.image]),
            p.rating,
            p.stock,
            p.image,
            Boolean(p.customizable),
          ]
        );
      }
    } else {
      await client.query(
        `INSERT INTO shoes_products
           (id, name, brand, category, price, old_price, color, rating, stock, image)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (id) DO NOTHING`,
        [p.id, p.name, p.brand, p.category, p.price, p.oldPrice, p.color, p.rating, p.stock, p.image]
      );
    }
  }
  if (customizable.length) {
    try {
      await client.query("UPDATE shoes_products SET customizable = TRUE WHERE id = ANY($1::int[])", [customizable]);
    } catch (error) {
      if (error.code !== "42703") throw error;
    }
  }
  if (expanded) await seedVariants(client);
}

/** Updates only image + images JSON from the in-code catalog (does not change prices/stock). */
async function syncProductImages(client = pool) {
  const expanded = await catalogColumnsReady(client);
  let count = 0;
  for (const p of products) {
    const images = JSON.stringify(p.gallery || p.images || [p.image]);
    if (expanded) {
      const { rowCount } = await client.query(
        `UPDATE shoes_products SET image = $2, images = $3::jsonb WHERE id = $1`,
        [p.id, p.image, images]
      );
      if (rowCount) count += rowCount;
    } else {
      const { rowCount } = await client.query(`UPDATE shoes_products SET image = $2 WHERE id = $1`, [p.id, p.image]);
      if (rowCount) count += rowCount;
    }
  }
  return count;
}

/** Local dev: refresh catalog text/metadata from in-code catalog (does not change price/stock). */
async function syncCatalogMetadata(client = pool) {
  const expanded = await catalogColumnsReady(client);
  if (!expanded) return 0;
  const hasSku = await skuColumnReady(client);
  let count = 0;
  for (const p of products) {
    const images = JSON.stringify(p.gallery || p.images || [p.image]);
    const colors = JSON.stringify(p.colors || [p.color]);
    const sku = p.sku || `SHOES-${String(p.id).padStart(4, "0")}`;
    const { rowCount } = await client.query(
      hasSku
        ? `UPDATE shoes_products SET
             slug = $2, name = $3, brand = $4, category = $5, gender = $6,
             color = $7, colors = $8::jsonb, materials = $9, description = $10,
             image = $11, images = $12::jsonb,
             sku = COALESCE(shoes_products.sku, $13)
           WHERE id = $1`
        : `UPDATE shoes_products SET
             slug = $2, name = $3, brand = $4, category = $5, gender = $6,
             color = $7, colors = $8::jsonb, materials = $9, description = $10,
             image = $11, images = $12::jsonb
           WHERE id = $1`,
      hasSku
        ? [
            p.id,
            p.slug,
            p.name,
            p.brand,
            p.category,
            p.gender,
            p.color,
            colors,
            p.materials,
            p.description,
            p.image,
            images,
            sku,
          ]
        : [
            p.id,
            p.slug,
            p.name,
            p.brand,
            p.category,
            p.gender,
            p.color,
            colors,
            p.materials,
            p.description,
            p.image,
            images,
          ]
    );
    if (rowCount) count += rowCount;
  }
  return count;
}

function parseJsonArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function parseStoredGallery(images, fallbackImage) {
  const raw = parseJsonArray(images);
  const entries = raw
    .map((entry) => {
      if (typeof entry === "string") return { url: entry, angle: "primary", label: "Primary", verified: true };
      if (entry && typeof entry === "object" && entry.url) return entry;
      return null;
    })
    .filter(Boolean);
  if (entries.length) {
    return {
      images: [...new Set(entries.map((e) => e.url))],
      gallery: entries,
    };
  }
  const enriched = enrichProductGallery({ slug: null, image: fallbackImage });
  return { images: enriched.images, gallery: enriched.gallery };
}

const DEFAULT_CATALOG_SIZES = {
  eu: [36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46],
  us: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14],
  uk: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13],
};

function productRow(p) {
  const colors = parseJsonArray(p.colors);
  const sizeEu = parseJsonArray(p.size_eu);
  const sizeUs = parseJsonArray(p.size_us);
  const sizeUk = parseJsonArray(p.size_uk);
  const stored = parseStoredGallery(p.images, p.image);
  const manifest = enrichProductGallery({ slug: p.slug, image: p.image });
  const gallery = manifest.gallery?.length > 1 ? manifest.gallery : stored.gallery;
  const images = [...new Set(gallery.map((g) => g.url).filter(Boolean))];
  const copy = PRODUCT_COPY[p.id] || {};
  const sku = p.sku || `SHOES-${String(p.id).padStart(4, "0")}`;
  return {
    id: p.id,
    sku,
    slug: p.slug || null,
    name: p.name,
    brand: p.brand,
    category: p.category,
    gender: p.gender || null,
    description: copy.description || p.description || null,
    shortIntro: copy.shortIntro || null,
    featureHighlights: copy.featureHighlights || null,
    demoStoreNote: DEMO_STORE_NOTE,
    materials: p.materials || null,
    price: Number(p.price),
    oldPrice: p.old_price == null ? null : Number(p.old_price),
    color: p.color,
    colors: colors.length ? colors : p.color ? [p.color] : [],
    sizes: {
      eu: sizeEu.length ? sizeEu : DEFAULT_CATALOG_SIZES.eu,
      us: sizeUs.length ? sizeUs : DEFAULT_CATALOG_SIZES.us,
      uk: sizeUk.length ? sizeUk : DEFAULT_CATALOG_SIZES.uk,
    },
    rating: p.rating == null ? null : Number(p.rating),
    stock: p.stock,
    inventoryManaged: Boolean(p.inventory_managed),
    customizable: Boolean(p.customizable),
    image: p.image,
    images: images.length ? images : p.image ? [p.image] : [],
    gallery,
    galleryLimitation: manifest.galleryLimitation,
    ...(p.review_count != null ? { reviewCount: Number(p.review_count) } : {}),
    ...(p.review_avg != null ? { reviewAverage: Number(p.review_avg) } : {}),
    ...(p.units_sold != null ? { unitsSold: Number(p.units_sold) } : {}),
  };
}

function parseItems(items) {
  if (Array.isArray(items)) return items;
  if (typeof items === "string") {
    try {
      const parsed = JSON.parse(items);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

const CANCELLABLE_STATUSES = new Set(["DEMO_CONFIRMED", "PENDING_PAYMENT"]);

/** Customer-initiated cancel is blocked once fulfillment has left the warehouse. */
const NON_CANCELLABLE_FULFILLMENT = new Set([
  "shipped",
  "out_for_delivery",
  "delivered",
  "cancelled",
]);

function orderRow(o) {
  const paymentProvider = o.payment_provider || "demo";
  const paymentStatus = o.payment_status || "demo";
  return {
    id: o.id,
    orderNumber: o.id,
    date: new Date(o.created_at).toISOString(),
    customer: {
      name: o.customer_name,
      email: o.customer_email,
      ...(o.customer_phone ? { phone: o.customer_phone } : {}),
    },
    shippingAddress: o.shipping_address || null,
    deliveryMethod: o.delivery_method || "standard",
    items: parseItems(o.items),
    subtotal: Number(o.subtotal),
    discount: Number(o.discount || 0),
    promoCode: o.promo_code || null,
    shipping: Number(o.shipping),
    total: Number(o.total),
    currency: "USD",
    status: o.status,
    paymentProvider,
    paymentStatus,
    paymentProcessed: paymentStatus === "paid",
    paidAt: o.paid_at ? new Date(o.paid_at).toISOString() : null,
    cancelledAt: o.cancelled_at ? new Date(o.cancelled_at).toISOString() : null,
    canCancel:
      CANCELLABLE_STATUSES.has(o.status) &&
      paymentStatus !== "paid" &&
      !NON_CANCELLABLE_FULFILLMENT.has(o.fulfillment_status || "order_confirmed"),
    fulfillmentStatus: o.fulfillment_status || "order_confirmed",
    trackingNumber: o.tracking_number || null,
    carrier: o.carrier || null,
    estimatedDeliveryAt: o.estimated_delivery_at ? new Date(o.estimated_delivery_at).toISOString() : null,
    trackingSimulated: Boolean(o.tracking_simulated),
  };
}

module.exports = {
  getPool,
  DbNotConfiguredError,
  pool,
  poolOptions,
  withTransaction,
  seedProducts,
  seedVariants,
  syncProductImages,
  syncCatalogMetadata,
  productRow,
  orderRow,
  parseItems,
  sslConfig,
  isNeonPooler,
  VARIANT_EU_SIZES,
  CANCELLABLE_STATUSES,
  NON_CANCELLABLE_FULFILLMENT,
};
