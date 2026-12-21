/*
 * FILE NOTE
 * What: limits how often sign-in, admin unlock, sign-up and "forgot password" can be tried, so passwords cannot be guessed
 * by brute force. Counts live in the auth_attempts table; IP addresses are stored only as a short hash.
 * Careful: do not raise the limits much. Used by: functions/api/[[path]].js and account.js.
 */
/* =========================================================
   NAREHATE POSTAL SERVICE
   functions/_lib/ratelimit.js
   ========================================================= */

import { ApiError } from './util.js';

const MINUTE = 60 * 1000;

/* name: { max tries, window } */
export const LIMITS = {
  login_id: { max: 8, window: 15 * MINUTE },     // wrong passwords for one account
  login_ip: { max: 30, window: 15 * MINUTE },    // sign-in tries from one address
  admin_ip: { max: 5, window: 15 * MINUTE },     // wrong admin tokens from one address
  register_ip: { max: 10, window: 60 * MINUTE }, // new accounts from one address
  reset_ip: { max: 6, window: 60 * MINUTE },     // "forgot password" from one address
  reset_id: { max: 3, window: 60 * MINUTE },     // "forgot password" for one account
  verify_id: { max: 3, window: 60 * MINUTE }     // "send the email check again"
};

function bucketName(limit, key) {
  return limit + ':' + String(key).toLowerCase().slice(0, 200);
}

/* Throws a 429 error when the bucket is full. Does not count a try. */
export async function checkLimit(db, limit, key) {
  const rule = LIMITS[limit];
  const now = Date.now();
  const row = await db.prepare(
    'SELECT COUNT(*) AS n, MIN(attempted_at) AS first FROM auth_attempts WHERE bucket = ?1 AND attempted_at > ?2'
  ).bind(bucketName(limit, key), now - rule.window).first();
  if (row && Number(row.n) >= rule.max) {
    const waitMs = Number(row.first) + rule.window - now;
    const minutes = Math.max(1, Math.ceil(waitMs / MINUTE));
    throw new ApiError(`Too many tries. Please wait ${minutes} minute${minutes === 1 ? '' : 's'} and try again.`, 429);
  }
}

/* Count one try. Also clears tries older than one day. */
export async function recordAttempt(db, limit, key) {
  const now = Date.now();
  await db.batch([
    db.prepare('INSERT INTO auth_attempts (bucket, attempted_at) VALUES (?1, ?2)').bind(bucketName(limit, key), now),
    db.prepare('DELETE FROM auth_attempts WHERE attempted_at < ?1').bind(now - 24 * 60 * MINUTE)
  ]);
}

export async function clearAttempts(db, limit, key) {
  await db.prepare('DELETE FROM auth_attempts WHERE bucket = ?1').bind(bucketName(limit, key)).run();
}

/* Check, and count the try in the same step (for actions that count every use). */
export async function useLimit(db, limit, key) {
  await checkLimit(db, limit, key);
  await recordAttempt(db, limit, key);
}
