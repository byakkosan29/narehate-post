/*
 * FILE NOTE
 * Careful: this is the code copy of migrations/0001_init.sql. Change both together, or new databases will differ from old ones.
 * The API runs these statements on first use, so tables are created automatically.
 */
// Every statement must be safe to run again. Raise SCHEMA_VERSION in util.js after changing this list.
export const SCHEMA_STATEMENTS = [
  "CREATE TABLE IF NOT EXISTS config ( key TEXT PRIMARY KEY, value TEXT, description TEXT )",
  "CREATE TABLE IF NOT EXISTS users ( correspondent_id TEXT PRIMARY KEY, google_sub TEXT UNIQUE, name TEXT NOT NULL, username TEXT NOT NULL UNIQUE, email TEXT UNIQUE, phone TEXT, age INTEGER, birth_date TEXT, gender TEXT, hobbies TEXT, occupation TEXT, password_hash TEXT, password_salt TEXT, status TEXT NOT NULL DEFAULT 'ACTIVE', joined_at TEXT NOT NULL, last_login TEXT )",
  "CREATE TABLE IF NOT EXISTS sessions ( token_hash TEXT PRIMARY KEY, correspondent_id TEXT NOT NULL REFERENCES users(correspondent_id), created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL )",
  "CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at)",
  "CREATE TABLE IF NOT EXISTS subscriptions ( subscription_id TEXT PRIMARY KEY, correspondent_id TEXT NOT NULL REFERENCES users(correspondent_id), plan TEXT NOT NULL DEFAULT 'MONTHLY_LETTER', delivery TEXT NOT NULL DEFAULT 'EMAIL', status TEXT NOT NULL DEFAULT 'PENDING', started_at TEXT, renewal_at TEXT, cancelled_at TEXT, current_issue TEXT, created_at TEXT NOT NULL )",
  "CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON subscriptions(correspondent_id)",
  "CREATE TABLE IF NOT EXISTS postal_addresses ( address_id TEXT PRIMARY KEY, correspondent_id TEXT NOT NULL REFERENCES users(correspondent_id), postal_name TEXT, address TEXT, city TEXT, province TEXT, postal_code TEXT, country TEXT, is_default INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL )",
  "CREATE TABLE IF NOT EXISTS issues ( issue_id TEXT PRIMARY KEY, issue_number TEXT NOT NULL UNIQUE, title TEXT NOT NULL, description TEXT, release_date TEXT, status TEXT NOT NULL DEFAULT 'DRAFT', hero_image TEXT, price TEXT, shop_url TEXT, cta_label TEXT )",
  "CREATE TABLE IF NOT EXISTS characters ( character_id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT, description TEXT, status TEXT NOT NULL DEFAULT 'ACTIVE', created_at TEXT NOT NULL )",
  "CREATE TABLE IF NOT EXISTS locations ( location_id TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT, description TEXT, status TEXT NOT NULL DEFAULT 'ACTIVE', created_at TEXT NOT NULL )",
  "CREATE TABLE IF NOT EXISTS letters ( letter_id TEXT PRIMARY KEY, issue_id TEXT NOT NULL REFERENCES issues(issue_id), character_id TEXT, location_id TEXT, title TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'LETTER', body TEXT, content_reference TEXT, published_at TEXT, status TEXT NOT NULL DEFAULT 'DRAFT' )",
  "CREATE INDEX IF NOT EXISTS idx_letters_issue ON letters(issue_id)",
  "CREATE TABLE IF NOT EXISTS archives ( archive_id TEXT PRIMARY KEY, correspondent_id TEXT NOT NULL REFERENCES users(correspondent_id), issue_id TEXT, letter_id TEXT, type TEXT, title TEXT, date TEXT, description TEXT, read_at TEXT, created_at TEXT NOT NULL, UNIQUE (correspondent_id, letter_id) )",
  "CREATE TABLE IF NOT EXISTS artifacts ( artifact_id TEXT PRIMARY KEY, correspondent_id TEXT, issue_id TEXT, name TEXT, type TEXT, description TEXT, registered_at TEXT, status TEXT )",
  "CREATE TABLE IF NOT EXISTS notices ( notice_id TEXT PRIMARY KEY, title TEXT NOT NULL, category TEXT, content TEXT, published_at TEXT, expires_at TEXT, status TEXT NOT NULL DEFAULT 'ACTIVE' )",
  "CREATE TABLE IF NOT EXISTS dispatches ( dispatch_id TEXT PRIMARY KEY, correspondent_id TEXT NOT NULL, subscription_id TEXT NOT NULL, issue_id TEXT NOT NULL, address_id TEXT, status TEXT NOT NULL DEFAULT 'PREPARING', prepared_at TEXT, dispatched_at TEXT, delivered_at TEXT, tracking_code TEXT, UNIQUE (subscription_id, issue_id) )",
  "CREATE TABLE IF NOT EXISTS email_outbox ( outbox_id TEXT PRIMARY KEY, correspondent_id TEXT NOT NULL, issue_id TEXT NOT NULL, to_email TEXT NOT NULL, subject TEXT NOT NULL, body_text TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'QUEUED', error TEXT, created_at TEXT NOT NULL, sent_at TEXT, UNIQUE (correspondent_id, issue_id) )",
  "CREATE TABLE IF NOT EXISTS images ( image_id TEXT PRIMARY KEY, mime TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL )",
  "CREATE TABLE IF NOT EXISTS orders ( order_id TEXT PRIMARY KEY, correspondent_id TEXT NOT NULL, shopee_order TEXT NOT NULL UNIQUE, product TEXT, status TEXT NOT NULL DEFAULT 'PENDING', months INTEGER, from_month TEXT, to_month TEXT, note TEXT, created_at TEXT NOT NULL, decided_at TEXT )",
  "CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(correspondent_id)",
  "CREATE TABLE IF NOT EXISTS attempts ( bucket TEXT NOT NULL, at INTEGER NOT NULL )",
  "CREATE INDEX IF NOT EXISTS idx_attempts ON attempts(bucket, at)",
  "CREATE INDEX IF NOT EXISTS idx_dispatches_user ON dispatches(correspondent_id, issue_id)",
  "CREATE INDEX IF NOT EXISTS idx_outbox_status ON email_outbox(status, created_at)"
];
