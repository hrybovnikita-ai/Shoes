-- Warehouse, recommendations, security audit, gift cards (additive)

CREATE TABLE IF NOT EXISTS shoes_warehouses (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE CHECK (char_length(code) BETWEEN 2 AND 12),
  name TEXT NOT NULL,
  region TEXT NOT NULL DEFAULT 'main',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO shoes_warehouses (code, name, region)
VALUES ('MAIN', 'SHOES Main DC', 'EU'), ('WEST', 'SHOES West Hub', 'US')
ON CONFLICT (code) DO NOTHING;

ALTER TABLE shoes_variants
  ADD COLUMN IF NOT EXISTS warehouse_id INTEGER REFERENCES shoes_warehouses(id);

UPDATE shoes_variants v
SET warehouse_id = (SELECT id FROM shoes_warehouses WHERE code = 'MAIN' LIMIT 1)
WHERE v.warehouse_id IS NULL;

CREATE TABLE IF NOT EXISTS shoes_stock_movements (
  id BIGSERIAL PRIMARY KEY,
  warehouse_id INTEGER REFERENCES shoes_warehouses(id),
  product_id INTEGER REFERENCES shoes_products(id),
  variant_id BIGINT REFERENCES shoes_variants(id),
  movement_type TEXT NOT NULL CHECK (movement_type IN ('inbound', 'outbound', 'adjustment', 'sale', 'return', 'transfer')),
  quantity INTEGER NOT NULL,
  balance_after INTEGER,
  note TEXT,
  actor_user_id BIGINT REFERENCES shoes_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS shoes_stock_movements_recent
  ON shoes_stock_movements (created_at DESC);

CREATE TABLE IF NOT EXISTS shoes_stock_alerts (
  id BIGSERIAL PRIMARY KEY,
  variant_id BIGINT NOT NULL REFERENCES shoes_variants(id),
  threshold INTEGER NOT NULL DEFAULT 3 CHECK (threshold >= 0),
  notified_at TIMESTAMPTZ,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS shoes_stock_alerts_open
  ON shoes_stock_alerts (variant_id)
  WHERE resolved_at IS NULL;

CREATE TABLE IF NOT EXISTS shoes_product_views (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES shoes_users(id) ON DELETE SET NULL,
  device_key TEXT,
  product_id INTEGER NOT NULL REFERENCES shoes_products(id) ON DELETE CASCADE,
  viewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS shoes_product_views_user_recent
  ON shoes_product_views (user_id, viewed_at DESC)
  WHERE user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS shoes_user_style_preferences (
  user_id BIGINT PRIMARY KEY REFERENCES shoes_users(id) ON DELETE CASCADE,
  brands JSONB NOT NULL DEFAULT '[]'::jsonb,
  categories JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS shoes_security_audit (
  id BIGSERIAL PRIMARY KEY,
  event_type TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warn', 'high')),
  user_id BIGINT REFERENCES shoes_users(id) ON DELETE SET NULL,
  ip TEXT,
  user_agent TEXT,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS shoes_security_audit_recent
  ON shoes_security_audit (created_at DESC);

CREATE TABLE IF NOT EXISTS shoes_user_devices (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES shoes_users(id) ON DELETE CASCADE,
  device_label TEXT NOT NULL,
  clerk_session_hint TEXT,
  ip TEXT,
  user_agent TEXT,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS shoes_user_devices_user
  ON shoes_user_devices (user_id, last_seen_at DESC);

CREATE TABLE IF NOT EXISTS shoes_gift_cards (
  id TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL UNIQUE,
  code_last4 TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents IN (2500, 5000, 10000, 20000)),
  balance_cents INTEGER NOT NULL CHECK (balance_cents >= 0),
  currency TEXT NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'depleted', 'cancelled')),
  purchaser_user_id BIGINT REFERENCES shoes_users(id),
  recipient_email TEXT,
  plain_code_sent BOOLEAN NOT NULL DEFAULT FALSE,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS shoes_gift_card_ledger (
  id BIGSERIAL PRIMARY KEY,
  gift_card_id TEXT NOT NULL REFERENCES shoes_gift_cards(id) ON DELETE CASCADE,
  delta_cents INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('issue', 'redeem', 'purchase', 'refund')),
  order_id TEXT REFERENCES shoes_orders(id),
  user_id BIGINT REFERENCES shoes_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS shoes_gift_card_ledger_card
  ON shoes_gift_card_ledger (gift_card_id, created_at DESC);

ALTER TABLE shoes_orders ADD COLUMN IF NOT EXISTS gift_card_id TEXT REFERENCES shoes_gift_cards(id);
ALTER TABLE shoes_orders ADD COLUMN IF NOT EXISTS gift_card_applied_cents INTEGER NOT NULL DEFAULT 0;