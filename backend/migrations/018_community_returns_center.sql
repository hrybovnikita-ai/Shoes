-- SHOES Community + Returns Center status workflow (additive)

ALTER TABLE shoes_return_requests DROP CONSTRAINT IF EXISTS shoes_return_requests_status_check;
ALTER TABLE shoes_return_requests
  ADD CONSTRAINT shoes_return_requests_status_check CHECK (status IN (
    'pending', 'under_review', 'approved', 'rejected', 'processing', 'completed', 'cancelled',
    'requested', 'received', 'refunded'
  ));

ALTER TABLE shoes_return_requests
  ADD COLUMN IF NOT EXISTS exchange_meta JSONB NOT NULL DEFAULT '{}'::jsonb;

UPDATE shoes_return_requests SET status = 'pending' WHERE status = 'requested';
UPDATE shoes_return_requests SET status = 'processing' WHERE status = 'received';
UPDATE shoes_return_requests SET status = 'completed' WHERE status = 'refunded';

CREATE TABLE IF NOT EXISTS shoes_community_profiles (
  user_id BIGINT PRIMARY KEY REFERENCES shoes_users(id) ON DELETE CASCADE,
  handle TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  bio TEXT CHECK (bio IS NULL OR char_length(bio) <= 500),
  avatar_url TEXT,
  follower_count INT NOT NULL DEFAULT 0,
  following_count INT NOT NULL DEFAULT 0,
  post_count INT NOT NULL DEFAULT 0,
  is_public BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS shoes_community_handle_lower ON shoes_community_profiles (lower(handle));

CREATE TABLE IF NOT EXISTS shoes_community_posts (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES shoes_users(id) ON DELETE CASCADE,
  product_id BIGINT REFERENCES shoes_products(id) ON DELETE SET NULL,
  caption TEXT NOT NULL CHECK (char_length(caption) BETWEEN 1 AND 2000),
  image_data TEXT,
  image_alt TEXT,
  like_count INT NOT NULL DEFAULT 0,
  comment_count INT NOT NULL DEFAULT 0,
  bookmark_count INT NOT NULL DEFAULT 0,
  moderation_status TEXT NOT NULL DEFAULT 'visible' CHECK (moderation_status IN ('visible', 'hidden', 'removed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS shoes_community_posts_feed ON shoes_community_posts (created_at DESC) WHERE moderation_status = 'visible';
CREATE INDEX IF NOT EXISTS shoes_community_posts_trending ON shoes_community_posts (like_count DESC, created_at DESC) WHERE moderation_status = 'visible';

CREATE TABLE IF NOT EXISTS shoes_community_likes (
  user_id BIGINT NOT NULL REFERENCES shoes_users(id) ON DELETE CASCADE,
  post_id BIGINT NOT NULL REFERENCES shoes_community_posts(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, post_id)
);

CREATE TABLE IF NOT EXISTS shoes_community_comments (
  id BIGSERIAL PRIMARY KEY,
  post_id BIGINT NOT NULL REFERENCES shoes_community_posts(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES shoes_users(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1200),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS shoes_community_comments_post ON shoes_community_comments (post_id, created_at ASC);

CREATE TABLE IF NOT EXISTS shoes_community_bookmarks (
  user_id BIGINT NOT NULL REFERENCES shoes_users(id) ON DELETE CASCADE,
  post_id BIGINT NOT NULL REFERENCES shoes_community_posts(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, post_id)
);

CREATE TABLE IF NOT EXISTS shoes_community_follows (
  follower_id BIGINT NOT NULL REFERENCES shoes_users(id) ON DELETE CASCADE,
  following_id BIGINT NOT NULL REFERENCES shoes_users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (follower_id, following_id),
  CHECK (follower_id <> following_id)
);

CREATE TABLE IF NOT EXISTS shoes_community_reports (
  id BIGSERIAL PRIMARY KEY,
  post_id BIGINT NOT NULL REFERENCES shoes_community_posts(id) ON DELETE CASCADE,
  reporter_id BIGINT NOT NULL REFERENCES shoes_users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 200),
  details TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS shoes_community_reports_open ON shoes_community_reports (status, created_at DESC);