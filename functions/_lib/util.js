/*
 * FILE NOTE
 * Used by: every other file in functions/. APP holds the name, version and the session length (1 hour).
 * Careful: safeEqual compares secrets in constant time; keep using it for tokens.
 */
/* =========================================================
   NAREHATE POSTAL SERVICE
   functions/_lib/util.js
   Small helpers shared by every API action.
   ========================================================= */

import { SCHEMA_STATEMENTS } from './schema.js';

export const APP = {
  NAME: 'Narehate Postal Service',
  VERSION: '1.0.0',
  TAGLINE: 'Correspondence from somewhere that never existed.',
  CORRESPONDENT_PREFIX: 'NPS-C-',
  SESSION_TTL_SECONDS: 60 * 60 // 1 hour, same as the Apps Script version
};

/* An error whose message is safe to show to the visitor. */
export class ApiError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

export function nowIso() {
  return new Date().toISOString();
}

export function str(value, max = 1000) {
  return String(value ?? '').trim().slice(0, max);
}

export function newId(prefix) {
  return prefix + '-' + crypto.randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase();
}

export function toHex(buffer) {
  return [...new Uint8Array(buffer)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export function randomHex(bytes = 32) {
  const array = new Uint8Array(bytes);
  crypto.getRandomValues(array);
  return toHex(array);
}

export async function sha256Hex(text) {
  return toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

/* Constant-time comparison for two hex strings. */
export function safeEqual(a, b) {
  a = String(a || '');
  b = String(b || '');
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/* ---------------------------------------------------------
   DATABASE
   Tables are created automatically the first time the API
   runs, so no manual migration step is needed.
   --------------------------------------------------------- */
let schemaReady = false;

export async function getDb(env) {
  if (!env.DB) {
    throw new ApiError(
      'The database is not connected yet. In Cloudflare Pages, add a D1 binding named DB.',
      503
    );
  }
  if (!schemaReady) {
    await env.DB.batch(SCHEMA_STATEMENTS.map(sql => env.DB.prepare(sql)));
    // <Start> READER DETAILS + PAYMENTS: small additive columns (older databases lack them)
    for (const sql of [
      'ALTER TABLE users ADD COLUMN notes TEXT',
      'ALTER TABLE subscriptions ADD COLUMN paid_claimed_at TEXT',
      'ALTER TABLE subscriptions ADD COLUMN paid_until TEXT',
      'ALTER TABLE users ADD COLUMN is_staff INTEGER NOT NULL DEFAULT 0',
      'CREATE TABLE IF NOT EXISTS images ( image_id TEXT PRIMARY KEY, mime TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL )',
      // <Start> SHOPEE ORDERS + SEALED LETTERS
      'CREATE TABLE IF NOT EXISTS orders ( order_id TEXT PRIMARY KEY, correspondent_id TEXT NOT NULL, shopee_order TEXT NOT NULL UNIQUE, product TEXT, status TEXT NOT NULL DEFAULT \'PENDING\', months INTEGER, from_month TEXT, to_month TEXT, note TEXT, created_at TEXT NOT NULL, decided_at TEXT )',
      'CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(correspondent_id)',
      'ALTER TABLE users ADD COLUMN shopee_username TEXT',
      'ALTER TABLE users ADD COLUMN nudges_hidden TEXT',
      'ALTER TABLE letters ADD COLUMN audio_url TEXT',
      'ALTER TABLE artifacts ADD COLUMN image TEXT'
      // <Finish> SHOPEE ORDERS + SEALED LETTERS
    ]) {
      try { await env.DB.prepare(sql).run(); } catch (e) { /* column already there */ }
    }
    // Sealed letters: the first time this column appears, every letter already delivered stays open.
    try {
      await env.DB.prepare('ALTER TABLE archives ADD COLUMN unlocked_at TEXT').run();
      await env.DB.prepare('UPDATE archives SET unlocked_at = created_at WHERE unlocked_at IS NULL').run();
    } catch (e) { /* column already there */ }
    // <Finish> READER DETAILS + PAYMENTS
    schemaReady = true;
  }
  return env.DB;
}
