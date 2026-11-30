-- Advanced platform: loyalty, fraud reviews, audit log, auth attempts, health snapshots, backups

CREATE TABLE IF NOT EXISTS shoes_loyalty_accounts (
  user_id BIGINT PRIMARY KEY REFERENCES shoes_users(id) ON DELETE CASCADE,
  points INT NOT NULL DEFAULT 0 CHECK (points >= 0),
  lifetime_points INT NOT NULL DEFAULT 0 CHECK (lifetime_points >= 0),
  tier TEXT NOT NULL DEFAULT 'bronze' CHECK (tier IN ('bronze', 'silver', 'gold', 'diamond')),
  discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (discount_percent >= 0 AND discount_percent <= 25),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS shoes_loyalty_ledger (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES shoes_users(id) ON DELETE CASCADE,
  delta INT NOT NULL,
  balance_after INT NOT NULL,
  reason TEXT NOT NULL,
  order_id TEXT,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS shoes_loyalty_ledger_user ON shoes_loyalty_ledger (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS shoes_fraud_reviews (
  id BIGSERIAL PRIMARY KEY,
  order_id TEXT,
  user_id BIGINT REFERENCES shoes_users(id) ON DELETE SET NULL,
  risk_score INT NOT NULL DEFAULT 0,
  flags JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'dismissed', 'escalated')),
  reviewer_id BIGINT REFERENCES shoes_users(id) ON DELETE SET NULL,
  notes TEXT,
  ip INET,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS shoes_fraud_reviews_status ON shoes_fraud_reviews (status, created_at DESC);

CREATE TABLE IF NOT EXISTS shoes_audit_log (
  id BIGSERIAL PRIMARY KEY,
  actor_user_id BIGINT REFERENCES shoes_users(id) ON DELETE SET NULL,
  actor_role TEXT,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warn', 'high')),
  ip INET,
  user_agent TEXT,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS shoes_audit_log_created ON shoes_audit_log (created_at DESC);
CREATE INDEX IF NOT EXISTS shoes_audit_log_action ON shoes_audit_log (action, created_at DESC);

CREATE TABLE IF NOT EXISTS shoes_auth_attempts (
  id BIGSERIAL PRIMARY KEY,
  attempt_key TEXT NOT NULL,
  ip INET,
  success BOOLEAN NOT NULL DEFAULT FALSE,
  route TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS shoes_auth_attempts_key ON shoes_auth_attempts (attempt_key, created_at DESC);

CREATE TABLE IF NOT EXISTS shoes_health_snapshots (
  id BIGSERIAL PRIMARY KEY,
  status TEXT NOT NULL,
  db_latency_ms INT,
  redis_ok BOOLEAN,
  socket_ready BOOLEAN,
  error_5xx_15m INT NOT NULL DEFAULT 0,
  error_502_15m INT NOT NULL DEFAULT 0,
  error_503_15m INT NOT NULL DEFAULT 0,
  avg_response_ms INT,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS shoes_backup_runs (
  id BIGSERIAL PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('pending', 'running', 'completed', 'failed', 'verified')),
  storage_kind TEXT NOT NULL DEFAULT 'local',
  object_key TEXT,
  size_bytes BIGINT,
  checksum_sha256 TEXT,
  retention_until TIMESTAMPTZ,
  verified_at TIMESTAMPTZ,
  error_message TEXT,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS shoes_backup_runs_created ON shoes_backup_runs (created_at DESC);