/* Slows down guessing: each try is written down first, then counted.
   Only a hash of the bucket is stored, so no email or IP address is kept. */
import { ApiError, getDb, sha256Hex } from './util.js';

const WINDOW_MS = 15 * 60 * 1000;

export function clientIp(request) {
  return (request && request.headers.get('CF-Connecting-IP')) || 'local';
}

export async function spend(env, bucket, max) {
  const db = await getDb(env);
  const key = await sha256Hex(bucket);
  const now = Date.now();
  const [, , row] = await db.batch([
    db.prepare('DELETE FROM attempts WHERE at < ?1').bind(now - WINDOW_MS),
    db.prepare('INSERT INTO attempts (bucket, at) VALUES (?1, ?2)').bind(key, now),
    db.prepare('SELECT COUNT(*) AS n FROM attempts WHERE bucket = ?1').bind(key)
  ]);
  if (Number(row.results[0].n) > max) throw new ApiError('Too many tries. Please wait 15 minutes and try again.', 429);
}

export async function forgive(env, bucket) {
  const db = await getDb(env);
  await db.prepare('DELETE FROM attempts WHERE bucket = ?1').bind(await sha256Hex(bucket)).run();
}
