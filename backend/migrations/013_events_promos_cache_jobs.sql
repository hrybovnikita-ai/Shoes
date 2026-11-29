-- Event outbox, promotion engine, cache metrics snapshot, background job ledger.

CREATE TABLE shoes_event_outbox (
  id BIGSERIAL PRIMARY KEY,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'order.created','order.shipped','payment.completed','inventory.low_stock',
    'customer.registered','refund.completed','product.changed'
  )),
  aggregate_type TEXT NOT NULL,
  aggregate_id TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  idempotency_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','completed','failed','dead')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ,
  UNIQUE (idempotency_key)
);

CREATE INDEX shoes_event_outbox_poll ON shoes_event_outbox (status, next_attempt_at, id)
  WHERE status IN ('pending','failed');

CREATE TABLE shoes_event_history (
  id BIGSERIAL PRIMARY KEY,
  outbox_id BIGINT,
  event_type TEXT NOT NULL,
  aggregate_type TEXT NOT NULL,
  aggregate_id TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  idempotency_key TEXT NOT NULL,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX shoes_event_history_type ON shoes_event_history (event_type, processed_at DESC);

CREATE TABLE shoes_promotions (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('percent','brand','category','personal','birthday','bogo','code')),
  code TEXT UNIQUE,
  brand TEXT,
  category TEXT,
  user_id BIGINT REFERENCES shoes_users(id),
  percent_off INTEGER CHECK (percent_off >= 0 AND percent_off <= 100),
  buy_qty INTEGER CHECK (buy_qty IS NULL OR buy_qty >= 1),
  get_qty INTEGER CHECK (get_qty IS NULL OR get_qty >= 1),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  usage_limit INTEGER CHECK (usage_limit IS NULL OR usage_limit >= 1),
  usage_count INTEGER NOT NULL DEFAULT 0,
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (kind = 'brand' AND brand IS NOT NULL) OR
    (kind = 'category' AND category IS NOT NULL) OR
    (kind IN ('percent','code','personal','birthday','bogo'))
  )
);

CREATE TABLE shoes_promotion_redemptions (
  id BIGSERIAL PRIMARY KEY,
  promotion_id BIGINT NOT NULL REFERENCES shoes_promotions(id),
  user_id BIGINT REFERENCES shoes_users(id),
  order_id TEXT REFERENCES shoes_orders(id),
  redeemed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (promotion_id, order_id)
);

ALTER TABLE shoes_users ADD COLUMN IF NOT EXISTS birthday_month SMALLINT CHECK (birthday_month BETWEEN 1 AND 12);
ALTER TABLE shoes_users ADD COLUMN IF NOT EXISTS birthday_day SMALLINT CHECK (birthday_day BETWEEN 1 AND 31);

INSERT INTO shoes_promotions (name, kind, code, percent_off, active, starts_at, ends_at)
SELECT 'Welcome stackable 15%', 'percent', 'WELCOME15', 15, TRUE, NOW() - INTERVAL '1 day', NOW() + INTERVAL '10 years'
WHERE NOT EXISTS (SELECT 1 FROM shoes_promotions WHERE code = 'WELCOME15');

INSERT INTO shoes_promotions (name, kind, brand, percent_off, active, starts_at, ends_at)
SELECT 'Extra 10% off Nike', 'brand', 'Nike', 10, TRUE, NOW() - INTERVAL '1 day', NOW() + INTERVAL '1 year'
WHERE NOT EXISTS (SELECT 1 FROM shoes_promotions WHERE name = 'Extra 10% off Nike');

INSERT INTO shoes_promotions (name, kind, category, percent_off, active, starts_at, ends_at)
SELECT 'Running category 5%', 'category', 'Running', 5, TRUE, NOW() - INTERVAL '1 day', NOW() + INTERVAL '1 year'
WHERE NOT EXISTS (SELECT 1 FROM shoes_promotions WHERE name = 'Running category 5%');

INSERT INTO shoes_promotions (name, kind, code, buy_qty, get_qty, active, starts_at, ends_at)
SELECT 'Buy 2 Get 1', 'bogo', 'B2G1', 2, 1, TRUE, NOW() - INTERVAL '1 day', NOW() + INTERVAL '1 year'
WHERE NOT EXISTS (SELECT 1 FROM shoes_promotions WHERE code = 'B2G1');

INSERT INTO shoes_promotions (name, kind, code, percent_off, active, starts_at, ends_at)
SELECT 'Birthday 15%', 'birthday', 'BDAY15', 15, TRUE, NOW() - INTERVAL '1 day', NOW() + INTERVAL '10 years'
WHERE NOT EXISTS (SELECT 1 FROM shoes_promotions WHERE code = 'BDAY15');

CREATE TABLE shoes_cache_metrics (
  id BIGSERIAL PRIMARY KEY,
  namespace TEXT NOT NULL,
  hits INTEGER NOT NULL DEFAULT 0,
  misses INTEGER NOT NULL DEFAULT 0,
  redis_available BOOLEAN NOT NULL DEFAULT FALSE,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE shoes_background_jobs (
  id BIGSERIAL PRIMARY KEY,
  queue TEXT NOT NULL,
  name TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  idempotency_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','completed','failed','dead')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 8,
  scheduled_for TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  UNIQUE (queue, idempotency_key)
);

CREATE INDEX shoes_background_jobs_poll ON shoes_background_jobs (status, scheduled_for, id)
  WHERE status IN ('pending','failed');