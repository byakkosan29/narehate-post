/*
 * FILE NOTE
 * What: one-time links (password reset, email check, unsubscribe). Only a SHA-256 hash of each token is stored;
 * the raw token lives only in the link that is emailed or shown to Rio.
 * Careful: never log a raw token. Used by: account.js, correspondence.js.
 */
/* =========================================================
   NAREHATE POSTAL SERVICE
   functions/_lib/tokens.js
   ========================================================= */

import { ApiError, randomHex, sha256Hex, str } from './util.js';

export const TOKEN_TTL = {
  RESET: 60 * 60 * 1000,                 // 1 hour
  VERIFY: 3 * 24 * 60 * 60 * 1000,       // 3 days
  UNSUBSCRIBE: 180 * 24 * 60 * 60 * 1000 // 6 months
};

export async function createToken(db, correspondentId, purpose) {
  const ttl = TOKEN_TTL[purpose];
  if (!ttl) throw new Error('Unknown token purpose: ' + purpose);
  const token = randomHex(24);
  const now = Date.now();
  await db.batch([
    // Old links of the same kind stop working when a new one is made (not for unsubscribe links,
    // which sit in emails that are already sent).
    purpose === 'UNSUBSCRIBE'
      ? db.prepare('DELETE FROM auth_tokens WHERE expires_at < ?1').bind(now)
      : db.prepare('DELETE FROM auth_tokens WHERE (correspondent_id = ?1 AND purpose = ?2) OR expires_at < ?3')
          .bind(correspondentId, purpose, now),
    db.prepare('INSERT INTO auth_tokens (token_hash, correspondent_id, purpose, created_at, expires_at) VALUES (?1, ?2, ?3, ?4, ?5)')
      .bind(await sha256Hex(token), correspondentId, purpose, now, now + ttl)
  ]);
  return token;
}

/* Check a token and return its correspondent_id. A used token fails,
   unless reusable is true (unsubscribe links can be pressed twice). */
export async function useToken(db, token, purpose, { reusable = false } = {}) {
  const raw = str(token, 200);
  const invalid = new ApiError('This link is not valid or has expired. Please ask for a new one.', 400);
  if (!/^[0-9a-f]{48}$/.test(raw)) throw invalid;
  const hash = await sha256Hex(raw);
  const row = await db.prepare('SELECT * FROM auth_tokens WHERE token_hash = ?1 AND purpose = ?2').bind(hash, purpose).first();
  if (!row || Date.now() >= Number(row.expires_at)) throw invalid;
  if (row.used_at && !reusable) throw invalid;
  if (!row.used_at) {
    await db.prepare('UPDATE auth_tokens SET used_at = ?1 WHERE token_hash = ?2').bind(Date.now(), hash).run();
  }
  return row.correspondent_id;
}
