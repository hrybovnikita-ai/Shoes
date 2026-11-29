-- SHOES Live Support — threads, messages, admin presence

CREATE TABLE shoes_support_threads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id BIGINT REFERENCES shoes_users(id) ON DELETE SET NULL,
  guest_name TEXT,
  guest_email TEXT,
  guest_token TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT shoes_support_guest_or_user CHECK (
    user_id IS NOT NULL OR (guest_name IS NOT NULL AND guest_email IS NOT NULL)
  )
);

CREATE UNIQUE INDEX shoes_support_one_open_per_user
  ON shoes_support_threads(user_id)
  WHERE status = 'open' AND user_id IS NOT NULL;

CREATE UNIQUE INDEX shoes_support_guest_token
  ON shoes_support_threads(guest_token)
  WHERE guest_token IS NOT NULL;

CREATE INDEX shoes_support_threads_status ON shoes_support_threads(status, updated_at DESC);

CREATE TABLE shoes_support_messages (
  id BIGSERIAL PRIMARY KEY,
  thread_id UUID NOT NULL REFERENCES shoes_support_threads(id) ON DELETE CASCADE,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('customer', 'admin', 'system')),
  sender_user_id BIGINT REFERENCES shoes_users(id) ON DELETE SET NULL,
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  read_by_customer BOOLEAN NOT NULL DEFAULT FALSE,
  read_by_admin BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX shoes_support_messages_thread ON shoes_support_messages(thread_id, created_at ASC);
CREATE INDEX shoes_support_messages_unread_customer
  ON shoes_support_messages(thread_id)
  WHERE read_by_customer = FALSE AND sender_role = 'admin';
CREATE INDEX shoes_support_messages_unread_admin
  ON shoes_support_messages(thread_id)
  WHERE read_by_admin = FALSE AND sender_role = 'customer';

CREATE TABLE shoes_support_admin_presence (
  user_id BIGINT PRIMARY KEY REFERENCES shoes_users(id) ON DELETE CASCADE,
  online BOOLEAN NOT NULL DEFAULT FALSE,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);