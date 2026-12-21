/*
 * FILE NOTE
 * What: Shopee orders -> paid subscription months. Two ways in:
 *   1. By hand (works today): Rio types the Shopee order number and the reader's email/username in the admin desk.
 *   2. Automatic (needs Shopee Open Platform keys): Shopee "pushes" order changes to /api/shopee/push, and the admin
 *      desk has a "Sync orders now" button. Each paid order is read from Shopee, the buyer's note is searched for their
 *      Narehate email / username / NPS-C id, and the months come from the product SKU (e.g. NAREHATE-3M or NAREHATE-3M-POST).
 * Careful: needs SHOPEE_PARTNER_ID, SHOPEE_PARTNER_KEY (secret) and SHOPEE_ENV (test|live) in Cloudflare. Never put them in
 * this public repo. One order number can only ever be used once (primary key). Untested against real Shopee until the keys exist.
 * Used by: functions/api/[[path]].js.
 */
/* =========================================================
   NAREHATE POSTAL SERVICE
   functions/_lib/shopee.js
   ========================================================= */

import { ApiError, getDb, nowIso, safeEqual, siteUrl, str, toHex } from './util.js';
import { findUser } from './auth.js';
import { ensureSubscription, extendSubscription } from './correspondence.js';

const HOSTS = {
  live: 'https://partner.shopeemobile.com',
  test: 'https://partner.test-stable.shopeemobile.com'
};
export const PAID_STATUSES = ['READY_TO_SHIP', 'PROCESSED', 'RETRY_SHIP', 'SHIPPED', 'TO_CONFIRM_RECEIVE', 'COMPLETED'];
const CANCELLED_STATUSES = ['CANCELLED', 'IN_CANCEL', 'TO_RETURN'];

export function shopeeReady(env) {
  return !!(env.SHOPEE_PARTNER_ID && env.SHOPEE_PARTNER_KEY);
}

function host(env) {
  return env.SHOPEE_HOST || HOSTS[String(env.SHOPEE_ENV || 'test').toLowerCase()] || HOSTS.test;
}

async function hmacHex(key, message) {
  const cryptoKey = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  return toHex(await crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(message)));
}

/* Shopee v2 signature: HMAC-SHA256(partner_key, partner_id + path + timestamp [+ access_token + shop_id]). */
export async function shopeeSign(env, path, timestamp, accessToken = '', shopId = '') {
  return hmacHex(env.SHOPEE_PARTNER_KEY, String(env.SHOPEE_PARTNER_ID) + path + timestamp + accessToken + shopId);
}

function requireShopee(env) {
  if (!shopeeReady(env)) {
    throw new ApiError('Shopee is not connected yet. Add SHOPEE_PARTNER_ID, SHOPEE_PARTNER_KEY and SHOPEE_ENV in Cloudflare (see README).', 503);
  }
}

async function shopeeFetch(env, path, { method = 'GET', query = {}, body = null, accessToken = '', shopId = '' } = {}) {
  const timestamp = Math.floor(Date.now() / 1000);
  const params = new URLSearchParams({
    partner_id: String(env.SHOPEE_PARTNER_ID),
    timestamp: String(timestamp),
    sign: await shopeeSign(env, path, timestamp, accessToken, shopId)
  });
  if (accessToken) { params.set('access_token', accessToken); params.set('shop_id', String(shopId)); }
  Object.entries(query).forEach(([k, v]) => params.set(k, String(v)));
  const response = await fetch(host(env) + path + '?' + params.toString(), {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined
  });
  let data = null;
  try { data = await response.json(); } catch { /* below */ }
  if (!response.ok || !data || data.error) {
    throw new ApiError('Shopee answered: ' + ((data && (data.message || data.error)) || response.status), 502);
  }
  return data;
}

/* ---------------------------------------------------------
   SHOP SIGN-IN (Rio does this once from the admin desk)
   --------------------------------------------------------- */
export async function adminShopeeStatus(env) {
  const db = await getDb(env);
  const shop = shopeeReady(env) ? await db.prepare('SELECT shop_id, access_expires_at, updated_at FROM shopee_auth LIMIT 1').first() : null;
  return {
    success: true,
    keysSet: shopeeReady(env),
    environment: String(env.SHOPEE_ENV || 'test').toLowerCase(),
    shop: shop ? { shop_id: shop.shop_id, connected_at: shop.updated_at } : null,
    pushUrl: (siteUrl(env) || '(set SITE_URL)') + '/api/shopee/push'
  };
}

export async function adminShopeeAuthLink(env) {
  requireShopee(env);
  if (!siteUrl(env)) throw new ApiError('Set SITE_URL in Cloudflare first; Shopee sends you back there.');
  const path = '/api/v2/shop/auth_partner';
  const timestamp = Math.floor(Date.now() / 1000);
  const params = new URLSearchParams({
    partner_id: String(env.SHOPEE_PARTNER_ID),
    timestamp: String(timestamp),
    sign: await shopeeSign(env, path, timestamp),
    redirect: siteUrl(env) + '/api/shopee/callback'
  });
  return { success: true, link: host(env) + path + '?' + params.toString() };
}

async function saveTokens(db, shopId, data) {
  await db.prepare(
    `INSERT INTO shopee_auth (shop_id, access_token, refresh_token, access_expires_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
     ON CONFLICT(shop_id) DO UPDATE SET access_token = ?2, refresh_token = ?3, access_expires_at = ?4, updated_at = ?5`
  ).bind(String(shopId), data.access_token, data.refresh_token, Date.now() + Number(data.expire_in || 14400) * 1000, nowIso()).run();
}

/* Shopee sends the browser back here with ?code=...&shop_id=... */
export async function handleShopeeCallback(env, url) {
  requireShopee(env);
  const code = str(url.searchParams.get('code'), 200);
  const shopId = str(url.searchParams.get('shop_id'), 30);
  if (!code || !/^\d+$/.test(shopId)) throw new ApiError('Shopee did not send a code and shop id.');
  const data = await shopeeFetch(env, '/api/v2/auth/token/get', {
    method: 'POST',
    body: { code, shop_id: Number(shopId), partner_id: Number(env.SHOPEE_PARTNER_ID) }
  });
  const db = await getDb(env);
  await db.prepare('DELETE FROM shopee_auth WHERE shop_id != ?1').bind(shopId).run();
  await saveTokens(db, shopId, data);
  return shopId;
}

async function accessFor(env, db) {
  const row = await db.prepare('SELECT * FROM shopee_auth LIMIT 1').first();
  if (!row) throw new ApiError('Connect your Shopee shop first (admin desk → Shopee → Connect shop).', 409);
  if (Date.now() < Number(row.access_expires_at) - 5 * 60 * 1000) return row;
  // Access tokens last 4 hours; refresh tokens are single-use, so save the new pair at once.
  const data = await shopeeFetch(env, '/api/v2/auth/access_token/get', {
    method: 'POST',
    body: { refresh_token: row.refresh_token, shop_id: Number(row.shop_id), partner_id: Number(env.SHOPEE_PARTNER_ID) }
  });
  await saveTokens(db, row.shop_id, data);
  return db.prepare('SELECT * FROM shopee_auth WHERE shop_id = ?1').bind(row.shop_id).first();
}

async function shopGet(env, db, path, query) {
  const auth = await accessFor(env, db);
  return shopeeFetch(env, path, { query, accessToken: auth.access_token, shopId: auth.shop_id });
}

/* ---------------------------------------------------------
   READING AN ORDER
   --------------------------------------------------------- */
/* Months and delivery from the product SKU: NAREHATE-3M, NAREHATE-12M-POST, ...
   Falls back to the product/variation name ("3 bulan", "3 months"). */
export function planFromItems(items = []) {
  let months = 0;
  let delivery = null;
  for (const item of items) {
    const sku = String(item.model_sku || item.item_sku || '');
    const name = String((item.model_name || '') + ' ' + (item.item_name || ''));
    const qty = Math.max(1, Number(item.model_quantity_purchased || item.quantity || 1));
    const bySku = /NAREHATE[-_ ]?(\d{1,2})\s*M/i.exec(sku);
    const byName = /(\d{1,2})\s*(bulan|month|months|bln)\b/i.exec(name);
    const m = bySku ? Number(bySku[1]) : byName ? Number(byName[1]) : 0;
    months += m * qty;
    const d = /-(POST|EMAIL|BOTH)\b/i.exec(sku);
    if (d) delivery = d[1].toUpperCase();
  }
  return { months, delivery };
}

/* The buyer writes their Narehate email, username or NPS-C id in the order note. */
export function identifierFromNote(note) {
  const text = String(note || '');
  const email = /[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}/i.exec(text);
  if (email) return { column: 'email', value: email[0].toLowerCase() };
  const id = /NPS-C-\d{5}/i.exec(text);
  if (id) return { column: 'correspondent_id', value: id[0].toUpperCase() };
  const username = /(?:^|\s|@|username[:\s]+)([a-z0-9_.]{3,24})\s*$/i.exec(text.trim());
  if (username) return { column: 'username', value: username[1].toLowerCase() };
  return null;
}

async function findReader(db, identifier) {
  const raw = str(identifier, 200);
  const parsed = identifierFromNote(raw);
  const tries = parsed ? [parsed] : [];
  tries.push({ column: 'username', value: raw.toLowerCase() }, { column: 'email', value: raw.toLowerCase() });
  for (const t of tries) {
    const user = await findUser(db, t.column, t.value);
    if (user && user.status === 'ACTIVE') return user;
  }
  return null;
}

async function saveAddressFromOrder(db, user, address) {
  if (!address || !address.full_address) return;
  const has = await db.prepare('SELECT 1 FROM postal_addresses WHERE correspondent_id = ?1 AND is_default = 1').bind(user.correspondent_id).first();
  if (has) return;
  const now = nowIso();
  await db.prepare(
    `INSERT INTO postal_addresses (address_id, correspondent_id, postal_name, address, city, province, postal_code, country, is_default, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'Indonesia', 1, ?8, ?8)`
  ).bind('ADR-SHP-' + user.correspondent_id, user.correspondent_id, str(address.name, 120), str(address.full_address, 300),
    str(address.city, 100), str(address.state, 100), str(address.zipcode, 20), now).run();
}

/* Link one order to one reader: add the months and mark it LINKED. */
async function linkOrder(db, orderSn, user, months, delivery, address) {
  const sub = await ensureSubscription(db, user.correspondent_id, delivery || 'POST');
  if (delivery && delivery !== sub.delivery) {
    await db.prepare('UPDATE subscriptions SET delivery = ?1 WHERE subscription_id = ?2').bind(delivery, sub.subscription_id).run();
  }
  const result = await extendSubscription(db, sub.subscription_id, months, 'SHOPEE');
  await saveAddressFromOrder(db, user, address);
  await db.prepare(
    `UPDATE shopee_orders SET link_status = 'LINKED', correspondent_id = ?1, subscription_id = ?2, months = ?3, linked_at = ?4
     WHERE order_sn = ?5`
  ).bind(user.correspondent_id, sub.subscription_id, months, nowIso(), orderSn).run();
  return result;
}

/* Store (or update) one order from Shopee and link it if possible. */
export async function processOrder(db, order, source) {
  const orderSn = str(order.order_sn, 40);
  if (!orderSn) return { order_sn: null, result: 'skipped' };
  const status = str(order.order_status, 30).toUpperCase();
  const plan = planFromItems(order.item_list || []);
  const note = str(order.message_to_seller, 500);
  const created = order.create_time ? new Date(Number(order.create_time) * 1000).toISOString() : null;

  await db.prepare(
    `INSERT INTO shopee_orders (order_sn, shop_id, order_status, months, delivery, buyer_note, source, order_created_at, received_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
     ON CONFLICT(order_sn) DO UPDATE SET order_status = ?3,
       months = CASE WHEN shopee_orders.link_status = 'LINKED' THEN shopee_orders.months ELSE ?4 END,
       delivery = COALESCE(?5, shopee_orders.delivery), buyer_note = COALESCE(NULLIF(?6, ''), shopee_orders.buyer_note)`
  ).bind(orderSn, str(order.shop_id, 30) || null, status, plan.months || null, plan.delivery, note, source, created, nowIso()).run();

  const row = await db.prepare('SELECT * FROM shopee_orders WHERE order_sn = ?1').bind(orderSn).first();
  if (row.link_status === 'LINKED') {
    if (CANCELLED_STATUSES.includes(status)) {
      await db.prepare("UPDATE shopee_orders SET note = 'Cancelled or returned AFTER it was linked: check this reader by hand.' WHERE order_sn = ?1").bind(orderSn).run();
      return { order_sn: orderSn, result: 'cancelled-after-link' };
    }
    return { order_sn: orderSn, result: 'already-linked' };
  }
  if (row.link_status === 'IGNORED' || !PAID_STATUSES.includes(status)) return { order_sn: orderSn, result: 'waiting' };
  if (!plan.months) {
    await db.prepare("UPDATE shopee_orders SET note = 'No NAREHATE-<n>M SKU found: link it by hand.' WHERE order_sn = ?1").bind(orderSn).run();
    return { order_sn: orderSn, result: 'no-plan' };
  }
  const user = note ? await findReader(db, note) : null;
  if (!user) {
    await db.prepare("UPDATE shopee_orders SET note = 'No Narehate account found in the buyer note: link it by hand.' WHERE order_sn = ?1").bind(orderSn).run();
    return { order_sn: orderSn, result: 'unmatched' };
  }
  await linkOrder(db, orderSn, user, plan.months, plan.delivery, order.recipient_address);
  return { order_sn: orderSn, result: 'linked', correspondent_id: user.correspondent_id };
}

async function fetchAndProcess(env, db, orderSns, source) {
  const results = [];
  for (let i = 0; i < orderSns.length; i += 50) {
    const chunk = orderSns.slice(i, i + 50);
    const data = await shopGet(env, db, '/api/v2/order/get_order_detail', {
      order_sn_list: chunk.join(','),
      response_optional_fields: 'buyer_username,item_list,recipient_address'
    });
    for (const order of (data.response && data.response.order_list) || []) {
      results.push(await processOrder(db, order, source));
    }
  }
  return results;
}

/* Admin button: read the last `days` days of orders from Shopee. */
export async function adminShopeeSync(env, days = 7) {
  requireShopee(env);
  const db = await getDb(env);
  const to = Math.floor(Date.now() / 1000);
  const from = to - Math.min(Math.max(Number(days) || 7, 1), 15) * 86400; // Shopee allows 15 days per call
  const orderSns = [];
  let cursor = '';
  for (let page = 0; page < 10; page++) {
    const data = await shopGet(env, db, '/api/v2/order/get_order_list', {
      time_range_field: 'update_time', time_from: from, time_to: to, page_size: 100, cursor
    });
    const response = data.response || {};
    (response.order_list || []).forEach((o) => orderSns.push(o.order_sn));
    if (!response.more) break;
    cursor = response.next_cursor || '';
  }
  const results = await fetchAndProcess(env, db, orderSns, 'SYNC');
  const count = (r) => results.filter((x) => x.result === r).length;
  return { success: true, checked: results.length, linked: count('linked'), needYou: count('unmatched') + count('no-plan') + count('cancelled-after-link') };
}

/* ---------------------------------------------------------
   PUSH (Shopee calls /api/shopee/push when an order changes)
   Shopee signs it: Authorization = HMAC-SHA256(partner_key, "<push url>|<raw body>").
   --------------------------------------------------------- */
export async function handleShopeePush(request, env) {
  if (!shopeeReady(env)) return new Response('Shopee is not set up.', { status: 503 });
  const body = await request.text();
  const expected = await hmacHex(env.SHOPEE_PARTNER_KEY, request.url + '|' + body);
  if (!safeEqual(request.headers.get('Authorization') || '', expected)) {
    return new Response('Signature does not match.', { status: 401 });
  }
  let message = {};
  try { message = JSON.parse(body || '{}'); } catch { return new Response('Bad JSON.', { status: 400 }); }
  const orderSn = message && message.data && (message.data.ordersn || message.data.order_sn);
  if (orderSn) {
    const db = await getDb(env);
    try {
      await fetchAndProcess(env, db, [String(orderSn)], 'PUSH');
    } catch (error) {
      // Keep the order so it is not lost; the "Sync orders now" button can fill it in later.
      await db.prepare(
        `INSERT INTO shopee_orders (order_sn, shop_id, order_status, source, received_at, note) VALUES (?1, ?2, ?3, 'PUSH', ?4, ?5)
         ON CONFLICT(order_sn) DO UPDATE SET order_status = ?3`
      ).bind(String(orderSn), String(message.shop_id || ''), str(message.data.status, 30), nowIso(),
        'Could not read the order from Shopee yet: press "Sync orders now".').run();
    }
  }
  // Shopee resends a push until it gets a 2xx with an empty body.
  return new Response('', { status: 200 });
}

/* ---------------------------------------------------------
   ADMIN (works without Shopee keys)
   --------------------------------------------------------- */
export async function adminListShopeeOrders(env) {
  const db = await getDb(env);
  const { results } = await db.prepare(
    `SELECT o.*, u.name, u.email FROM shopee_orders o LEFT JOIN users u ON u.correspondent_id = o.correspondent_id
      ORDER BY o.received_at DESC LIMIT 300`
  ).all();
  return { success: true, orders: results, ...(await adminShopeeStatus(env)) };
}

/* Rio links an order by hand: order number + reader + months. */
export async function adminLinkShopeeOrder(env, input = {}) {
  const db = await getDb(env);
  const orderSn = str(input.order_sn, 40).toUpperCase();
  const months = Number(input.months);
  const delivery = ['EMAIL', 'POST', 'BOTH'].includes(str(input.delivery).toUpperCase()) ? str(input.delivery).toUpperCase() : null;
  if (!/^[0-9A-Z]{6,40}$/.test(orderSn)) throw new ApiError('Type the Shopee order number (letters and digits).');
  if (!Number.isInteger(months) || months < 1 || months > 36) throw new ApiError('Months must be a whole number from 1 to 36.');
  const user = await findReader(db, input.identifier);
  if (!user) throw new ApiError('No active Narehate account matches that email, username or NPS-C id.', 404);
  const existing = await db.prepare('SELECT link_status, correspondent_id FROM shopee_orders WHERE order_sn = ?1').bind(orderSn).first();
  if (existing && existing.link_status === 'LINKED') {
    throw new ApiError('This order was already used (for ' + existing.correspondent_id + '). One order counts once.', 409);
  }
  await db.prepare(
    `INSERT INTO shopee_orders (order_sn, order_status, months, delivery, source, received_at) VALUES (?1, 'MANUAL', ?2, ?3, 'MANUAL', ?4)
     ON CONFLICT(order_sn) DO UPDATE SET months = ?2, delivery = COALESCE(?3, shopee_orders.delivery)`
  ).bind(orderSn, months, delivery, nowIso()).run();
  const result = await linkOrder(db, orderSn, user, months, delivery, null);
  return { success: true, linked: { order_sn: orderSn, correspondent_id: user.correspondent_id, name: user.name, paid_until: result.renewal_at } };
}

export async function adminIgnoreShopeeOrder(env, orderSn) {
  const db = await getDb(env);
  await db.prepare("UPDATE shopee_orders SET link_status = 'IGNORED' WHERE order_sn = ?1 AND link_status != 'LINKED'")
    .bind(str(orderSn, 40)).run();
  return adminListShopeeOrders(env);
}
