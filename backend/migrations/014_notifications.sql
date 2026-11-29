-- In-app notification center + per-user channel preferences.

CREATE TABLE shoes_notifications (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES shoes_users(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN (
    'order', 'payment', 'price', 'arrival', 'promo', 'gift', 'security'
  )),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  idempotency_key TEXT NOT NULL UNIQUE
);

CREATE INDEX shoes_notifications_user_created
  ON shoes_notifications (user_id, created_at DESC);

CREATE INDEX shoes_notifications_user_unread
  ON shoes_notifications (user_id)
  WHERE read_at IS NULL;

CREATE TABLE shoes_notification_preferences (
  user_id BIGINT PRIMARY KEY REFERENCES shoes_users(id) ON DELETE CASCADE,
  prefs JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);