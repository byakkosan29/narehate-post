-- FILE NOTE
-- Careful: the code copy is functions/_lib/schema.js (SCHEMA_STATEMENTS + SCHEMA_UPGRADES). Change both together.
-- The API applies this by itself on first use, so running it by hand is optional:
--   npx wrangler d1 migrations apply narehate-db --remote
-- If the live site already ran the new code, the three ALTER lines answer "duplicate column": that is fine.
-- Narehate Postal Service — D1 schema v2 (2026-12-21)
-- Adds: sign-in attempt limits, one-time links (password reset, email check, unsubscribe),
-- Shopee orders and shop sign-in, an error log, and three new columns.
-- subscriptions.renewal_at now means "paid until" (an ISO date-time). Empty = no end date (old rows).

CREATE TABLE IF NOT EXISTS auth_attempts (
  bucket TEXT NOT NULL,                 -- 'id:<identifier>', 'ip:<hash>', 'admin:<hash>', ...
  attempted_at INTEGER NOT NULL         -- ms since 1970
);
CREATE INDEX IF NOT EXISTS idx_auth_attempts_bucket ON auth_attempts(bucket, attempted_at);

CREATE TABLE IF NOT EXISTS auth_tokens (
  token_hash TEXT PRIMARY KEY,          -- SHA-256 of the token; the token itself is only in the link
  correspondent_id TEXT NOT NULL,
  purpose TEXT NOT NULL,                -- RESET | VERIFY | UNSUBSCRIBE
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_user ON auth_tokens(correspondent_id, purpose);

CREATE TABLE IF NOT EXISTS shopee_orders (
  order_sn TEXT PRIMARY KEY,            -- Shopee order number; one order can only be used once
  shop_id TEXT,
  order_status TEXT,
  months INTEGER,
  delivery TEXT,
  buyer_note TEXT,
  correspondent_id TEXT,
  subscription_id TEXT,
  link_status TEXT NOT NULL DEFAULT 'UNMATCHED',   -- UNMATCHED | LINKED | IGNORED
  source TEXT,                          -- MANUAL | PUSH | SYNC
  order_created_at TEXT,
  received_at TEXT NOT NULL,
  linked_at TEXT,
  note TEXT
);
CREATE INDEX IF NOT EXISTS idx_shopee_orders_link ON shopee_orders(link_status);

CREATE TABLE IF NOT EXISTS shopee_auth (
  shop_id TEXT PRIMARY KEY,
  access_token TEXT,
  refresh_token TEXT,
  access_expires_at INTEGER,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS error_log (
  error_id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  action TEXT,
  message TEXT
);

ALTER TABLE users ADD COLUMN email_verified_at TEXT;
ALTER TABLE email_outbox ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE subscriptions ADD COLUMN source TEXT;
