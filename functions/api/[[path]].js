/*
 * FILE NOTE
 * Careful: three groups of actions. PUBLIC (status, config, time, version, notices), MEMBER (need a sessionToken) and ADMIN (need the ADMIN_TOKEN secret,
 * 16+ characters, sent as the X-Admin-Token header). A new action goes in exactly one group. Never put an admin action in the public group.
 * Version note: /api/status also creates the tables on first run. This is the newest Narehate code; the older sibling repo narehate was synced from this file on 2026-12-19.
 */
/* =========================================================
   NAREHATE POSTAL SERVICE
   functions/api/[[path]].js
   The API. Replaces both _worker.js (the old Cloudflare
   proxy) and doPost/doGet in 01_Code.gs.

   GET  /api/status | /api/config | /api/time | /api/version
   POST /api   body: { action: "...", ...data }
   ========================================================= */

import { APP, ApiError, json, safeEqual } from '../_lib/util.js';
import { clientIp, spend } from '../_lib/limits.js';
import {
  attachSession, destroySession, googleIdentity, loginWithPassword,
  registerWithGoogle, registerWithPassword, requireUser, validateSession
} from '../_lib/auth.js';
import { getDb } from '../_lib/util.js';
import * as post from '../_lib/correspondence.js';
import * as cms from '../_lib/cms.js';
import * as studio from '../_lib/studio.js';
import * as orders from '../_lib/orders.js';
import * as rooms from '../_lib/rooms.js';

/* ---------------------------------------------------------
   PUBLIC ACTIONS (no sign-in)
   --------------------------------------------------------- */
function publicConfig(env) {
  return {
    success: true,
    appName: APP.NAME,
    appVersion: APP.VERSION,
    tagline: APP.TAGLINE,
    googleClientId: env.GOOGLE_CLIENT_ID || null
  };
}

const PUBLIC = {
  status: async (env) => {
    // Touching the database here also creates the tables on first run.
    let database = 'CONNECTED';
    try { await getDb(env); } catch (e) { console.error('DATABASE', e); database = 'NOT CONNECTED'; }
    return { success: true, app: APP.NAME, status: 'ONLINE', database, timestamp: new Date().toISOString() };
  },
  config: async (env) => publicConfig(env),
  time: async () => ({ success: true, timestamp: new Date().toISOString() }),
  version: async () => ({ success: true, version: APP.VERSION }),
  // Artwork now ships with the site; kept so the current frontend does not error.
  centralofficebackground: async () => ({ success: true, url: '/assets/environments/main_office.webp' }),
  notices: async (env) => post.getPublicNotices(env),
  sitesettings: async (env) => studio.getPublicSettings(env)
};

/* ---------------------------------------------------------
   SIGN-IN ACTIONS (same names as the Apps Script router)
   --------------------------------------------------------- */
function closedSignups() {
  throw new ApiError('The Post Office is not taking new correspondents right now. Please check the Notice Board.', 403);
}

const AUTH = {
  auth: async (env, p) => {
    const identity = await googleIdentity(env, p.idToken);
    return identity.registered ? attachSession(await getDb(env), identity) : identity;
  },
  user: async (env, p) => googleIdentity(env, p.idToken),
  register: async (env, p, ip) => {
    if (!(await studio.signupsOpen(env))) return closedSignups();
    await spend(env, 'register:' + ip, 30);
    return attachSession(await getDb(env), await registerWithGoogle(env, p.idToken, p.data || {}));
  },
  credentiallogin: async (env, p, ip) => attachSession(await getDb(env), await loginWithPassword(env, p.identifier, p.password, ip)),
  credentialregister: async (env, p, ip) => {
    if (!(await studio.signupsOpen(env))) return closedSignups();
    await spend(env, 'register:' + ip, 30);
    return attachSession(await getDb(env), await registerWithPassword(env, p.data || {}));
  },
  sessionvalidate: async (env, p) => validateSession(env, p.sessionToken),
  sessionlogout: async (env, p) => destroySession(env, p.sessionToken)
};

/* ---------------------------------------------------------
   CORRESPONDENT ACTIONS (need sessionToken)
   --------------------------------------------------------- */
const MEMBER = {
  subscriptionget: (env, user) => post.getMySubscription(env, user),
  mymail: (env, user) => post.getMyMail(env, user),
  mymap: (env, user) => rooms.getMyMap(env, user),
  mymuseum: (env, user) => rooms.getMyMuseum(env, user),
  letterread: (env, user, p) => post.readMyLetter(env, user, p.archiveId),
  mydispatches: (env, user) => post.getMyDispatches(env, user),
  // <Start> READER DETAILS + PAYMENTS
  profileget: (env, user) => studio.getMyProfile(env, user),
  profilesave: (env, user, p) => studio.saveMyProfile(env, user, p.profile || {}),
  passwordchange: (env, user, p) => studio.changeMyPassword(env, user, p),
  emailchange: (env, user, p) => studio.changeMyEmail(env, user, p),
  staffstatus: (env, user) => studio.staffStatus(env, user),
  staffclaim: async (env, user, p, request) => {
    await requireOwnerKey(env, request, p.ownerKey);
    return studio.staffClaim(env, user);
  },
  mydata: (env, user) => studio.exportMyData(env, user),
  accountdelete: (env, user, p) => studio.deleteMyAccount(env, user, p),
  // <Start> SHOPEE ORDERS + SEALED LETTERS
  myletters: (env, user) => orders.getMyLetters(env, user),
  ordersubmit: (env, user, p) => orders.submitOrder(env, user, p),
  letterarrived: (env, user, p) => orders.letterArrived(env, user, p.issueId),
  mynudges: (env, user) => orders.getMyNudges(env, user),
  nudgehide: (env, user, p) => orders.hideNudge(env, user, p.key)
  // <Finish> SHOPEE ORDERS + SEALED LETTERS
  // <Finish> READER DETAILS + PAYMENTS
};

/* ---------------------------------------------------------
   ADMIN ACTIONS (need the ADMIN_TOKEN secret)
   --------------------------------------------------------- */
const ADMIN = {
  adminoverview: (env) => post.adminOverview(env),
  adminissues: (env) => post.adminListIssues(env),
  adminissuesave: (env, p) => post.adminSaveIssue(env, p.issue),
  adminlettersave: (env, p) => post.adminSaveLetter(env, p.letter),
  adminsubscriptions: (env) => post.adminListSubscriptions(env),
  adminsubscriptionstatus: (env, p) => post.adminSetSubscriptionStatus(env, p.subscriptionId, p.status),
  adminprepareissue: (env, p) => post.adminPrepareIssue(env, p.issueId),
  adminoutbox: (env) => post.adminListOutbox(env),
  adminsendqueued: (env, p) => post.adminSendQueued(env, p.limit, p.retryFailed),
  admindispatches: (env) => post.adminListDispatches(env),
  admindispatchupdate: (env, p) => post.adminUpdateDispatch(env, p.dispatch),
  adminnoticesave: (env, p) => post.adminSaveNotice(env, p.notice),
  // <Start> CONTENT BACKEND (cms.js)
  adminletterdelete: (env, p) => cms.adminDeleteLetter(env, p.letterId),
  adminissuedelete: (env, p) => cms.adminDeleteIssue(env, p.issueId),
  admincharacters: (env) => cms.adminListCharacters(env),
  admincharactersave: (env, p) => cms.adminSaveCharacter(env, p.character),
  admincharacterdelete: (env, p) => cms.adminDeleteCharacter(env, p.characterId),
  adminlocations: (env) => cms.adminListLocations(env),
  adminlocationsave: (env, p) => cms.adminSaveLocation(env, p.location),
  adminlocationdelete: (env, p) => cms.adminDeleteLocation(env, p.locationId),
  adminnotices: (env) => cms.adminListNotices(env),
  adminartifacts: (env) => rooms.adminListArtifacts(env),
  adminartifactsave: (env, p) => rooms.adminSaveArtifact(env, p.artifact),
  adminartifactdelete: (env, p) => rooms.adminDeleteArtifact(env, p.artifactId),
  adminnoticedelete: (env, p) => cms.adminDeleteNotice(env, p.noticeId),
  adminusers: (env, p) => cms.adminListUsers(env, p.search),
  // <Start> CENTRAL CONTROL
  adminsettings: (env) => studio.adminGetSettings(env),
  adminsettingssave: (env, p) => studio.adminSaveSettings(env, p.values || {}),
  adminuserget: (env, p) => studio.adminGetUser(env, p.correspondentId),
  adminusersave: (env, p) => studio.adminSaveUser(env, p.user || {}),
  adminpasswordreset: (env, p) => studio.adminResetPassword(env, p.correspondentId),
  adminimageupload: (env, p) => studio.adminImageUpload(env, p),
  adminorders: (env) => orders.adminListOrders(env),
  adminorderdecide: (env, p) => orders.adminDecideOrder(env, p)
  // <Finish> CENTRAL CONTROL
  // <Finish> CONTENT BACKEND
};

/* <Start> STAFF SIGN-IN: a staff reader account (or, optionally, the ADMIN_TOKEN secret) opens the desk */
const ownerKeySet = (env) => !!env.ADMIN_TOKEN && env.ADMIN_TOKEN.length >= 16;

async function requireOwnerKey(env, request, given) {
  if (!ownerKeySet(env)) throw new ApiError('Set an ADMIN_TOKEN secret (16+ characters) in Cloudflare first, then claim the Staff Room with it.', 503);
  if (!given) throw new ApiError('Type the owner key (the ADMIN_TOKEN secret).', 403);
  await spend(env, 'owner-key:' + clientIp(request), 10);
  if (!safeEqual(given, env.ADMIN_TOKEN)) throw new ApiError('That owner key is not right.', 403);
}

async function checkAdmin(env, request, payload) {
  const given = request.headers.get('X-Admin-Token') || payload.adminToken || '';
  if (given && ownerKeySet(env)) {
    if (safeEqual(given, env.ADMIN_TOKEN)) return;
    await spend(env, 'owner-key:' + clientIp(request), 10);
  }
  const session = payload.sessionToken ? await validateSession(env, payload.sessionToken) : null;
  if (session && session.success && await studio.isStaffUser(env, session.user.CORRESPONDENT_ID)) return;
  throw new ApiError(session && session.success
    ? 'This account is not staff.'
    : 'Sign in with a staff account to enter the Staff Room.', 401);
}
/* <Finish> STAFF SIGN-IN */

// Big enough for one resized cover picture, small enough to refuse junk early.
const MAX_BODY = 2_000_000;

async function readPayload(request) {
  if (Number(request.headers.get('content-length')) > MAX_BODY) throw new ApiError('That is too large.', 413);
  const text = await request.text();
  if (text.length > MAX_BODY) throw new ApiError('That is too large.', 413);
  let payload = null;
  try { payload = JSON.parse(text); } catch { /* below */ }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new ApiError('Request body must be JSON.');
  return payload;
}

async function route(request, env, pathAction) {
  let payload = {};
  if (request.method === 'POST') {
    payload = await readPayload(request);
  } else if (request.method !== 'GET') {
    throw new ApiError('Method not allowed.', 405);
  }

  const action = String(pathAction || payload.action || '').trim().toLowerCase();
  if (!action) throw new ApiError('API action is required.');

  if (Object.hasOwn(PUBLIC, action)) return PUBLIC[action](env, payload);
  if (request.method !== 'POST') throw new ApiError('Use POST for this action.', 405);
  if (Object.hasOwn(AUTH, action)) return AUTH[action](env, payload, clientIp(request));
  if (Object.hasOwn(MEMBER, action)) return MEMBER[action](env, await requireUser(env, payload), payload, request);
  if (Object.hasOwn(ADMIN, action)) {
    await checkAdmin(env, request, payload);
    return ADMIN[action](env, payload);
  }
  throw new ApiError('Unknown API action: ' + action, 404);
}

export async function onRequest(context) {
  const { request, env, params } = context;
  const segments = Array.isArray(params.path) ? params.path : (params.path ? [params.path] : []);
  try {
    if (request.method === 'GET' && segments[0] === 'image') return await studio.imageResponse(env, new URL(request.url).searchParams.get('id'));
    return json(await route(request, env, segments[0]));
  } catch (error) {
    if (error instanceof ApiError) {
      return json({ success: false, error: error.message }, error.status);
    }
    console.error('NAREHATE API ERROR', error);
    return json({ success: false, error: 'Internal server error.' }, 500);
  }
}
