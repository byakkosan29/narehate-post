/* =========================================================
   NAREHATE POSTAL SERVICE
   functions/_lib/studio.js
   Site settings (one place for prices, issue day, Shopee links,
   welcome letter and page text) and reader self-service (details,
   email, password, data copy, account deletion).
   Settings live in the existing `config` table.
   ========================================================= */

import { ApiError, getDb, nowIso, str, newId, randomHex, sha256Hex, safeLink } from './util.js';
import { spend, forgive } from './limits.js';
import { hashPassword, verifyPassword, USERNAME_RULE, USERNAME_MESSAGE, ageCheck } from './auth.js';

/* ---------------------------------------------------------
   SETTINGS
   `pub` keys are readable by anyone; the rest only by the Staff Room.
   --------------------------------------------------------- */
export const SETTINGS = {
  price_monthly:   { label: 'Monthly subscription price', def: '', pub: true },
  price_single:    { label: 'Single issue price', def: '', pub: true },
  issue_day:       { label: 'Issue day of the month (1-28)', def: '15', pub: true },
  signups_open:    { label: 'New sign-ups', def: '1', pub: true },
  welcome_letter_id: { label: 'Welcome letter (letter id)', def: '', pub: false },
  // <Start> SHOPEE: where readers buy; the site keeps no bank details or postal addresses
  price_bundle3:   { label: '3-month bundle price', def: '', pub: true },
  price_bundle6:   { label: '6-month bundle price', def: '', pub: true },
  price_bundle12:  { label: '12-month bundle price', def: '', pub: true },
  shopee_single:   { label: 'Shopee link: one issue', def: '', pub: true },
  shopee_monthly:  { label: 'Shopee link: monthly', def: '', pub: true },
  shopee_bundle3:  { label: 'Shopee link: 3 months', def: '', pub: true },
  shopee_bundle6:  { label: 'Shopee link: 6 months', def: '', pub: true },
  shopee_bundle12: { label: 'Shopee link: 12 months', def: '', pub: true },
  unlock_days:     { label: 'Open the digital copy this many days after shipping', def: '14', pub: false },
  clerk_name:      { label: 'Name of the clerk who greets new readers', def: 'The clerk', pub: true },
  // <Finish> SHOPEE
  // <Start> ROOM WORDS + SWITCHES (front page rooms, edited in Staff Room > Front page)
  text_notice_head:  { label: 'Notice Board heading', def: '', pub: true },
  map_open:          { label: 'Map Room is open (1) or opening soon (0)', def: '0', pub: true },
  text_map_head:     { label: 'Map Room heading', def: '', pub: true },
  text_map_intro:    { label: 'Map Room introduction', def: '', pub: true },
  text_map_soon:     { label: 'Map Room "opening soon" line', def: '', pub: true },
  text_map_empty:    { label: 'Map Room when no place has been pinned yet', def: '', pub: true },
  text_archives_head:  { label: 'Archives heading', def: '', pub: true },
  text_archives_intro: { label: 'Archives introduction', def: '', pub: true },
  text_archives_empty: { label: 'Archives when nothing is shelved', def: '', pub: true },
  museum_open:       { label: 'Museum is open (1) or opening soon (0)', def: '0', pub: true },
  text_museum_head:  { label: 'Museum heading', def: '', pub: true },
  text_museum_intro: { label: 'Museum introduction', def: '', pub: true },
  text_museum_soon:  { label: 'Museum "opening soon" line', def: '', pub: true },
  text_museum_empty: { label: 'Museum when no object has reached the reader', def: '', pub: true },
  text_dispatch_head:  { label: 'Central Dispatch heading', def: '', pub: true },
  text_dispatch_intro: { label: 'Central Dispatch introduction', def: '', pub: true },
  text_dispatch_note:  { label: 'Central Dispatch line under the cards', def: '', pub: true },
  // <Finish> ROOM WORDS + SWITCHES
  text_lobby_intro:  { label: 'Lobby greeting line', def: '', pub: true },
  text_notice_intro: { label: 'Notice Board introduction', def: '', pub: true },
  text_teller_intro: { label: 'Teller introduction', def: '', pub: true },
  text_signin_hint:  { label: 'Sign-in wording', def: '', pub: true }
};

export async function readSettingsPublicSafe(env) { return readSettings(env); }
async function readSettings(env) {
  const db = await getDb(env);
  const { results } = await db.prepare('SELECT key, value FROM config').all();
  const stored = Object.fromEntries(results.map(r => [r.key, r.value]));
  const out = {};
  for (const [key, meta] of Object.entries(SETTINGS)) out[key] = stored[key] != null ? String(stored[key]) : meta.def;
  return out;
}

/* The next issue date: this month's issue day if still ahead, else next month's. */
// The shop runs on Jakarta time (UTC+7, no daylight saving), so "today" turns over at its midnight.
export function nextIssueDate(day, from = new Date(Date.now() + 7 * 3600e3)) {
  const d = Math.min(28, Math.max(1, parseInt(day, 10) || 15));
  let year = from.getUTCFullYear(), month = from.getUTCMonth();
  let date = new Date(Date.UTC(year, month, d));
  const todayStart = Date.UTC(year, month, from.getUTCDate());
  if (date.getTime() < todayStart) date = new Date(Date.UTC(year, month + 1, d));
  return date.toISOString().slice(0, 10);
}

export async function getPublicSettings(env) {
  const all = await readSettings(env);
  const settings = {};
  for (const [key, meta] of Object.entries(SETTINGS)) if (meta.pub) settings[key] = all[key];
  return { success: true, settings, nextIssueDate: nextIssueDate(all.issue_day) };
}

export async function signupsOpen(env) {
  return (await readSettings(env)).signups_open !== '0';
}

export async function adminGetSettings(env) {
  const all = await readSettings(env);
  const fields = Object.entries(SETTINGS).map(([key, meta]) => ({ key, label: meta.label, value: all[key] }));
  return { success: true, fields, nextIssueDate: nextIssueDate(all.issue_day) };
}

export async function adminSaveSettings(env, values = {}) {
  const db = await getDb(env);
  const statements = [];
  for (const [key, meta] of Object.entries(SETTINGS)) {
    if (!(key in values)) continue;
    let value = String(values[key] ?? '').trim().slice(0, 600);
    if (key === 'issue_day') {
      const n = parseInt(value, 10);
      if (!(n >= 1 && n <= 28)) throw new ApiError('Issue day must be between 1 and 28.');
      value = String(n);
    }
    if (key.startsWith('shopee_') && value) value = safeLink(value, meta.label);
    if (key === 'signups_open' || key === 'map_open' || key === 'museum_open') value = value === '1' ? '1' : '0';
    if (key === 'signups_open') value = String(values[key]).trim() === '0' ? '0' : '1';
    statements.push(db.prepare(
      `INSERT INTO config (key, value, description) VALUES (?1, ?2, ?3)
       ON CONFLICT(key) DO UPDATE SET value = ?2`
    ).bind(key, value, meta.label));
  }
  if (statements.length) await db.batch(statements);
  return adminGetSettings(env);
}

/* ---------------------------------------------------------
   WELCOME LETTER
   Granted once to every reader who opens My Mail.
   --------------------------------------------------------- */
export async function grantWelcomeLetter(env, correspondentId) {
  const db = await getDb(env);
  const id = (await readSettings(env)).welcome_letter_id;
  if (!id) return;
  const letter = await db.prepare("SELECT * FROM letters WHERE letter_id = ?1 AND status = 'PUBLISHED'").bind(id).first();
  if (!letter) return;
  await db.prepare(
    `INSERT OR IGNORE INTO archives (archive_id, correspondent_id, issue_id, letter_id, type, title, date, created_at, unlocked_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)`
  ).bind(newId('ARC'), correspondentId, letter.issue_id, letter.letter_id, letter.type, letter.title,
    nowIso().slice(0, 10), nowIso()).run();
}

/* A short code for each reader, shown to staff: NPS-C-00012 -> NRH-00012 */
export function paymentReference(correspondentId) {
  return 'NRH-' + String(correspondentId || '').replace(/^NPS-C-/, '');
}

/* ---------------------------------------------------------
   READER SELF-SERVICE
   --------------------------------------------------------- */
// <Start> MY DETAILS: everything optional except name and username; birthday can be added later (13+)
const GENDER_VALUES = ['MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY'];
export async function getMyProfile(env, user) {
  const db = await getDb(env);
  const row = await db.prepare('SELECT name, username, email, phone, notes, birth_date, gender, hobbies, occupation, shopee_username FROM users WHERE correspondent_id = ?1').bind(user.CORRESPONDENT_ID).first();
  return { success: true, profile: row };
}

export async function saveMyProfile(env, user, input = {}) {
  const db = await getDb(env);
  const name = str(input.name, 100);
  const username = str(input.username, 50).toLowerCase();
  const phone = str(input.phone, 40);
  const notes = str(input.notes, 500);
  const gender = str(input.gender, 30).toUpperCase();
  const hobbies = str(input.hobbies, 300);
  const occupation = str(input.occupation, 150);
  const shopee = str(input.shopee_username, 60);
  const dob = str(input.birth_date, 20);
  if (!name) throw new ApiError('Name is required.');
  if (!USERNAME_RULE.test(username)) throw new ApiError(USERNAME_MESSAGE);
  if (phone && !/^[0-9+()\-\s.]{6,40}$/.test(phone)) throw new ApiError('Phone number is not valid.');
  if (gender && !GENDER_VALUES.includes(gender)) throw new ApiError('Gender value is not valid.');
  const taken = await db.prepare('SELECT correspondent_id FROM users WHERE username = ?1 COLLATE NOCASE AND correspondent_id != ?2')
    .bind(username, user.CORRESPONDENT_ID).first();
  if (taken) throw new ApiError('That username is already taken.');
  const current = await db.prepare('SELECT birth_date FROM users WHERE correspondent_id = ?1').bind(user.CORRESPONDENT_ID).first() || {};
  let birth = current.birth_date || null, age = null;
  if (dob && dob !== current.birth_date) { age = ageCheck(dob); birth = dob; }
  await db.prepare('UPDATE users SET name=?1, username=?2, phone=?3, notes=?4, gender=?5, hobbies=?6, occupation=?7, shopee_username=?8, birth_date=?9, age=COALESCE(?10, age) WHERE correspondent_id=?11')
    .bind(name, username, phone || null, notes || null, gender || null, hobbies || null, occupation || null, shopee || null, birth, age, user.CORRESPONDENT_ID).run();
  return getMyProfile(env, user);
}
// <Finish> MY DETAILS

async function requireCurrentPassword(env, db, user, password) {
  const row = await db.prepare('SELECT password_hash, password_salt FROM users WHERE correspondent_id = ?1').bind(user.CORRESPONDENT_ID).first();
  if (!row || !row.password_hash) throw new ApiError('This account signs in with Google and has no password to change.');
  const bucket = 'password:' + user.CORRESPONDENT_ID;
  await spend(env, bucket, 8);
  if (!(await verifyPassword(String(password || ''), row.password_hash, row.password_salt))) {
    throw new ApiError('Your current password is not right.', 403);
  }
  await forgive(env, bucket);
}

export async function changeMyPassword(env, user, input = {}) {
  const db = await getDb(env);
  const next = String(input.newPassword || '');
  if (next.length < 8) throw new ApiError('New password must be at least 8 characters.');
  if (next.length > 200) throw new ApiError('New password is too long.');
  await requireCurrentPassword(env, db, user, input.currentPassword);
  const salt = randomHex(16);
  await db.batch([
    db.prepare('UPDATE users SET password_hash=?1, password_salt=?2 WHERE correspondent_id=?3')
      .bind(await hashPassword(next, salt), salt, user.CORRESPONDENT_ID),
    // every other device has to sign in again
    db.prepare('DELETE FROM sessions WHERE correspondent_id = ?1 AND token_hash != ?2')
      .bind(user.CORRESPONDENT_ID, await sha256Hex(str(input.sessionToken, 200)))
  ]);
  return { success: true };
}

export async function changeMyEmail(env, user, input = {}) {
  const db = await getDb(env);
  const email = str(input.email, 150).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError('Email format is not valid.');
  await requireCurrentPassword(env, db, user, input.currentPassword);
  const taken = await db.prepare('SELECT correspondent_id FROM users WHERE email = ?1 COLLATE NOCASE AND correspondent_id != ?2')
    .bind(email, user.CORRESPONDENT_ID).first();
  if (taken) throw new ApiError('That email is already registered.');
  await db.prepare('UPDATE users SET email=?1 WHERE correspondent_id=?2').bind(email, user.CORRESPONDENT_ID).run();
  return getMyProfile(env, user);
}

/* ---------------------------------------------------------
   THE READER'S OWN DATA: take a copy, or close the account
   --------------------------------------------------------- */
export async function exportMyData(env, user) {
  const db = await getDb(env);
  const id = user.CORRESPONDENT_ID;
  const all = async (sql) => (await db.prepare(sql).bind(id).all()).results;
  return {
    success: true,
    exportedAt: nowIso(),
    profile: (await getMyProfile(env, user)).profile,
    postalAddresses: await all('SELECT postal_name, address, city, province, postal_code, country FROM postal_addresses WHERE correspondent_id = ?1'),
    subscriptions: await all('SELECT plan, status, paid_until, started_at, cancelled_at, created_at FROM subscriptions WHERE correspondent_id = ?1'),
    orders: await all('SELECT shopee_order, product, status, from_month, to_month, created_at FROM orders WHERE correspondent_id = ?1'),
    letters: await all('SELECT title, date, read_at FROM archives WHERE correspondent_id = ?1'),
    parcels: await all('SELECT status, prepared_at, dispatched_at, delivered_at, tracking_code FROM dispatches WHERE correspondent_id = ?1')
  };
}

export async function deleteMyAccount(env, user, input = {}) {
  const db = await getDb(env);
  const id = user.CORRESPONDENT_ID;
  if (str(input.confirm, 10) !== 'DELETE') throw new ApiError('Type DELETE to confirm.');
  const row = await db.prepare('SELECT password_hash, is_staff FROM users WHERE correspondent_id = ?1').bind(id).first();
  if (row && row.password_hash) await requireCurrentPassword(env, db, user, input.currentPassword);
  if (row && Number(row.is_staff) === 1) await keepOneStaff(db, id);
  const mine = (sql) => db.prepare(sql).bind(id);
  await db.batch([
    // The order number stays, without a name, so it cannot be claimed a second time.
    mine("UPDATE orders SET correspondent_id = 'DELETED', note = NULL WHERE correspondent_id = ?1"),
    mine('DELETE FROM sessions WHERE correspondent_id = ?1'),
    mine('DELETE FROM archives WHERE correspondent_id = ?1'),
    mine('DELETE FROM dispatches WHERE correspondent_id = ?1'),
    mine('DELETE FROM email_outbox WHERE correspondent_id = ?1'),
    mine('DELETE FROM subscriptions WHERE correspondent_id = ?1'),
    mine('DELETE FROM postal_addresses WHERE correspondent_id = ?1'),
    mine('DELETE FROM users WHERE correspondent_id = ?1')
  ]);
  return { success: true };
}

/* A reader who forgot their password: staff make a temporary one and pass it on (over Shopee chat). It is shown once. */
export async function adminResetPassword(env, correspondentId) {
  const db = await getDb(env);
  const id = str(correspondentId, 40);
  if (!(await db.prepare('SELECT 1 AS n FROM users WHERE correspondent_id = ?1').bind(id).first())) throw new ApiError('Correspondent not found.', 404);
  // No look-alike characters (0/o, 1/l/i), so it survives being read off a phone.
  const letters = 'abcdefghjkmnpqrstuvwxyz23456789';
  const temporary = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => letters[b % letters.length]).join('');
  const salt = randomHex(16);
  await db.batch([
    db.prepare('UPDATE users SET password_hash = ?1, password_salt = ?2 WHERE correspondent_id = ?3').bind(await hashPassword(temporary, salt), salt, id),
    db.prepare('DELETE FROM sessions WHERE correspondent_id = ?1').bind(id)
  ]);
  return { success: true, temporaryPassword: temporary };
}

async function keepOneStaff(db, leavingId) {
  const others = await db.prepare("SELECT COUNT(*) AS n FROM users WHERE is_staff = 1 AND status = 'ACTIVE' AND correspondent_id != ?1").bind(leavingId).first();
  if (!Number(others && others.n)) throw new ApiError('At least one active staff account must remain.');
}

/* ---------------------------------------------------------
   STAFF ROOM: correspondents in detail
   --------------------------------------------------------- */
export async function adminGetUser(env, correspondentId) {
  const db = await getDb(env);
  const id = str(correspondentId, 40);
  const user = await db.prepare(
    'SELECT correspondent_id, name, username, email, phone, notes, status, is_staff, joined_at, last_login, birth_date, gender, hobbies, occupation, shopee_username FROM users WHERE correspondent_id = ?1'
  ).bind(id).first();
  if (!user) throw new ApiError('Correspondent not found.', 404);
  // <Start> SHOPEE: the reader's orders, newest first
  const orders = (await db.prepare('SELECT order_id, shopee_order, product, status, from_month, to_month, note, created_at FROM orders WHERE correspondent_id = ?1 ORDER BY created_at DESC LIMIT 50').bind(id).all()).results;
  // <Finish> SHOPEE
  const address = await db.prepare('SELECT * FROM postal_addresses WHERE correspondent_id = ?1 AND is_default = 1 LIMIT 1').bind(id).first();
  const subscriptions = (await db.prepare('SELECT * FROM subscriptions WHERE correspondent_id = ?1 ORDER BY created_at DESC').bind(id).all()).results;
  const mail = (await db.prepare('SELECT COUNT(*) AS n FROM archives WHERE correspondent_id = ?1').bind(id).first()).n;
  return { success: true, user, address: address || null, subscriptions, orders, mailCount: mail, reference: paymentReference(id) };
}

export async function adminSaveUser(env, input = {}) {
  const db = await getDb(env);
  const id = str(input.correspondent_id, 40);
  const name = str(input.name, 100);
  const email = str(input.email, 150).toLowerCase();
  const status = str(input.status, 20).toUpperCase() || 'ACTIVE';
  if (!id || !name) throw new ApiError('Name is required.');
  if (!['ACTIVE', 'DISABLED'].includes(status)) throw new ApiError('Unknown status.');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError('Email format is not valid.');
  if (email) {
    const taken = await db.prepare('SELECT correspondent_id FROM users WHERE email = ?1 COLLATE NOCASE AND correspondent_id != ?2').bind(email, id).first();
    if (taken) throw new ApiError('That email belongs to another correspondent.');
  }
  const before = await db.prepare('SELECT is_staff FROM users WHERE correspondent_id = ?1').bind(id).first();
  if (!before) throw new ApiError('Correspondent not found.', 404);
  if (status === 'DISABLED' && Number(before.is_staff) === 1) await keepOneStaff(db, id);
  if (status === 'DISABLED') await db.prepare('DELETE FROM sessions WHERE correspondent_id = ?1').bind(id).run();
  await db.prepare('UPDATE users SET name=?1, email=?2, phone=?3, notes=?4, status=?5 WHERE correspondent_id=?6')
    .bind(name, email || null, str(input.phone, 40) || null, str(input.notes, 500) || null, status, id).run();
  if (input.shopee_username !== undefined) { // <Start>/<Finish> SHOPEE
    await db.prepare('UPDATE users SET shopee_username = ?1 WHERE correspondent_id = ?2').bind(str(input.shopee_username, 60) || null, id).run();
  }
  if (input.is_staff !== undefined) {
    const want = input.is_staff === true || input.is_staff === 1 || input.is_staff === '1' ? 1 : 0;
    // never leave the Staff Room with nobody inside
    if (!want) await keepOneStaff(db, id);
    await db.prepare('UPDATE users SET is_staff = ?1 WHERE correspondent_id = ?2').bind(want, id).run();
  }
  const a = input.address;
  if (a && (a.address || a.city || a.postal_name)) {
    const now = nowIso();
    const existing = await db.prepare('SELECT address_id FROM postal_addresses WHERE correspondent_id = ?1 AND is_default = 1 LIMIT 1').bind(id).first();
    const vals = [str(a.postal_name, 120), str(a.address, 300), str(a.city, 100), str(a.province, 100), str(a.postal_code, 20), str(a.country, 80) || 'Indonesia'];
    if (existing) {
      await db.prepare('UPDATE postal_addresses SET postal_name=?1, address=?2, city=?3, province=?4, postal_code=?5, country=?6, updated_at=?7 WHERE address_id=?8')
        .bind(...vals, now, existing.address_id).run();
    } else {
      await db.prepare(
        `INSERT INTO postal_addresses (address_id, correspondent_id, postal_name, address, city, province, postal_code, country, is_default, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1, ?9, ?9)`
      ).bind(newId('ADR'), id, ...vals, now).run();
    }
  }
  return adminGetUser(env, id);
}

/* <Start> STAFF ACCOUNTS: the Staff Room opens for readers flagged is_staff (no secret needed) */
export async function isStaffUser(env, correspondentId) {
  const db = await getDb(env);
  const row = await db.prepare("SELECT is_staff FROM users WHERE correspondent_id = ?1 AND status = 'ACTIVE'").bind(str(correspondentId, 40)).first();
  return !!(row && Number(row.is_staff) === 1);
}
async function staffExists(db) {
  const row = await db.prepare('SELECT 1 AS x FROM users WHERE is_staff = 1 LIMIT 1').first();
  return !!row;
}
export async function staffStatus(env, user) {
  const db = await getDb(env);
  const isStaff = await isStaffUser(env, user.CORRESPONDENT_ID);
  return { success: true, isStaff, canClaim: !isStaff && !(await staffExists(db)) };
}
/* Only works while nobody is staff yet, and only with the owner key (checked in the router).
   One atomic statement, so two claims cannot both win. */
export async function staffClaim(env, user) {
  const db = await getDb(env);
  const res = await db.prepare('UPDATE users SET is_staff = 1 WHERE correspondent_id = ?1 AND NOT EXISTS (SELECT 1 FROM users WHERE is_staff = 1)')
    .bind(user.CORRESPONDENT_ID).run();
  if (!res.meta || !res.meta.changes) throw new ApiError('The Staff Room already has staff. Ask them to add you.', 403);
  return { success: true, isStaff: true, canClaim: false };
}
/* <Finish> STAFF ACCOUNTS */

/* <Start> IMAGES: small covers kept in the database (no extra service). Staff upload; anyone can view. */
const IMAGE_TYPES = { 'image/png': [0x89, 0x50, 0x4e, 0x47], 'image/jpeg': [0xff, 0xd8, 0xff], 'image/webp': [0x52, 0x49, 0x46, 0x46] };
const IMAGE_MAX_BASE64 = 900000; // about 650 KB of picture

export async function adminImageUpload(env, input = {}) {
  const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(input.dataUrl || ''));
  if (!m) throw new ApiError('Choose a PNG, JPEG or WebP picture.');
  const mime = m[1], b64 = m[2];
  if (b64.length > IMAGE_MAX_BASE64) throw new ApiError('That picture is too large. Use one under about 650 KB.');
  let head;
  try { head = Array.from(atob(b64.slice(0, 16)), (c) => c.charCodeAt(0)); } catch (e) { throw new ApiError('That picture could not be read.'); }
  if (!IMAGE_TYPES[mime].every((byte, i) => head[i] === byte)) throw new ApiError('That file is not really a ' + mime.split('/')[1].toUpperCase() + ' picture.');
  const db = await getDb(env);
  const id = newId('IMG');
  await db.prepare('INSERT INTO images (image_id, mime, data, created_at) VALUES (?1, ?2, ?3, ?4)').bind(id, mime, b64, nowIso()).run();
  return { success: true, imageId: id, url: '/api/image?id=' + id };
}

export async function imageResponse(env, id) {
  const db = await getDb(env);
  const row = await db.prepare('SELECT mime, data FROM images WHERE image_id = ?1').bind(str(id, 60)).first();
  if (!row) return new Response('Not found', { status: 404 });
  const bin = atob(row.data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Response(bytes, { headers: { 'Content-Type': row.mime, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" } });
}
/* <Finish> IMAGES */
