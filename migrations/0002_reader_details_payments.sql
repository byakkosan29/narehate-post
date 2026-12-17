-- Reader notes for Rio, and bank-transfer payment tracking.
-- The API also adds these columns itself on first run (see getDb in util.js).
ALTER TABLE users ADD COLUMN notes TEXT;
ALTER TABLE subscriptions ADD COLUMN paid_claimed_at TEXT;
ALTER TABLE subscriptions ADD COLUMN paid_until TEXT;
ALTER TABLE users ADD COLUMN is_staff INTEGER NOT NULL DEFAULT 0;
