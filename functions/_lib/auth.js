/*
 * FILE NOTE
 * Careful: handles passwords (PBKDF2-SHA256, 100,000 rounds), Google sign-in and sessions (1 hour). Never log passwords, tokens or ids.
 * Do not lower the hashing rounds. Google sign-in is optional (needs GOOGLE_CLIENT_ID).
 * Password sign-in and sign-up are rate limited (ratelimit.js); the caller passes the hashed visitor IP as ipKey.
 */
/* =========================================================
   NAREHATE POSTAL SERVICE
   functions/_lib/auth.js
   Accounts, passwords, Google sign-in and sessions.
   Same request/response shapes as 04_Auth.gs so the
   existing frontend keeps working.
   ========================================================= */

import { APP, ApiError, getDb, nowIso, str, randomHex, sha256Hex, toHex, safeEqual } from './util.js';
import { checkLimit, clearAttempts, recordAttempt } from './ratelimit.js';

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
    LAST_LOGIN: row.last_login || '',
    EMAIL_VERIFIED: !!row.email_verified_at,
    HAS_PASSWORD: !!row.password_hash
  };
}

export async function findUser(db, column, value) {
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
           gender, hobbies, occupation, password_hash, password_salt, status, joined_at, last_login, email_verified_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 'ACTIVE', ?14, ?14, ?15)`
      ).bind(
        record.correspondent_id, record.google_sub || null, record.name, record.username,
        record.email || null, record.phone || null, record.age ?? null, record.birth_date || null,
        record.gender || null, record.hobbies || null, record.occupation || null,
        record.password_hash || null, record.password_salt || null, record.joined_at,
        record.email_verified_at || null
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

const USERNAME_RULE = /^[a-z0-9_.]{3,24}$/;
const USERNAME_MESSAGE = 'Username must be 3 to 24 characters: lowercase letters, numbers, dots or underscores.';
const GENDERS = ['MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY'];

export async function registerWithGoogle(env, idToken, data = {}) {
  const db = await getDb(env);
  const google = await verifyGoogleIdToken(env, idToken);
  const existing = await findUser(db, 'google_sub', google.sub);
  if (existing) return { success: true, alreadyRegistered: true, user: sanitizeUser(existing) };

  const username = str(data.username, 24).toLowerCase();
  if (!USERNAME_RULE.test(username)) throw new ApiError(USERNAME_MESSAGE);
  const name = str(data.name || google.name, 100);
  if (!name) throw new ApiError('Name is required.');
  const gender = str(data.gender).toUpperCase();

  const record = await insertUser(db, {
    google_sub: google.sub,
    name,
    username,
    email: google.email,
    email_verified_at: google.emailVerified && google.email ? nowIso() : null,
    phone: str(data.phone, 30),
    age: data.age ? Number(data.age) || null : null,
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
export async function registerWithPassword(env, data = {}, ipKey = 'unknown') {
  const db = await getDb(env);
  await checkLimit(db, 'register_ip', ipKey);
  const name = str(data.name, 200);
  const username = str(data.username, 50).toLowerCase();
  const email = str(data.email, 200).toLowerCase();
  const password = String(data.password || '');
  const dob = str(data.dob, 20);
  const gender = str(data.gender, 30).toUpperCase();
  const hobbies = str(data.hobbies, 400);
  const occupation = str(data.occupation, 200);

  if (!name) throw new ApiError('Name is required.');
  if (!username) throw new ApiError('Username is required.');
  if (!email) throw new ApiError('Email is required.');
  if (!password) throw new ApiError('Password is required.');
  if (!dob) throw new ApiError('Date of birth is required.');
  if (!gender) throw new ApiError('Please choose a gender option.');
  if (!USERNAME_RULE.test(username)) throw new ApiError(USERNAME_MESSAGE);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError('Email format is not valid.');
  if (password.length < 8) throw new ApiError('Password must be at least 8 characters.');
  if (password.length > 200) throw new ApiError('Password is too long.');
  if (name.length > 100) throw new ApiError('Name is too long.');
  if (email.length > 150) throw new ApiError('Email is too long.');
  if (hobbies.length > 300) throw new ApiError('Hobbies text is too long.');
  if (occupation.length > 150) throw new ApiError('Occupation text is too long.');
  if (!GENDERS.includes(gender)) throw new ApiError('Gender value is not valid.');

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob);
  if (!match) throw new ApiError('Date of birth format is not valid.');
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const birth = new Date(Date.UTC(year, month - 1, day));
  if (birth.getUTCFullYear() !== year || birth.getUTCMonth() !== month - 1 || birth.getUTCDate() !== day) {
    throw new ApiError('Date of birth is not valid.');
  }
  const today = new Date();
  if (birth > today) throw new ApiError('Date of birth cannot be in the future.');
  let age = today.getUTCFullYear() - year;
  if (today.getUTCMonth() < month - 1 || (today.getUTCMonth() === month - 1 && today.getUTCDate() < day)) age -= 1;
  if (age < 0 || age > 120) throw new ApiError('Date of birth is not valid.');

  if (await findUser(db, 'username', username)) throw new ApiError('That username is already taken.');
  if (await findUser(db, 'email', email)) throw new ApiError('That email is already registered.');

  await recordAttempt(db, 'register_ip', ipKey);
  const salt = randomHex(16);
  const record = await insertUser(db, {
    name, username, email, age, birth_date: dob, gender, hobbies, occupation,
    password_hash: await hashPassword(password, salt),
    password_salt: salt,
    joined_at: nowIso()
  });
  return { success: true, registered: true, authenticated: true, user: sanitizeUser(record) };
}

export async function loginWithPassword(env, identifier, password, ipKey = 'unknown') {
  const db = await getDb(env);
  const credential = str(identifier, 200).toLowerCase();
  if (!credential) throw new ApiError('Username, email or phone number is required.');
  if (!password) throw new ApiError('Password is required.');
  // Brute-force guard: too many tries from one address, or for one account, wait a while.
  await checkLimit(db, 'login_ip', ipKey);
  await checkLimit(db, 'login_id', credential);

  const user =
    (await findUser(db, 'username', credential)) ||
    (await findUser(db, 'email', credential)) ||
    (await findUser(db, 'phone', credential));

  if (!user) {
    await recordAttempt(db, 'login_ip', ipKey);
    return { success: true, authenticated: false, registered: false, needsRegistration: true, user: null };
  }
  if (user.status !== 'ACTIVE') throw new ApiError('This account is not active.', 403);
  if (!(await verifyPassword(String(password), user.password_hash, user.password_salt))) {
    await recordAttempt(db, 'login_ip', ipKey);
    await recordAttempt(db, 'login_id', credential);
    if (!user.password_hash) {
      throw new ApiError('This account signs in with Google, or has no password yet. Use "Forgot password?" to set one.', 401);
    }
    throw new ApiError('Credential or password is not valid.', 401);
  }
  await clearAttempts(db, 'login_id', credential);
  await touchLastLogin(db, user.correspondent_id);
  return { success: true, authenticated: true, registered: true, needsRegistration: false, user: sanitizeUser(user) };
}
