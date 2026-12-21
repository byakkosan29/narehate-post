/*
 * FILE NOTE
 * Used by: every other file in functions/. APP holds the name, version and the session length (1 hour).
 * getDb() also runs the column upgrades in SCHEMA_UPGRADES (each once per cold start; "duplicate column" is ignored).
 * Careful: safeEqual compares secrets in constant time; keep using it for tokens.
 */
/* =========================================================
   NAREHATE POSTAL SERVICE
   functions/_lib/util.js
   Small helpers shared by every API action.
   ========================================================= */

import { SCHEMA_STATEMENTS, SCHEMA_UPGRADES } from './schema.js';

export const APP = {
  NAME: 'Narehate Postal Service',
  VERSION: '1.1.0',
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
    for (const sql of SCHEMA_UPGRADES) {
      try {
        await env.DB.prepare(sql).run();
      } catch (error) {
        if (!/duplicate column/i.test(String(error && error.message || error))) throw error;
      }
    }
    schemaReady = true;
  }
  return env.DB;
}

/* For tests only: forget that the schema was applied. */
export function resetSchemaFlag() {
  schemaReady = false;
}

/* The visitor's IP address, hashed so the raw address is never stored. */
export async function clientKey(request) {
  const ip = (request && request.headers && request.headers.get('CF-Connecting-IP')) || 'unknown';
  return (await sha256Hex('ip:' + ip)).slice(0, 32);
}

/* Add whole months to an ISO date-time and return a new ISO string. */
export function addMonths(iso, months) {
  const date = new Date(iso);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + Number(months));
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.toISOString();
}

export function siteUrl(env) {
  return String(env.SITE_URL || '').replace(/\/$/, '');
}
