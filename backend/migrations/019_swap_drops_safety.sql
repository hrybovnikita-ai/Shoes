-- Peer swap marketplace, product drops + waitlist, trust & safety

CREATE TABLE IF NOT EXISTS shoes_swap_listings (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES shoes_users(id) ON DELETE CASCADE,
  product_id BIGINT NOT NULL REFERENCES shoes_products(id) ON DELETE CASCADE,
  size_eu INT NOT NULL CHECK (size_eu BETWEEN 35 AND 50),
  shoe_condition TEXT NOT NULL DEFAULT 'like_new' CHECK (shoe_condition IN ('new', 'like_new', 'worn')),
  notes TEXT CHECK (notes IS NULL OR char_length(notes) <= 500),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled', 'matched')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS shoes_swap_listings_browse ON shoes_swap_listings (status, created_at DESC) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS shoes_swap_listings_user ON shoes_swap_listings (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS shoes_swap_offers (
  id BIGSERIAL PRIMARY KEY,
  listing_id BIGINT NOT NULL REFERENCES shoes_swap_listings(id) ON DELETE CASCADE,
  offerer_id BIGINT NOT NULL REFERENCES shoes_users(id) ON DELETE CASCADE,
  product_id BIGINT NOT NULL REFERENCES shoes_products(id) ON DELETE CASCADE,
  size_eu INT NOT NULL CHECK (size_eu BETWEEN 35 AND 50),
  message TEXT CHECK (message IS NULL OR char_length(message) <= 500),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS shoes_swap_offers_listing ON shoes_swap_offers (listing_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS shoes_swap_offers_one_pending
  ON shoes_swap_offers (listing_id, offerer_id) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS shoes_product_drops (
  id BIGSERIAL PRIMARY KEY,
  product_id BIGINT NOT NULL REFERENCES shoes_products(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  slug TEXT NOT NULL UNIQUE,
  blurb TEXT CHECK (blurb IS NULL OR char_length(blurb) <= 600),
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'live', 'ended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (ends_at > starts_at)
);

CREATE INDEX IF NOT EXISTS shoes_product_drops_calendar ON shoes_product_drops (starts_at ASC, status);

CREATE TABLE IF NOT EXISTS shoes_drop_waitlist (
  drop_id BIGINT NOT NULL REFERENCES shoes_product_drops(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES shoes_users(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notified_at TIMESTAMPTZ,
  PRIMARY KEY (drop_id, user_id)
);

CREATE TABLE IF NOT EXISTS shoes_user_blocks (
  blocker_id BIGINT NOT NULL REFERENCES shoes_users(id) ON DELETE CASCADE,
  blocked_id BIGINT NOT NULL REFERENCES shoes_users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);

CREATE INDEX IF NOT EXISTS shoes_user_blocks_blocked ON shoes_user_blocks (blocked_id);

CREATE TABLE IF NOT EXISTS shoes_safety_reports (
  id BIGSERIAL PRIMARY KEY,
  reporter_id BIGINT NOT NULL REFERENCES shoes_users(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('user', 'community_post', 'swap_listing', 'other')),
  target_id TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 200),
  details TEXT CHECK (details IS NULL OR char_length(details) <= 1000),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewing', 'dismissed', 'action_taken')),
  appeal_status TEXT NOT NULL DEFAULT 'none' CHECK (appeal_status IN ('none', 'pending', 'approved', 'rejected')),
  appeal_body TEXT CHECK (appeal_body IS NULL OR char_length(appeal_body) <= 1000),
  appeal_at TIMESTAMPTZ,
  admin_note TEXT CHECK (admin_note IS NULL OR char_length(admin_note) <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS shoes_safety_reports_open ON shoes_safety_reports (status, created_at DESC);

INSERT INTO shoes_product_drops (product_id, title, slug, blurb, starts_at, ends_at, status)
SELECT p.id,
       'Early access · ' || p.name,
       'drop-' || p.id || '-demo',
       'Demo drop — join the waitlist for a heads-up when this release goes live. No real charges.',
       NOW() + INTERVAL '1 day',
       NOW() + INTERVAL '2 days',
       'scheduled'
FROM shoes_products p
WHERE p.id IN (SELECT id FROM shoes_products ORDER BY id LIMIT 3)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO shoes_product_drops (product_id, title, slug, blurb, starts_at, ends_at, status)
SELECT p.id,
       'Live now · ' || p.name,
       'drop-live-' || p.id,
       'This drop window is open in the demo — add to cart from the product page.',
       NOW() - INTERVAL '30 minutes',
       NOW() + INTERVAL '6 hours',
       'live'
FROM shoes_products p
WHERE p.id = (SELECT id FROM shoes_products ORDER BY id OFFSET 3 LIMIT 1)
ON CONFLICT (slug) DO NOTHING;