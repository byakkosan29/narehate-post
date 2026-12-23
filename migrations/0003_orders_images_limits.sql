-- Tables and indexes added after v1. The API also creates them itself (functions/_lib/schema.js).
CREATE TABLE IF NOT EXISTS images ( image_id TEXT PRIMARY KEY, mime TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL );
CREATE TABLE IF NOT EXISTS orders ( order_id TEXT PRIMARY KEY, correspondent_id TEXT NOT NULL, shopee_order TEXT NOT NULL UNIQUE, product TEXT, status TEXT NOT NULL DEFAULT 'PENDING', months INTEGER, from_month TEXT, to_month TEXT, note TEXT, created_at TEXT NOT NULL, decided_at TEXT );
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(correspondent_id);
CREATE TABLE IF NOT EXISTS attempts ( bucket TEXT NOT NULL, at INTEGER NOT NULL );
CREATE INDEX IF NOT EXISTS idx_attempts ON attempts(bucket, at);
CREATE INDEX IF NOT EXISTS idx_dispatches_user ON dispatches(correspondent_id, issue_id);
CREATE INDEX IF NOT EXISTS idx_outbox_status ON email_outbox(status, created_at);
