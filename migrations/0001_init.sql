-- FILE NOTE
-- Careful: the code copy is functions/_lib/schema.js. Change both together. Apply with: npx wrangler d1 migrations apply narehate-db --remote
-- Narehate Postal Service — D1 schema v1
-- Mirrors the sheets of the old "Narehate DB" spreadsheet.
-- Apply with: npx wrangler d1 migrations apply narehate-db --remote
-- Narehate Postal Service — D1 schema v1
-- Mirrors the sheets of the old "Narehate DB" spreadsheet.
-- Apply with: npx wrangler d1 migrations apply narehate-db --remote

CREATE TABLE IF NOT EXISTS config (
  key TEXT PRIMARY KEY,
  value TEXT,
  description TEXT
);

CREATE TABLE IF NOT EXISTS users (
  correspondent_id TEXT PRIMARY KEY,          -- NPS-C-00001
  google_sub TEXT UNIQUE,
  name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE,
  email TEXT UNIQUE,
  phone TEXT,
  age INTEGER,
  birth_date TEXT,
  gender TEXT,
  hobbies TEXT,
  occupation TEXT,
  password_hash TEXT,
  password_salt TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  joined_at TEXT NOT NULL,
  last_login TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,                -- SHA-256 of the token; the raw token is never stored
  correspondent_id TEXT NOT NULL REFERENCES users(correspondent_id),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS subscriptions (
  subscription_id TEXT PRIMARY KEY,
  correspondent_id TEXT NOT NULL REFERENCES users(correspondent_id),
  plan TEXT NOT NULL DEFAULT 'MONTHLY_LETTER',
  delivery TEXT NOT NULL DEFAULT 'EMAIL',     -- EMAIL | POST | BOTH
  status TEXT NOT NULL DEFAULT 'PENDING',     -- PENDING | ACTIVE | INACTIVE | CANCELLED
  started_at TEXT,
  renewal_at TEXT,
  cancelled_at TEXT,
  current_issue TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON subscriptions(correspondent_id);

CREATE TABLE IF NOT EXISTS postal_addresses (
  address_id TEXT PRIMARY KEY,
  correspondent_id TEXT NOT NULL REFERENCES users(correspondent_id),
  postal_name TEXT,
  address TEXT,
  city TEXT,
  province TEXT,
  postal_code TEXT,
  country TEXT,
  is_default INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS issues (
  issue_id TEXT PRIMARY KEY,
  issue_number TEXT NOT NULL UNIQUE,          -- 001, 002 ...
  title TEXT NOT NULL,
  description TEXT,
  release_date TEXT,                          -- YYYY-MM-DD
  status TEXT NOT NULL DEFAULT 'DRAFT',       -- DRAFT | PUBLISHED | ARCHIVED
  hero_image TEXT,
  price TEXT,
  shop_url TEXT,
  cta_label TEXT
);

CREATE TABLE IF NOT EXISTS characters (
  character_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS locations (
  location_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS letters (
  letter_id TEXT PRIMARY KEY,
  issue_id TEXT NOT NULL REFERENCES issues(issue_id),
  character_id TEXT,
  location_id TEXT,
  title TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'LETTER',
  body TEXT,                                  -- the letter text (new: the sheet only had a reference)
  content_reference TEXT,
  published_at TEXT,
  status TEXT NOT NULL DEFAULT 'DRAFT'        -- DRAFT | PUBLISHED
);
CREATE INDEX IF NOT EXISTS idx_letters_issue ON letters(issue_id);

-- One row per letter that reached a correspondent ("My Mail").
CREATE TABLE IF NOT EXISTS archives (
  archive_id TEXT PRIMARY KEY,
  correspondent_id TEXT NOT NULL REFERENCES users(correspondent_id),
  issue_id TEXT,
  letter_id TEXT,
  type TEXT,
  title TEXT,
  date TEXT,
  description TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (correspondent_id, letter_id)
);

CREATE TABLE IF NOT EXISTS artifacts (
  artifact_id TEXT PRIMARY KEY,
  correspondent_id TEXT,
  issue_id TEXT,
  name TEXT,
  type TEXT,
  description TEXT,
  registered_at TEXT,
  status TEXT
);

CREATE TABLE IF NOT EXISTS notices (
  notice_id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT,
  content TEXT,
  published_at TEXT,
  expires_at TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE'
);

CREATE TABLE IF NOT EXISTS dispatches (
  dispatch_id TEXT PRIMARY KEY,
  correspondent_id TEXT NOT NULL,
  subscription_id TEXT NOT NULL,
  issue_id TEXT NOT NULL,
  address_id TEXT,
  status TEXT NOT NULL DEFAULT 'PREPARING',   -- PREPARING | PACKED | DISPATCHED | IN_TRANSIT | DELIVERED
  prepared_at TEXT,
  dispatched_at TEXT,
  delivered_at TEXT,
  tracking_code TEXT,
  UNIQUE (subscription_id, issue_id)
);

-- Monthly emails waiting to go out. Nothing is sent until an email
-- service is configured and the admin presses "Send queued emails".
CREATE TABLE IF NOT EXISTS email_outbox (
  outbox_id TEXT PRIMARY KEY,
  correspondent_id TEXT NOT NULL,
  issue_id TEXT NOT NULL,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body_text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'QUEUED',      -- QUEUED | SENT | FAILED
  error TEXT,
  created_at TEXT NOT NULL,
  sent_at TEXT,
  UNIQUE (correspondent_id, issue_id)
);
