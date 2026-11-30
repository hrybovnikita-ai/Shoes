-- Additive analytics: no historical events or conversions are fabricated.
CREATE TABLE shoes_analytics_sessions (
  id UUID PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE shoes_analytics_events (
  id UUID PRIMARY KEY,
  session_id UUID NOT NULL REFERENCES shoes_analytics_sessions(id),
  event_type TEXT NOT NULL CHECK (event_type IN ('page_view','checkout_start')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (session_id, event_type, id)
);
ALTER TABLE shoes_orders ADD COLUMN IF NOT EXISTS analytics_session_id UUID REFERENCES shoes_analytics_sessions(id);
ALTER TABLE shoes_products ADD COLUMN IF NOT EXISTS style TEXT;
CREATE INDEX shoes_analytics_sessions_date ON shoes_analytics_sessions(created_at);
CREATE INDEX shoes_analytics_events_session ON shoes_analytics_events(session_id, event_type);
CREATE INDEX shoes_orders_analytics_session ON shoes_orders(analytics_session_id) WHERE analytics_session_id IS NOT NULL;
CREATE INDEX shoes_orders_real_paid ON shoes_orders(paid_at) WHERE payment_status='paid' AND payment_provider <> 'demo';
CREATE INDEX shoes_orders_created ON shoes_orders(created_at);
CREATE INDEX shoes_views_device_recent ON shoes_product_views(device_key, viewed_at DESC);
CREATE INDEX shoes_views_trending ON shoes_product_views(viewed_at DESC, product_id);
CREATE INDEX shoes_products_recommendation ON shoes_products(brand, category, price) WHERE stock > 0;
