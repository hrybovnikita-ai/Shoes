-- Daily sneaker rotation cache (PostgreSQL fallback when Redis is unavailable).

CREATE TABLE shoes_daily_rotation (
  date_key TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE shoes_daily_rotation_meta (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  last_date_key TEXT,
  last_hero_product_id BIGINT,
  last_signature TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO shoes_daily_rotation_meta (id) VALUES (1) ON CONFLICT DO NOTHING;