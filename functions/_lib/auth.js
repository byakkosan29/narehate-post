/*
 * FILE NOTE
 * Careful: handles passwords (PBKDF2-SHA256, 100,000 rounds), Google sign-in and sessions (1 hour). Never log passwords, tokens or ids.
 * Do not lower the hashing rounds. Google sign-in is optional (needs GOOGLE_CLIENT_ID).
 */
/* =========================================================
   NAREHATE POSTAL SERVICE
   functions/_lib/auth.js
   Accounts, passwords, Google sign-in and sessions.
   Same request/response shapes as 04_Auth.gs so the
   existing frontend keeps working.
   ========================================================= */

import { spend, forgive } from './limits.js';
import { APP, ApiError, getDb, nowIso, str, randomHex, sha256Hex, toHex, safeEqual } from './util.js';

/* ---------------------------------------------------------
   PASSWORDS
   PBKDF2-SHA256, 100,000 rounds (the Apps Script version
   used a single SHA-256, which is too fast to be safe).
   --------------------------------------------------------- */
const PBKDF2_ROUNDS = 100000;

export async function hashPassword(password, saltHex) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']
  );
  const salt = new Uint8Array(saltHex.match(/.{2}/g).map(h => parseInt(h, 16)));
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ROUNDS }, key, 256
  );
  return 'pbkdf2$' + PBKDF2_ROUNDS + '$' + toHex(bits);
}

export async function verifyPassword(password, storedHash, saltHex) {
  if (!password || !storedHash || !saltHex) return false;
  return safeEqual(await hashPassword(password, saltHex), storedHash);
}

/* ---------------------------------------------------------
   USER RECORDS
   --------------------------------------------------------- */
export function sanitizeUser(row) {
  if (!row) return null;
  return {
    CORRESPONDENT_ID: row.correspondent_id || '',
    GOOGLE_SUB: row.google_sub || '',
    NAME: row.name || '',
    USERNAME: row.username || '',
    EMAIL: row.email || '',
    PHONE: row.phone || '',
    AGE: row.age == null ? '' : String(row.age),
    GENDER: row.gender || '',
    HOBBIES: row.hobbies || '',
    OCCUPATION: row.occupation || '',
    STATUS: row.status || '',
    JOINED_AT: row.joined_at || '',
    LAST_LOGIN: row.last_login || ''
  };
}

async function findUser(db, column, value) {
  const allowed = ['correspondent_id', 'google_sub', 'username', 'email', 'phone'];
  if (!allowed.includes(column) || !value) return null;
  return db.prepare(`SELECT * FROM users WHERE ${column} = ?1 COLLATE NOCASE LIMIT 1`).bind(value).first();
}

async function nextCorrespondentId(db) {
  const row = await db.prepare(
    "SELECT MAX(CAST(SUBSTR(correspondent_id, 7) AS INTEGER)) AS n FROM users WHERE correspondent_id LIKE 'NPS-C-%'"
  ).first();
  const next = (row && row.n ? Number(row.n) : 0) + 1;
  return APP.CORRESPONDENT_PREFIX + String(next).padStart(5, '0');
}

/* Insert a user, retrying the ID if two people sign up at once. */
async function insertUser(db, record) {
  for (let attempt = 0; attempt < 5; attempt++) {
    record.correspondent_id = await nextCorrespondentId(db);
    try {
      await db.prepare(
        `INSERT INTO users (correspondent_id, google_sub, name, username, email, phone, age, birth_date,
           gender, hobbies, occupation, password_hash, password_salt, status, joined_at, last_login)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 'ACTIVE', ?14, ?14)`
      ).bind(
        record.correspondent_id, record.google_sub || null, record.name, record.username,
        record.email || null, record.phone || null, record.age ?? null, record.birth_date || null,
        record.gender || null, record.hobbies || null, record.occupation || null,
        record.password_hash || null, record.password_salt || null, record.joined_at
      ).run();
      record.status = 'ACTIVE';
      record.last_login = record.joined_at;
      return record;
    } catch (error) {
      const message = String(error && error.message || '');
      if (message.includes('users.username')) throw new ApiError('That username is already taken.');
      if (message.includes('users.email')) throw new ApiError('That email is already registered.');
      if (message.includes('users.google_sub')) throw new ApiError('This Google account is already registered.');
      if (!message.includes('UNIQUE')) throw error;
      // correspondent_id clash: try the next number
    }
  }
  throw new ApiError('Could not create the account. Please try again.', 500);
}

async function touchLastLogin(db, correspondentId) {
  await db.prepare('UPDATE users SET last_login = ?1 WHERE correspondent_id = ?2')
    .bind(nowIso(), correspondentId).run();
}

/* ---------------------------------------------------------
   SESSIONS (stored in D1; the browser keeps the raw token)
   --------------------------------------------------------- */
export async function createSession(db, correspondentId) {
  const token = randomHex(32);
  const now = Date.now();
  const expiresAt = now + APP.SESSION_TTL_SECONDS * 1000;
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires_at < ?1').bind(now),
    db.prepare('INSERT INTO sessions (token_hash, correspondent_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)')
      .bind(await sha256Hex(token), correspondentId, now, expiresAt)
  ]);
  return { sessionToken: token, expiresAt };
}

export async function attachSession(db, result) {
  if (!result || !result.success || !result.user || !result.user.CORRESPONDENT_ID) return result;
  return { ...result, ...(await createSession(db, result.user.CORRESPONDENT_ID)) };
}

export async function validateSession(env, sessionToken) {
  const token = str(sessionToken, 200);
  if (!token) return { success: false, authenticated: false, error: 'Session token is required.' };
  const db = await getDb(env);
  const tokenHash = await sha256Hex(token);
  const session = await db.prepare('SELECT * FROM sessions WHERE token_hash = ?1').bind(tokenHash).first();
  if (!session || Date.now() >= Number(session.expires_at)) {
    if (session) await db.prepare('DELETE FROM sessions WHERE token_hash = ?1').bind(tokenHash).run();
    return { success: false, authenticated: false, expired: true, error: 'Session expired.' };
  }
  const user = await findUser(db, 'correspondent_id', session.correspondent_id);
  if (!user || user.status !== 'ACTIVE') {
    await db.prepare('DELETE FROM sessions WHERE token_hash = ?1').bind(tokenHash).run();
    return { success: false, authenticated: false, expired: true, error: 'Correspondent no longer exists.' };
  }
  return { success: true, authenticated: true, expired: false, expiresAt: Number(session.expires_at), user: sanitizeUser(user) };
}

/* Use inside actions that need a signed-in correspondent. */
export async function requireUser(env, payload) {
  const session = await validateSession(env, payload.sessionToken);
  if (!session.success) throw new ApiError(session.error || 'Please sign in again.', 401);
  return session.user;
}

export async function destroySession(env, sessionToken) {
  const token = str(sessionToken, 200);
  if (token) {
    const db = await getDb(env);
    await db.prepare('DELETE FROM sessions WHERE token_hash = ?1').bind(await sha256Hex(token)).run();
  }
  return { success: true };
}

/* ---------------------------------------------------------
   GOOGLE SIGN-IN
   --------------------------------------------------------- */
async function verifyGoogleIdToken(env, idToken) {
  if (!idToken) throw new ApiError('Google ID token is missing.');
  const clientId = env.GOOGLE_CLIENT_ID;
  if (!clientId) throw new ApiError('Google sign-in is not set up yet (GOOGLE_CLIENT_ID).', 503);

  const response = await fetch(
    'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken)
  );
  if (!response.ok) throw new ApiError('Google ID token is not valid.', 401);
  const payload = await response.json();

  if (!['https://accounts.google.com', 'accounts.google.com'].includes(String(payload.iss || ''))) {
    throw new ApiError('Google token issuer is not valid.', 401);
  }
  if (String(payload.aud || '') !== clientId) throw new ApiError('Google token audience does not match.', 401);
  if (!Number(payload.exp) || Number(payload.exp) <= Math.floor(Date.now() / 1000)) {
    throw new ApiError('Google ID token has expired.', 401);
  }
  const sub = str(payload.sub);
  if (!sub) throw new ApiError('Google subject ID is missing.', 401);
  return {
    sub,
    email: str(payload.email).toLowerCase() || null,
    emailVerified: payload.email_verified === 'true' || payload.email_verified === true,
    name: str(payload.name) || null,
    picture: str(payload.picture) || null
  };
}

export async function googleIdentity(env, idToken) {
  const db = await getDb(env);
  const google = await verifyGoogleIdToken(env, idToken);
  const user = await findUser(db, 'google_sub', google.sub);
  if (user) await touchLastLogin(db, user.correspondent_id);
  return {
    success: true,
    authenticated: true,
    registered: !!user,
    google: { sub: google.sub, email: google.email, name: google.name, picture: google.picture },
    user: sanitizeUser(user)
  };
}

export const USERNAME_RULE = /^[a-z0-9_.]{3,24}$/;
export const USERNAME_MESSAGE = 'Username must be 3 to 24 characters: lowercase letters, numbers, dots or underscores.';
const GENDERS = ['MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY'];

export async function registerWithGoogle(env, idToken, data = {}) {
  const db = await getDb(env);
  const google = await verifyGoogleIdToken(env, idToken);
  const existing = await findUser(db, 'google_sub', google.sub);
  if (existing) return { success: true, alreadyRegistered: true, user: sanitizeUser(existing) };

  let username = str(data.username, 24).toLowerCase();
  if (username && !USERNAME_RULE.test(username)) throw new ApiError(USERNAME_MESSAGE);
  if (username && await findUser(db, 'username', username)) throw new ApiError('That username is already taken.');
  const dob = str(data.dob, 20);
  const age = ageCheck(dob);
  if (!username) username = await freeUsername(db, google.email || 'reader');
  const name = str(data.name || google.name, 100);
  if (!name) throw new ApiError('Name is required.');
  const gender = str(data.gender).toUpperCase();

  const record = await insertUser(db, {
    google_sub: google.sub,
    name,
    username,
    email: google.email,
    phone: str(data.phone, 30),
    age, birth_date: dob,
    gender: GENDERS.includes(gender) ? gender : null,
    hobbies: str(data.hobbies, 300),
    occupation: str(data.occupation, 150),
    joined_at: nowIso()
  });
  return { success: true, alreadyRegistered: false, user: sanitizeUser(record) };
}

/* ---------------------------------------------------------
   USERNAME / EMAIL + PASSWORD
   --------------------------------------------------------- */
// <Start> SIMPLE DOOR: name, email, password and birthday (13+). Everything else is optional.
export const MIN_AGE = 13;
export function ageCheck(dob) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob || '');
  if (!match) throw new ApiError('Please give your date of birth.');
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const birth = new Date(Date.UTC(year, month - 1, day));
  if (birth.getUTCFullYear() !== year || birth.getUTCMonth() !== month - 1 || birth.getUTCDate() !== day) throw new ApiError('Date of birth is not valid.');
  const today = new Date();
  if (birth > today) throw new ApiError('Date of birth cannot be in the future.');
  let age = today.getUTCFullYear() - year;
  if (today.getUTCMonth() < month - 1 || (today.getUTCMonth() === month - 1 && today.getUTCDate() < day)) age -= 1;
  if (age > 120) throw new ApiError('Date of birth is not valid.');
  if (age < MIN_AGE) throw new ApiError('The Central Office can only register correspondents aged ' + MIN_AGE + ' or older. We hope to see you when you are.', 403);
  return age;
}
// A free username made from the email (alice@… → alice, alice2, …)
async function freeUsername(db, email) {
  let base = String(email.split('@')[0] || 'reader').toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, 18);
  if (base.length < 3) base = (base + 'reader').slice(0, 8);
  for (let i = 0; i < 50; i++) {
    const candidate = i ? base + (i + 1) : base;
    if (!(await findUser(db, 'username', candidate))) return candidate;
  }
  return base + randomHex(3);
}

export async function registerWithPassword(env, data = {}) {
  const db = await getDb(env);
  const name = str(data.name, 200);
  let username = str(data.username, 50).toLowerCase();
  const email = str(data.email, 200).toLowerCase();
  const password = String(data.password || '');
  const dob = str(data.dob, 20);
  const gender = str(data.gender, 30).toUpperCase();
  const hobbies = str(data.hobbies, 400);
  const occupation = str(data.occupation, 200);

  if (!name) throw new ApiError('Name is required.');
  if (!email) throw new ApiError('Email is required.');
  if (!password) throw new ApiError('Password is required.');
  if (username && !USERNAME_RULE.test(username)) throw new ApiError(USERNAME_MESSAGE);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError('Email format is not valid.');
  if (password.length < 8) throw new ApiError('Password must be at least 8 characters.');
  if (password.length > 200) throw new ApiError('Password is too long.');
  if (name.length > 100) throw new ApiError('Name is too long.');
  if (email.length > 150) throw new ApiError('Email is too long.');
  if (hobbies.length > 300) throw new ApiError('Hobbies text is too long.');
  if (occupation.length > 150) throw new ApiError('Occupation text is too long.');
  if (gender && !GENDERS.includes(gender)) throw new ApiError('Gender value is not valid.');
  const age = ageCheck(dob);

  if (await findUser(db, 'email', email)) throw new ApiError('That email is already registered.');
  if (username && await findUser(db, 'username', username)) throw new ApiError('That username is already taken.');
  if (!username) username = await freeUsername(db, email);

  const salt = randomHex(16);
  const record = await insertUser(db, {
    name, username, email, age, birth_date: dob, gender: gender || null, hobbies, occupation,
    password_hash: await hashPassword(password, salt),
    password_salt: salt,
    joined_at: nowIso()
  });
  return { success: true, registered: true, authenticated: true, user: sanitizeUser(record) };
}
// <Finish> SIMPLE DOOR

export async function loginWithPassword(env, identifier, password, ip = 'local') {
  const db = await getDb(env);
  const credential = str(identifier, 200).toLowerCase();
  if (!credential) throw new ApiError('Username, email or phone number is required.');
  if (!password) throw new ApiError('Password is required.');
  if (String(password).length > 200) throw new ApiError('Credential or password is not valid.', 401);

  // Carriers share one address among many phones, so the address limit is generous
  // and the tight limit is per account from one address.
  const mine = 'login:' + credential + '|' + ip;
  await spend(env, 'login-ip:' + ip, 60);
  await spend(env, mine, 8);
  await spend(env, 'login-id:' + credential, 60);

  // A phone number is not unique and may equal somebody else's username, so try every match.
  const found = [];
  for (const column of ['username', 'email', 'phone']) {
    const row = await findUser(db, column, credential);
    if (row && !found.some((other) => other.correspondent_id === row.correspondent_id)) found.push(row);
  }
  if (!found.length) {
    return { success: true, authenticated: false, registered: false, needsRegistration: true, user: null };
  }
  let user = null;
  for (const row of found) {
    if (await verifyPassword(String(password), row.password_hash, row.password_salt)) { user = row; break; }
  }
  if (!user) throw new ApiError('Credential or password is not valid.', 401);
  if (user.status !== 'ACTIVE') throw new ApiError('This account is not active.', 403);
  await forgive(env, mine);
  await touchLastLogin(db, user.correspondent_id);
  return { success: true, authenticated: true, registered: true, needsRegistration: false, user: sanitizeUser(user) };
}
