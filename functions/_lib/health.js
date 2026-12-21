/*
 * FILE NOTE
 * What: the error log (every unexpected API error is saved to error_log), an optional alert email to ADMIN_EMAIL
 * (at most one per hour), the admin "Health" view of which settings are on, and the "Download backup" export.
 * Careful: the backup holds personal data (names, emails, addresses). It never includes password hashes, sessions or
 * Shopee tokens. Used by: functions/api/[[path]].js.
 */
/* =========================================================
   NAREHATE POSTAL SERVICE
   functions/_lib/health.js
   ========================================================= */

import { APP, getDb, nowIso, siteUrl } from './util.js';
import { emailReady, renderAlertEmail, sendEmail } from './mail.js';
import { shopeeReady } from './shopee.js';

const ALERT_GAP_MS = 60 * 60 * 1000;

export async function logError(env, action, error) {
  try {
    if (!env.DB) return;
    const db = env.DB;
    const message = String((error && (error.stack || error.message)) || error).slice(0, 1500);
    await db.prepare('INSERT INTO error_log (at, action, message) VALUES (?1, ?2, ?3)').bind(nowIso(), String(action || '').slice(0, 60), message).run();
    await db.prepare('DELETE FROM error_log WHERE error_id <= (SELECT MAX(error_id) - 500 FROM error_log)').run();
    await maybeAlert(env, db);
  } catch (inner) {
    console.error('NAREHATE could not log an error', inner);
  }
}

async function maybeAlert(env, db) {
  if (!env.ADMIN_EMAIL || !emailReady(env)) return;
  const last = await db.prepare("SELECT value FROM config WHERE key = 'last_error_alert'").first();
  const lastAt = last ? Date.parse(last.value) : 0;
  if (Date.now() - lastAt < ALERT_GAP_MS) return;
  const since = lastAt ? new Date(lastAt).toISOString() : '1970-01-01';
  const rows = (await db.prepare('SELECT at, action, message FROM error_log WHERE at > ?1 ORDER BY error_id DESC LIMIT 10').bind(since).all()).results;
  if (!rows.length) return;
  await db.prepare(
    `INSERT INTO config (key, value, description) VALUES ('last_error_alert', ?1, 'Time of the last error alert email')
     ON CONFLICT(key) DO UPDATE SET value = ?1`
  ).bind(nowIso()).run();
  const lines = rows.map((r) => `${r.at}  ${r.action || '-'}  ${String(r.message).split('\n')[0].slice(0, 200)}`);
  await sendEmail(env, { to: env.ADMIN_EMAIL, ...renderAlertEmail(siteUrl(env), lines) });
}

export async function adminHealth(env) {
  const db = await getDb(env);
  const errors = (await db.prepare('SELECT error_id, at, action, message FROM error_log ORDER BY error_id DESC LIMIT 50').all()).results;
  const settings = [
    { name: 'SITE_URL', ok: !!siteUrl(env), why: 'Links in emails (password, unsubscribe) and the Shopee return address.' },
    { name: 'ADMIN_TOKEN (16+ characters)', ok: !!env.ADMIN_TOKEN && env.ADMIN_TOKEN.length >= 16, why: 'Locks this desk.' },
    { name: 'Email sending (Resend)', ok: emailReady(env), why: 'Monthly emails, forgot password, email check. Needs RESEND_API_KEY, EMAIL_FROM, EMAIL_SENDING_ENABLED=true.' },
    { name: 'ADMIN_EMAIL', ok: !!env.ADMIN_EMAIL, why: 'Where error alerts go (needs email sending too).' },
    { name: 'SHOP_URL', ok: !!env.SHOP_URL, why: 'Your Shopee shop link, shown to readers who need to pay or renew.' },
    { name: 'Plan links (SHOP_URL_1M, _3M, _6M, _12M)', ok: ['1M', '3M', '6M', '12M'].every((m) => !!env['SHOP_URL_' + m]), why: 'One Shopee product per plan on /subscribe.html. Missing ones use SHOP_URL. Prices: SHOP_PRICE_1M etc. (optional text).' },
    { name: 'Shopee keys', ok: shopeeReady(env), why: 'Automatic order sync. Needs SHOPEE_PARTNER_ID, SHOPEE_PARTNER_KEY, SHOPEE_ENV.' },
    { name: 'Google sign-in', ok: !!env.GOOGLE_CLIENT_ID, why: 'Optional "Sign in with Google".' }
  ];
  return { success: true, version: APP.VERSION, settings, errors };
}

/* Everything Rio needs to rebuild the site's data, as one JSON file. */
export async function adminExport(env) {
  const db = await getDb(env);
  const tables = {
    users: `SELECT correspondent_id, google_sub, name, username, email, phone, age, birth_date, gender, hobbies, occupation,
                   status, joined_at, last_login, email_verified_at FROM users`,
    subscriptions: 'SELECT * FROM subscriptions',
    postal_addresses: 'SELECT * FROM postal_addresses',
    issues: 'SELECT * FROM issues',
    letters: 'SELECT * FROM letters',
    characters: 'SELECT * FROM characters',
    locations: 'SELECT * FROM locations',
    archives: 'SELECT * FROM archives',
    notices: 'SELECT * FROM notices',
    dispatches: 'SELECT * FROM dispatches',
    email_outbox: 'SELECT outbox_id, correspondent_id, issue_id, to_email, subject, status, error, attempts, created_at, sent_at FROM email_outbox',
    shopee_orders: 'SELECT * FROM shopee_orders',
    config: 'SELECT * FROM config'
  };
  const data = {};
  for (const [name, sql] of Object.entries(tables)) data[name] = (await db.prepare(sql).all()).results;
  return { success: true, exportedAt: nowIso(), app: APP.NAME, version: APP.VERSION, data };
}
