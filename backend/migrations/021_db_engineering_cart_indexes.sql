-- 021: Database engineering — cross-device cart persistence, hot-path indexes,
-- and additive integrity helpers. No drops, no data rewrites, no resets.

-- Signed-in cart (one row per user). Guest carts remain device-local.
CREATE TABLE IF NOT EXISTS shoes_carts (
  user_id BIGINT PRIMARY KEY REFERENCES shoes_users(id) ON DELETE CASCADE,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT shoes_carts_items_is_array CHECK (jsonb_typeof(items) = 'array'),
  CONSTRAINT shoes_carts_items_max CHECK (jsonb_array_length(items) <= 40)
);

CREATE INDEX IF NOT EXISTS shoes_carts_updated ON shoes_carts (updated_at DESC);

-- Hot-path / isolation indexes (IF NOT EXISTS — safe on already-optimized DBs)
CREATE INDEX IF NOT EXISTS shoes_favorites_product ON shoes_favorites (product_id);
CREATE INDEX IF NOT EXISTS shoes_orders_status_created ON shoes_orders (status, created_at DESC);
CREATE INDEX IF NOT EXISTS shoes_orders_payment_status ON shoes_orders (payment_status, created_at DESC);
CREATE INDEX IF NOT EXISTS shoes_order_claims_user ON shoes_order_claims (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS shoes_payment_events_order ON shoes_payment_events (order_id, received_at DESC);
CREATE INDEX IF NOT EXISTS shoes_reservations_user_status ON shoes_reservations (user_id, status);
CREATE INDEX IF NOT EXISTS shoes_commerce_outbox_product ON shoes_commerce_outbox (product_id);
CREATE INDEX IF NOT EXISTS shoes_commerce_outbox_created ON shoes_commerce_outbox (created_at DESC);
CREATE INDEX IF NOT EXISTS shoes_stock_movements_product ON shoes_stock_movements (product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS shoes_fraud_reviews_user ON shoes_fraud_reviews (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS shoes_gift_card_ledger_user ON shoes_gift_card_ledger (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS shoes_community_posts_user ON shoes_community_posts (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS shoes_backup_runs_status ON shoes_backup_runs (status, created_at DESC);

-- Integrity helper view (read-only diagnostics; no data mutation)
-- Note: payment_status='paid' without paid_at is surfaced via paid_missing_paid_at;
-- app writers set paid_at together with paid, and analytics require paid_at IS NOT NULL.
CREATE OR REPLACE VIEW shoes_db_integrity_snapshot AS
SELECT
  (SELECT COUNT(*)::int FROM shoes_users WHERE merged_into IS NULL) AS active_users,
  (SELECT COUNT(*)::int FROM shoes_orders) AS orders,
  (SELECT COUNT(*)::int FROM shoes_favorites) AS favorites,
  (SELECT COUNT(*)::int FROM shoes_carts) AS carts,
  (SELECT COUNT(*)::int FROM shoes_products WHERE stock < 0) AS negative_stock,
  (SELECT COUNT(*)::int FROM shoes_orders WHERE payment_status = 'paid' AND paid_at IS NULL) AS paid_missing_paid_at,
  (SELECT COUNT(*)::int FROM shoes_favorites f
     LEFT JOIN shoes_users u ON u.id = f.user_id
     LEFT JOIN shoes_products p ON p.id = f.product_id
     WHERE u.id IS NULL OR p.id IS NULL) AS orphan_favorites,
  (SELECT COUNT(*)::int FROM (
     SELECT lower(email) AS e FROM shoes_users
     WHERE email IS NOT NULL AND merged_into IS NULL
     GROUP BY 1 HAVING COUNT(*) > 1
   ) d) AS duplicate_active_emails;
