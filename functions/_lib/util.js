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

/* Links staff type in are shown to readers: only https, or a page on this site. */
export function safeLink(value, label = 'The link') {
  const text = str(value, 500);
  if (!text) return '';
  if (/^\/(?![\/\\])[^\s\\]*$/.test(text)) return text;
  try {
    if (new URL(text).protocol === 'https:') return text;
  } catch (e) { /* not an address */ }
  throw new ApiError(label + ' must start with https://');
}

/* A real calendar day written as YYYY-MM-DD, or empty. */
export function dayOrEmpty(value, label = 'The date') {
  const text = str(value, 10);
  if (!text) return '';
  const date = new Date(text + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) {
    throw new ApiError(label + ' is not a real date.');
  }
  return text;
}

export function oneOf(value, allowed, fallback) {
  const text = str(value, 30).toUpperCase() || fallback;
  if (!allowed.includes(text)) throw new ApiError('Unknown status.');
  return text;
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
// Raise this number whenever SCHEMA_STATEMENTS or UPGRADES change.
const SCHEMA_VERSION = '3';

// Columns and tables added after v1. Each one fails harmlessly if it already exists.
const UPGRADES = [
  'ALTER TABLE users ADD COLUMN notes TEXT',
  'ALTER TABLE subscriptions ADD COLUMN paid_claimed_at TEXT',
  'ALTER TABLE subscriptions ADD COLUMN paid_until TEXT',
  'ALTER TABLE users ADD COLUMN is_staff INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE users ADD COLUMN shopee_username TEXT',
  'ALTER TABLE users ADD COLUMN nudges_hidden TEXT',
  'ALTER TABLE letters ADD COLUMN audio_url TEXT',
  'ALTER TABLE artifacts ADD COLUMN image TEXT'
];

const ready = new WeakSet();

async function upToDate(db) {
  try {
    const row = await db.prepare("SELECT value FROM config WHERE key = 'schema_version'").first();
    return !!row && row.value === SCHEMA_VERSION;
  } catch (e) {
    return false; // brand new database: no config table yet
  }
}

async function migrate(db) {
  await db.batch(SCHEMA_STATEMENTS.map((sql) => db.prepare(sql)));
  for (const sql of UPGRADES) {
    try { await db.prepare(sql).run(); } catch (e) { /* column already there */ }
  }
  // Sealed letters: the first time this column appears, every letter already delivered stays open.
  try {
    await db.prepare('ALTER TABLE archives ADD COLUMN unlocked_at TEXT').run();
    await db.prepare('UPDATE archives SET unlocked_at = created_at WHERE unlocked_at IS NULL').run();
  } catch (e) { /* column already there */ }
  await db.prepare("INSERT INTO config (key, value, description) VALUES ('schema_version', ?1, 'Database layout') ON CONFLICT(key) DO UPDATE SET value = ?1")
    .bind(SCHEMA_VERSION).run();
}

export async function getDb(env) {
  if (!env.DB) {
    throw new ApiError(
      'The database is not connected yet. In Cloudflare Pages, add a D1 binding named DB.',
      503
    );
  }
  if (!ready.has(env.DB)) {
    if (!(await upToDate(env.DB))) await migrate(env.DB);
    ready.add(env.DB);
  }
  return env.DB;
}
