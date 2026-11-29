-- Advanced Search 2.0 + Smart Returns & Refunds (additive)

CREATE TABLE IF NOT EXISTS shoes_search_log (
  id BIGSERIAL PRIMARY KEY,
  normalized_query TEXT NOT NULL CHECK (char_length(normalized_query) BETWEEN 1 AND 100),
  user_id BIGINT REFERENCES shoes_users(id) ON DELETE SET NULL,
  device_key TEXT CHECK (device_key IS NULL OR char_length(device_key) BETWEEN 8 AND 80),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS shoes_search_log_popular
  ON shoes_search_log (normalized_query, created_at DESC);

CREATE INDEX IF NOT EXISTS shoes_search_log_user_recent
  ON shoes_search_log (user_id, created_at DESC)
  WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS shoes_search_log_device_recent
  ON shoes_search_log (device_key, created_at DESC)
  WHERE device_key IS NOT NULL;

-- Weighted search document for PostgreSQL FTS (typo tolerance still via pg_trgm in app code)
ALTER TABLE shoes_products
  ADD COLUMN IF NOT EXISTS search_document tsvector
  GENERATED ALWAYS AS (
    to_tsvector(
      'simple',
      lower(
        coalesce(name, '') || ' ' ||
        coalesce(brand, '') || ' ' ||
        coalesce(category, '') || ' ' ||
        coalesce(color, '') || ' ' ||
        coalesce(description, '')
      )
    )
  ) STORED;

CREATE INDEX IF NOT EXISTS shoes_products_search_document
  ON shoes_products USING gin (search_document);

CREATE TABLE IF NOT EXISTS shoes_return_requests (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES shoes_orders(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES shoes_users(id) ON DELETE CASCADE,
  request_type TEXT NOT NULL CHECK (request_type IN ('return', 'exchange')),
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN (
    'requested', 'approved', 'rejected', 'received', 'refunded', 'cancelled'
  )),
  reason TEXT NOT NULL CHECK (char_length(reason) BETWEEN 2 AND 80),
  description TEXT CHECK (description IS NULL OR char_length(description) <= 2000),
  photos JSONB NOT NULL DEFAULT '[]'::jsonb,
  items JSONB NOT NULL,
  refund_amount NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (refund_amount >= 0),
  refund_status TEXT NOT NULL DEFAULT 'pending' CHECK (refund_status IN ('pending', 'simulated', 'none')),
  admin_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS shoes_return_one_active_per_order
  ON shoes_return_requests (order_id)
  WHERE status NOT IN ('rejected', 'cancelled', 'refunded');

CREATE INDEX IF NOT EXISTS shoes_return_user
  ON shoes_return_requests (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS shoes_return_status
  ON shoes_return_requests (status, created_at DESC);

CREATE TABLE IF NOT EXISTS shoes_return_events (
  id BIGSERIAL PRIMARY KEY,
  return_id TEXT NOT NULL REFERENCES shoes_return_requests(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  message TEXT,
  actor_user_id BIGINT REFERENCES shoes_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS shoes_return_events_timeline
  ON shoes_return_events (return_id, created_at ASC);