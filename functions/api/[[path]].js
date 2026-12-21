/*
 * FILE NOTE
 * Careful: three groups of actions. PUBLIC (status, config, time, version, notices), MEMBER (need a sessionToken) and ADMIN (need the ADMIN_TOKEN secret,
 * 16+ characters, sent as the X-Admin-Token header). A new action goes in exactly one group. Never put an admin action in the public group.
 * Shopee: /api/shopee/push (signed by Shopee) and /api/shopee/callback (shop sign-in) are handled before the action router.
 * Sign-in, sign-up, forgot password and admin unlock are rate limited (functions/_lib/ratelimit.js). Unexpected errors go to error_log.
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

import { APP, ApiError, clientKey, getDb, json, safeEqual, sha256Hex, str } from '../_lib/util.js';
import {
  attachSession, destroySession, googleIdentity, loginWithPassword,
  registerWithGoogle, registerWithPassword, requireUser, validateSession
} from '../_lib/auth.js';
import * as post from '../_lib/correspondence.js';
import * as account from '../_lib/account.js';
import * as shopee from '../_lib/shopee.js';
import { adminExport, adminHealth, logError } from '../_lib/health.js';
import { checkLimit, recordAttempt } from '../_lib/ratelimit.js';

/* ---------------------------------------------------------
   PUBLIC ACTIONS (no sign-in)
   --------------------------------------------------------- */
function publicConfig(env) {
  return {
    success: true,
    appName: APP.NAME,
    appVersion: APP.VERSION,
    tagline: APP.TAGLINE,
    googleClientId: env.GOOGLE_CLIENT_ID || null,
    shopUrl: env.SHOP_URL || null,
    plans: shopPlans(env)
  };
}

/* The four plans on /subscribe.html. Each plan can have its own Shopee product link (SHOP_URL_<n>M) and price text
   (SHOP_PRICE_<n>M). A plan with no link of its own falls back to SHOP_URL; with neither, the page shows "coming soon". */
const PLAN_MONTHS = [1, 3, 6, 12];
function shopPlans(env) {
  return PLAN_MONTHS.map((months) => {
    const url = env['SHOP_URL_' + months + 'M'] || env.SHOP_URL || null;
    return {
      months,
      url: url && /^https:\/\//.test(url) ? url : null,
      price: env['SHOP_PRICE_' + months + 'M'] || null
    };
  });
}

const PUBLIC = {
  status: async (env) => {
    // Touching the database here also creates the tables on first run.
    let database = 'CONNECTED';
    try { await getDb(env); } catch (e) { database = 'NOT CONNECTED: ' + (e.message || e); }
    return { success: true, app: APP.NAME, status: 'ONLINE', database, timestamp: new Date().toISOString() };
  },
  config: async (env) => publicConfig(env),
  time: async () => ({ success: true, timestamp: new Date().toISOString() }),
  version: async () => ({ success: true, version: APP.VERSION }),
  // Artwork now ships with the site; kept so the current frontend does not error.
  centralofficebackground: async () => ({ success: true, url: '/assets/environments/main_office.webp' }),
  notices: async (env) => post.getPublicNotices(env),
  issues: async (env) => post.getPublicIssues(env),
  town: async (env) => post.getPublicTown(env)
};

/* ---------------------------------------------------------
   SIGN-IN ACTIONS (same names as the Apps Script router)
   --------------------------------------------------------- */
const AUTH = {
  // Link actions (forgot password, email check, unsubscribe): the token in the link is the proof.
  passwordresetrequest: async (env, p, ip) => account.requestPasswordReset(env, p.identifier, ip),
  passwordreset: async (env, p) => account.resetPassword(env, p.token, p.password),
  emailconfirm: async (env, p) => account.confirmEmail(env, p.token),
  unsubscribe: async (env, p) => account.unsubscribe(env, p.token),
  auth: async (env, p) => {
    const identity = await googleIdentity(env, p.idToken);
    return identity.registered ? attachSession(await getDb(env), identity) : identity;
  },
  user: async (env, p) => googleIdentity(env, p.idToken),
  register: async (env, p) => attachSession(await getDb(env), await registerWithGoogle(env, p.idToken, p.data || {})),
  credentiallogin: async (env, p, ip) => attachSession(await getDb(env), await loginWithPassword(env, p.identifier, p.password, ip)),
  credentialregister: async (env, p, ip) => {
    const result = await attachSession(await getDb(env), await registerWithPassword(env, p.data || {}, ip));
    if (result && result.user) await account.sendEmailCheck(env, result.user, { quiet: true });
    return result;
  },
  sessionvalidate: async (env, p) => validateSession(env, p.sessionToken),
  sessionlogout: async (env, p) => destroySession(env, p.sessionToken)
};

/* ---------------------------------------------------------
   CORRESPONDENT ACTIONS (need sessionToken)
   --------------------------------------------------------- */
const MEMBER = {
  subscriptionget: (env, user) => post.getMySubscription(env, user),
  subscriptionstart: (env, user, p) => post.startMySubscription(env, user, p),
  subscriptioncancel: (env, user) => post.cancelMySubscription(env, user),
  addresssave: (env, user, p) => post.saveMyAddress(env, user, p.address || {}),
  mymail: (env, user) => post.getMyMail(env, user),
  letterread: (env, user, p) => post.readMyLetter(env, user, p.archiveId),
  mydispatches: (env, user) => post.getMyDispatches(env, user),
  profileupdate: (env, user, p) => account.updateProfile(env, user, p.profile || {}),
  passwordchange: async (env, user, p) => account.changePassword(env, user, p.currentPassword, p.newPassword, await sha256Hex(str(p.sessionToken, 200))),
  emailcheckresend: (env, user) => account.sendEmailCheck(env, user),
  accountexport: (env, user) => account.exportMyData(env, user),
  accountdelete: (env, user, p) => account.deleteMyAccount(env, user, p)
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
  adminsubscriptionextend: (env, p) => post.adminExtendSubscription(env, p.subscriptionId, p.months),
  adminsubscriptionpaiduntil: (env, p) => post.adminSetPaidUntil(env, p.subscriptionId, p.date),
  adminresetlink: (env, p) => account.adminResetLink(env, p.correspondentId),
  admintown: (env) => post.adminListTown(env),
  admincharactersave: (env, p) => post.adminSaveCharacter(env, p.character),
  adminlocationsave: (env, p) => post.adminSaveLocation(env, p.location),
  adminnotices: (env) => post.adminListNotices(env),
  adminshopeeorders: (env) => shopee.adminListShopeeOrders(env),
  adminshopeelink: (env, p) => shopee.adminLinkShopeeOrder(env, p.order || {}),
  adminshopeeignore: (env, p) => shopee.adminIgnoreShopeeOrder(env, p.orderSn),
  adminshopeeauthlink: (env) => shopee.adminShopeeAuthLink(env),
  adminshopeesync: (env, p) => shopee.adminShopeeSync(env, p.days),
  adminhealth: (env) => adminHealth(env),
  adminexport: (env) => adminExport(env),
  adminprepareissue: (env, p) => post.adminPrepareIssue(env, p.issueId),
  adminoutbox: (env) => post.adminListOutbox(env),
  adminsendqueued: (env, p) => post.adminSendQueued(env, p.limit),
  admindispatches: (env) => post.adminListDispatches(env),
  admindispatchupdate: (env, p) => post.adminUpdateDispatch(env, p.dispatch),
  adminnoticesave: (env, p) => post.adminSaveNotice(env, p.notice)
};

async function checkAdmin(env, request, payload, ip) {
  const expected = env.ADMIN_TOKEN;
  if (!expected || expected.length < 16) {
    throw new ApiError('The admin desk is locked. Set an ADMIN_TOKEN secret (16+ characters) in Cloudflare.', 503);
  }
  const db = await getDb(env);
  await checkLimit(db, 'admin_ip', ip);
  const given = request.headers.get('X-Admin-Token') || payload.adminToken || '';
  if (!safeEqual(given, expected)) {
    await recordAttempt(db, 'admin_ip', ip);
    throw new ApiError('Admin token is not valid.', 401);
  }
}

async function route(request, env, pathAction) {
  let payload = {};
  if (request.method === 'POST') {
    try {
      payload = await request.json();
    } catch {
      throw new ApiError('Request body must be JSON.');
    }
  } else if (request.method !== 'GET') {
    throw new ApiError('Method not allowed.', 405);
  }

  const action = String(pathAction || payload.action || '').trim().toLowerCase();
  if (!action) throw new ApiError('API action is required.');

  if (PUBLIC[action]) return PUBLIC[action](env, payload);
  if (request.method !== 'POST') throw new ApiError('Use POST for this action.', 405);
  const ip = await clientKey(request);
  if (AUTH[action]) return AUTH[action](env, payload, ip);
  if (MEMBER[action]) return MEMBER[action](env, await requireUser(env, payload), payload);
  if (ADMIN[action]) {
    await checkAdmin(env, request, payload, ip);
    return ADMIN[action](env, payload);
  }
  throw new ApiError('Unknown API action: ' + action, 404);
}

export async function onRequest(context) {
  const { request, env, params } = context;
  const segments = Array.isArray(params.path) ? params.path : (params.path ? [params.path] : []);
  try {
    if (segments[0] === 'shopee') return await shopeeRoute(request, env, segments[1]);
    return json(await route(request, env, segments[0]));
  } catch (error) {
    if (error instanceof ApiError) {
      return json({ success: false, error: error.message }, error.status);
    }
    console.error('NAREHATE API ERROR', error);
    await logError(env, segments.join('/') || 'api', error);
    return json({ success: false, error: 'Internal server error.' }, 500);
  }
}

/* ---------------------------------------------------------
   SHOPEE (outside the action router: Shopee calls these URLs)
   --------------------------------------------------------- */
async function shopeeRoute(request, env, part) {
  if (part === 'push' && request.method === 'POST') return shopee.handleShopeePush(request, env);
  if (part === 'callback' && request.method === 'GET') {
    let message;
    try {
      const shopId = await shopee.handleShopeeCallback(env, new URL(request.url));
      message = 'Shopee shop ' + shopId + ' is connected. You can close this page and go back to the admin desk.';
    } catch (error) {
      if (!(error instanceof ApiError)) await logError(env, 'shopee/callback', error);
      message = 'Shopee shop was not connected: ' + (error instanceof ApiError ? error.message : 'unexpected error.');
    }
    const safe = message.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    return new Response(
      '<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Narehate · Shopee</title>' +
      '<body style="font-family:Georgia,serif;max-width:32rem;margin:3rem auto;padding:0 1rem"><p>' + safe + '</p><p><a href="/admin/">Admin desk</a></p>',
      { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
    );
  }
  throw new ApiError('Not found.', 404);
}
