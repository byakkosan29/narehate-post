/*
 * FILE NOTE
 * What: the reader's own account: forgot password, email check, profile edit, password change, download my data,
 * delete my account, and the unsubscribe link from the monthly email.
 * Careful: reset and email-check links are only emailed when email sending is ON (mail.js). While it is OFF, Rio can
 * make a reset link in the admin desk (adminResetLink) and send it by chat. Deleting an account wipes personal data
 * but keeps anonymous rows (dispatches, Shopee orders) for bookkeeping.
 * Used by: functions/api/[[path]].js.
 */
/* =========================================================
   NAREHATE POSTAL SERVICE
   functions/_lib/account.js
   ========================================================= */

import { ApiError, getDb, nowIso, randomHex, siteUrl, str } from './util.js';
import { findUser, hashPassword, sanitizeUser, verifyPassword } from './auth.js';
import { createToken, useToken } from './tokens.js';
import { emailReady, renderResetEmail, renderVerifyEmail, sendEmail } from './mail.js';
import { useLimit } from './ratelimit.js';

function link(env, page, hash) {
  return (siteUrl(env) || '') + '/' + page + '#' + hash;
}

function checkNewPassword(password) {
  password = String(password || '');
  if (password.length < 8) throw new ApiError('Password must be at least 8 characters.');
  if (password.length > 200) throw new ApiError('Password is too long.');
  return password;
}

async function setPassword(db, correspondentId, password) {
  const salt = randomHex(16);
  await db.prepare('UPDATE users SET password_hash = ?1, password_salt = ?2 WHERE correspondent_id = ?3')
    .bind(await hashPassword(password, salt), salt, correspondentId).run();
}

/* ---------------------------------------------------------
   FORGOT PASSWORD
   The answer never says whether an account exists.
   --------------------------------------------------------- */
export async function requestPasswordReset(env, identifier, ipKey = 'unknown') {
  const db = await getDb(env);
  const credential = str(identifier, 200).toLowerCase();
  if (!credential) throw new ApiError('Type your username or email.');
  await useLimit(db, 'reset_ip', ipKey);

  if (!emailReady(env)) {
    return {
      success: true, emailOff: true,
      message: 'Password emails are not switched on yet. Please message the Narehate office (for example through the shop chat) and ask for a reset link.'
    };
  }
  const user = (await findUser(db, 'username', credential)) || (await findUser(db, 'email', credential));
  if (user && user.email && user.status === 'ACTIVE') {
    await useLimit(db, 'reset_id', user.correspondent_id);
    const token = await createToken(db, user.correspondent_id, 'RESET');
    const email = renderResetEmail(user.name, link(env, 'account.html', 'reset=' + token));
    await sendEmail(env, { to: user.email, ...email });
  }
  return { success: true, message: 'If that account exists and has an email, a link to set a new password is on its way. It works for one hour.' };
}

export async function resetPassword(env, token, password) {
  const db = await getDb(env);
  const newPassword = checkNewPassword(password);
  const correspondentId = await useToken(db, token, 'RESET');
  await setPassword(db, correspondentId, newPassword);
  // Sign out everywhere: whoever knew the old password is out.
  await db.prepare('DELETE FROM sessions WHERE correspondent_id = ?1').bind(correspondentId).run();
  return { success: true, message: 'Your new password is saved. You can sign in now.' };
}

/* Rio's fallback while email is off: a reset link to send by chat. */
export async function adminResetLink(env, correspondentId) {
  const db = await getDb(env);
  const user = await findUser(db, 'correspondent_id', str(correspondentId, 40));
  if (!user) throw new ApiError('That correspondent does not exist.', 404);
  const token = await createToken(db, user.correspondent_id, 'RESET');
  return {
    success: true,
    link: link(env, 'account.html', 'reset=' + token),
    note: 'Send this link to ' + user.name + ' privately. It works once, for one hour.' + (siteUrl(env) ? '' : ' (SITE_URL is not set, so the link has no address in front.)')
  };
}

/* ---------------------------------------------------------
   EMAIL CHECK
   --------------------------------------------------------- */
export async function sendEmailCheck(env, user, { quiet = false } = {}) {
  if (!emailReady(env) || !user.EMAIL || user.EMAIL_VERIFIED) {
    return { success: true, sent: false, emailOff: !emailReady(env) };
  }
  const db = await getDb(env);
  try {
    await useLimit(db, 'verify_id', user.CORRESPONDENT_ID);
    const token = await createToken(db, user.CORRESPONDENT_ID, 'VERIFY');
    await sendEmail(env, { to: user.EMAIL, ...renderVerifyEmail(user.NAME, link(env, 'account.html', 'verify=' + token)) });
    return { success: true, sent: true };
  } catch (error) {
    if (quiet) return { success: true, sent: false };
    throw error;
  }
}

export async function confirmEmail(env, token) {
  const db = await getDb(env);
  const correspondentId = await useToken(db, token, 'VERIFY');
  await db.prepare('UPDATE users SET email_verified_at = ?1 WHERE correspondent_id = ?2').bind(nowIso(), correspondentId).run();
  return { success: true, message: 'Thank you. Your email is confirmed.' };
}

/* ---------------------------------------------------------
   PROFILE
   --------------------------------------------------------- */
export async function updateProfile(env, user, data = {}) {
  const db = await getDb(env);
  const name = str(data.name, 100);
  const email = str(data.email, 150).toLowerCase();
  const phone = str(data.phone, 30);
  const hobbies = str(data.hobbies, 300);
  const occupation = str(data.occupation, 150);
  if (!name) throw new ApiError('Name is required.');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError('Email format is not valid.');

  const emailChanged = email !== String(user.EMAIL || '').toLowerCase();
  if (emailChanged && email) {
    const other = await findUser(db, 'email', email);
    if (other && other.correspondent_id !== user.CORRESPONDENT_ID) throw new ApiError('That email is already registered.');
  }
  await db.prepare(
    `UPDATE users SET name = ?1, email = ?2, phone = ?3, hobbies = ?4, occupation = ?5,
       email_verified_at = CASE WHEN ?6 = 1 THEN NULL ELSE email_verified_at END
     WHERE correspondent_id = ?7`
  ).bind(name, email || null, phone || null, hobbies || null, occupation || null, emailChanged ? 1 : 0, user.CORRESPONDENT_ID).run();

  const fresh = sanitizeUser(await findUser(db, 'correspondent_id', user.CORRESPONDENT_ID));
  let emailCheck = null;
  if (emailChanged && email) emailCheck = await sendEmailCheck(env, fresh, { quiet: true });
  return { success: true, user: fresh, emailCheck };
}

export async function changePassword(env, user, currentPassword, newPassword, sessionTokenHash) {
  const db = await getDb(env);
  const row = await findUser(db, 'correspondent_id', user.CORRESPONDENT_ID);
  const next = checkNewPassword(newPassword);
  if (row.password_hash && !(await verifyPassword(String(currentPassword || ''), row.password_hash, row.password_salt))) {
    throw new ApiError('Your current password is not right.', 401);
  }
  await setPassword(db, user.CORRESPONDENT_ID, next);
  // Keep this browser signed in, sign out every other one.
  await db.prepare('DELETE FROM sessions WHERE correspondent_id = ?1 AND token_hash != ?2')
    .bind(user.CORRESPONDENT_ID, sessionTokenHash || '').run();
  return { success: true, message: 'Password changed. Other devices were signed out.' };
}

/* ---------------------------------------------------------
   DOWNLOAD MY DATA
   --------------------------------------------------------- */
export async function exportMyData(env, user) {
  const db = await getDb(env);
  const id = user.CORRESPONDENT_ID;
  const all = async (sql) => (await db.prepare(sql).bind(id).all()).results;
  const profile = await db.prepare(
    `SELECT correspondent_id, name, username, email, phone, age, birth_date, gender, hobbies, occupation,
            status, joined_at, last_login, email_verified_at FROM users WHERE correspondent_id = ?1`
  ).bind(id).first();
  return {
    success: true,
    exportedAt: nowIso(),
    data: {
      profile,
      subscriptions: await all('SELECT subscription_id, plan, delivery, status, started_at, renewal_at, cancelled_at, current_issue, created_at FROM subscriptions WHERE correspondent_id = ?1'),
      addresses: await all('SELECT postal_name, address, city, province, postal_code, country, updated_at FROM postal_addresses WHERE correspondent_id = ?1'),
      mail: await all('SELECT issue_id, letter_id, title, date, read_at FROM archives WHERE correspondent_id = ?1'),
      dispatches: await all('SELECT issue_id, status, prepared_at, dispatched_at, delivered_at, tracking_code FROM dispatches WHERE correspondent_id = ?1'),
      shopeeOrders: await all('SELECT order_sn, months, linked_at FROM shopee_orders WHERE correspondent_id = ?1')
    }
  };
}

/* ---------------------------------------------------------
   DELETE MY ACCOUNT
   Personal data is wiped. The user row stays as an empty
   "DELETED" shell so IDs in old dispatches still make sense.
   --------------------------------------------------------- */
export async function deleteMyAccount(env, user, data = {}) {
  const db = await getDb(env);
  if (str(data.confirm, 20).toUpperCase() !== 'DELETE') throw new ApiError('Type DELETE to confirm.');
  const row = await findUser(db, 'correspondent_id', user.CORRESPONDENT_ID);
  if (row.password_hash && !(await verifyPassword(String(data.password || ''), row.password_hash, row.password_salt))) {
    throw new ApiError('Your password is not right.', 401);
  }
  const id = user.CORRESPONDENT_ID;
  const now = nowIso();
  await db.batch([
    db.prepare(`UPDATE subscriptions SET status = 'CANCELLED', cancelled_at = ?1 WHERE correspondent_id = ?2 AND status != 'CANCELLED'`).bind(now, id),
    db.prepare('DELETE FROM postal_addresses WHERE correspondent_id = ?1').bind(id),
    db.prepare('DELETE FROM archives WHERE correspondent_id = ?1').bind(id),
    db.prepare(`DELETE FROM email_outbox WHERE correspondent_id = ?1 AND status != 'SENT'`).bind(id),
    db.prepare(`UPDATE email_outbox SET to_email = '(deleted)', body_text = '' WHERE correspondent_id = ?1`).bind(id),
    db.prepare('UPDATE dispatches SET address_id = NULL WHERE correspondent_id = ?1').bind(id),
    db.prepare('DELETE FROM auth_tokens WHERE correspondent_id = ?1').bind(id),
    db.prepare(`UPDATE shopee_orders SET buyer_note = NULL WHERE correspondent_id = ?1`).bind(id),
    db.prepare(
      `UPDATE users SET google_sub = NULL, name = 'Deleted correspondent', username = ?1, email = NULL, phone = NULL,
         age = NULL, birth_date = NULL, gender = NULL, hobbies = NULL, occupation = NULL, password_hash = NULL,
         password_salt = NULL, email_verified_at = NULL, status = 'DELETED'
       WHERE correspondent_id = ?2`
    ).bind('deleted-' + id.toLowerCase(), id),
    db.prepare('DELETE FROM sessions WHERE correspondent_id = ?1').bind(id)
  ]);
  return { success: true, message: 'Your account and personal data are deleted. Thank you for writing with us.' };
}

/* ---------------------------------------------------------
   UNSUBSCRIBE (link in every monthly email)
   --------------------------------------------------------- */
export async function unsubscribe(env, token) {
  const db = await getDb(env);
  const correspondentId = await useToken(db, token, 'UNSUBSCRIBE', { reusable: true });
  await db.prepare(
    `UPDATE subscriptions SET status = 'CANCELLED', cancelled_at = ?1 WHERE correspondent_id = ?2 AND status != 'CANCELLED'`
  ).bind(nowIso(), correspondentId).run();
  return { success: true, message: 'You are unsubscribed. No more monthly letters will be sent to you.' };
}
