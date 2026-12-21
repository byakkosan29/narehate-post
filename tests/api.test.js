/*
 * FILE NOTE
 * What: end-to-end tests of the API (functions/api/[[path]].js) against an in-memory database (d1-shim.js).
 * Outside services (Resend, Shopee) are replaced by a fake fetch. Run: npm test (Node 22+).
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { makeD1 } from './d1-shim.js';
import { onRequest } from '../functions/api/[[path]].js';
import { resetSchemaFlag } from '../functions/_lib/util.js';
import { planFromItems, identifierFromNote } from '../functions/_lib/shopee.js';

const ADMIN = 'admin-token-for-tests-only-123';
let env;
let sent;          // emails "sent" through the fake Resend
let fetchHandler;  // per-test answers for other hosts

const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  url = String(url);
  if (url.startsWith('https://api.resend.com/')) {
    if (fetchHandler && fetchHandler.resend) return fetchHandler.resend(url, init);
    sent.push(JSON.parse(init.body));
    return new Response('{"id":"x"}', { status: 200 });
  }
  if (fetchHandler && fetchHandler.other) return fetchHandler.other(url, init);
  throw new Error('Unexpected fetch in test: ' + url);
};
void realFetch;

beforeEach(() => {
  resetSchemaFlag();
  sent = [];
  fetchHandler = null;
  env = { DB: makeD1(), ADMIN_TOKEN: ADMIN, SITE_URL: 'https://narehate.test' };
});

async function call(action, data = {}, { admin = false, ip = '1.1.1.1', token } = {}) {
  const headers = { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip };
  if (admin) headers['X-Admin-Token'] = token || ADMIN;
  const request = new Request('https://narehate.test/api', { method: 'POST', headers, body: JSON.stringify({ action, ...data }) });
  const response = await onRequest({ request, env, params: {} });
  return { status: response.status, body: await response.json() };
}

const READER = { name: 'Ana', username: 'ana', email: 'ana@example.com', password: 'letters-from-afar', dob: '1990-05-01', gender: 'FEMALE' };

async function register(data = READER, ip) {
  const r = await call('credentialregister', { data }, { ip });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
}

function emailOn() {
  Object.assign(env, { EMAIL_SENDING_ENABLED: 'true', RESEND_API_KEY: 'test-key', EMAIL_FROM: 'Narehate <post@narehate.test>' });
}

function tokenFrom(text, kind) {
  const m = new RegExp(kind + '=([0-9a-f]+)').exec(text);
  assert.ok(m, 'no ' + kind + ' link in: ' + text);
  return m[1];
}

/* ---------------- sign-in limits ---------------- */
test('wrong passwords are limited per account', async () => {
  await register();
  for (let i = 0; i < 8; i++) {
    const r = await call('credentiallogin', { identifier: 'ana', password: 'wrong-password' }, { ip: '9.9.9.' + i });
    assert.equal(r.status, 401);
  }
  const blocked = await call('credentiallogin', { identifier: 'ana', password: READER.password }, { ip: '8.8.8.8' });
  assert.equal(blocked.status, 429);
  assert.match(blocked.body.error, /Too many tries/);
});

test('a right password clears the account counter', async () => {
  await register();
  for (let i = 0; i < 5; i++) await call('credentiallogin', { identifier: 'ana', password: 'nope-nope' });
  const ok = await call('credentiallogin', { identifier: 'ana', password: READER.password });
  assert.equal(ok.body.authenticated, true);
  assert.ok(ok.body.sessionToken);
});

test('wrong admin tokens are limited per address', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await call('adminoverview', {}, { admin: true, token: 'x'.repeat(30) })).status, 401);
  assert.equal((await call('adminoverview', {}, { admin: true })).status, 429);
  assert.equal((await call('adminoverview', {}, { admin: true, ip: '2.2.2.2' })).status, 200);
});

test('sign-ups are limited per address', async () => {
  for (let i = 0; i < 10; i++) await register({ ...READER, username: 'user' + i, email: `u${i}@example.com` });
  const r = await call('credentialregister', { data: { ...READER, username: 'user99', email: 'u99@example.com' } });
  assert.equal(r.status, 429);
});

/* ---------------- paid period ---------------- */
test('months extend the subscription and it expires after the paid date', async () => {
  const { sessionToken } = await register();
  await call('subscriptionstart', { sessionToken, delivery: 'EMAIL' });
  const subs = (await call('adminsubscriptions', {}, { admin: true })).body.subscriptions;
  const id = subs[0].subscription_id;

  const ext = await call('adminsubscriptionextend', { subscriptionId: id, months: 3 }, { admin: true });
  assert.equal(ext.status, 200);
  const paid = new Date(ext.body.extended.renewal_at);
  const days = (paid - Date.now()) / 86400000;
  assert.ok(days > 85 && days < 95, 'about 3 months, got ' + days);
  assert.equal(ext.body.subscriptions[0].status, 'ACTIVE');

  // Buying again adds on top of the time that is left.
  const again = await call('adminsubscriptionextend', { subscriptionId: id, months: 1 }, { admin: true });
  assert.ok(new Date(again.body.extended.renewal_at) > paid);

  // Move the paid date into the past: it expires and gets no letters.
  await call('adminsubscriptionpaiduntil', { subscriptionId: id, date: '2020-01-31' }, { admin: true });
  const mine = await call('subscriptionget', { sessionToken });
  assert.equal(mine.body.subscription.status, 'EXPIRED');

  await call('adminissuesave', { issue: { issue_id: 'ISS-1', issue_number: '001', title: 'First' } }, { admin: true });
  await call('adminlettersave', { letter: { issue_id: 'ISS-1', title: 'Hello', status: 'PUBLISHED', body: 'Dear reader' } }, { admin: true });
  const run = await call('adminprepareissue', { issueId: 'ISS-1' }, { admin: true });
  assert.equal(run.body.summary.subscribers, 0);

  // Asking again after expiry goes back to PENDING (needs a new payment).
  const back = await call('subscriptionstart', { sessionToken, delivery: 'EMAIL' });
  assert.equal(back.body.subscription.status, 'PENDING');
});

/* ---------------- forgot password ---------------- */
test('forgot password says to ask the office while email is off', async () => {
  await register();
  const r = await call('passwordresetrequest', { identifier: 'ana' });
  assert.equal(r.body.emailOff, true);
  assert.equal(sent.length, 0);
});

test('forgot password emails a one-time link that sets a new password', async () => {
  emailOn();
  await register();
  sent = [];
  const r = await call('passwordresetrequest', { identifier: 'ana@example.com' });
  assert.equal(r.status, 200);
  assert.equal(sent.length, 1);
  const token = tokenFrom(sent[0].text, 'reset');

  // Unknown accounts get the same answer and no email.
  const unknown = await call('passwordresetrequest', { identifier: 'nobody' });
  assert.equal(unknown.body.message, r.body.message);
  assert.equal(sent.length, 1);

  assert.equal((await call('passwordreset', { token, password: 'short' })).status, 400);
  assert.equal((await call('passwordreset', { token, password: 'a-brand-new-one' })).status, 200);
  assert.equal((await call('passwordreset', { token, password: 'again-and-again' })).status, 400, 'link works once');
  assert.equal((await call('credentiallogin', { identifier: 'ana', password: READER.password })).status, 401);
  assert.equal((await call('credentiallogin', { identifier: 'ana', password: 'a-brand-new-one' })).body.authenticated, true);
});

test('admin can make a reset link while email is off', async () => {
  const { user } = await register();
  const r = await call('adminresetlink', { correspondentId: user.CORRESPONDENT_ID }, { admin: true });
  const token = tokenFrom(r.body.link, 'reset');
  assert.equal((await call('passwordreset', { token, password: 'set-by-chat-link' })).status, 200);
});

/* ---------------- email check ---------------- */
test('sign-up sends an email check and the link confirms it', async () => {
  emailOn();
  const { user } = await register();
  assert.equal(user.EMAIL_VERIFIED, false);
  assert.equal(sent.length, 1);
  const token = tokenFrom(sent[0].text, 'verify');
  assert.equal((await call('emailconfirm', { token })).status, 200);
  const login = await call('credentiallogin', { identifier: 'ana', password: READER.password });
  assert.equal(login.body.user.EMAIL_VERIFIED, true);
});

/* ---------------- monthly email: unsubscribe and retries ---------------- */
async function activeReaderWithIssue() {
  const { sessionToken } = await register();
  await call('subscriptionstart', { sessionToken, delivery: 'EMAIL' });
  const id = (await call('adminsubscriptions', {}, { admin: true })).body.subscriptions[0].subscription_id;
  await call('adminsubscriptionextend', { subscriptionId: id, months: 1 }, { admin: true });
  await call('adminissuesave', { issue: { issue_id: 'ISS-1', issue_number: '001', title: 'First', status: 'PUBLISHED' } }, { admin: true });
  await call('adminlettersave', { letter: { issue_id: 'ISS-1', title: 'Hello', status: 'PUBLISHED', body: 'Dear reader' } }, { admin: true });
  await call('adminprepareissue', { issueId: 'ISS-1' }, { admin: true });
  return sessionToken;
}

test('monthly email has a working unsubscribe link', async () => {
  emailOn();
  const sessionToken = await activeReaderWithIssue();
  sent = [];
  await call('adminsendqueued', { limit: 25 }, { admin: true });
  assert.equal(sent.length, 1);
  assert.match(sent[0].headers['List-Unsubscribe'], /account\.html#unsubscribe=/);
  const token = tokenFrom(sent[0].text, 'unsubscribe');
  assert.equal((await call('unsubscribe', { token })).status, 200);
  assert.equal((await call('unsubscribe', { token })).status, 200, 'pressing twice is fine');
  const mine = await call('subscriptionget', { sessionToken });
  assert.equal(mine.body.subscription, null, 'cancelled subscriptions are not shown');
});

test('failed emails are retried up to three times', async () => {
  emailOn();
  await activeReaderWithIssue();
  fetchHandler = { resend: async () => new Response('down', { status: 500 }) };
  for (let i = 0; i < 3; i++) {
    const r = await call('adminsendqueued', {}, { admin: true });
    assert.equal(r.body.failed, 1);
  }
  const fourth = await call('adminsendqueued', {}, { admin: true });
  assert.equal(fourth.body.failed, 0, 'gives up after three tries');
  const outbox = (await call('adminoutbox', {}, { admin: true })).body.outbox;
  assert.equal(outbox[0].attempts, 3);
});

/* ---------------- Shopee ---------------- */
test('SKU and buyer note parsing', () => {
  assert.deepEqual(planFromItems([{ model_sku: 'NAREHATE-3M-POST', model_quantity_purchased: 1 }]), { months: 3, delivery: 'POST' });
  assert.deepEqual(planFromItems([{ item_sku: 'NAREHATE-1M', model_quantity_purchased: 2 }]), { months: 2, delivery: null });
  assert.equal(planFromItems([{ item_name: 'Surat Narehate', model_name: 'Langganan 6 bulan' }]).months, 6);
  assert.deepEqual(identifierFromNote('email saya: Ana@Example.com ya kak'), { column: 'email', value: 'ana@example.com' });
  assert.deepEqual(identifierFromNote('id nps-c-00012'), { column: 'correspondent_id', value: 'NPS-C-00012' });
  assert.deepEqual(identifierFromNote('ana_writes'), { column: 'username', value: 'ana_writes' });
  assert.equal(identifierFromNote(''), null);
});

test('admin links a Shopee order by hand, once', async () => {
  const { user } = await register();
  const r = await call('adminshopeelink', { order: { order_sn: '2412210ABCDEF', identifier: 'ana@example.com', months: 6, delivery: 'POST' } }, { admin: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.linked.correspondent_id, user.CORRESPONDENT_ID);
  const twice = await call('adminshopeelink', { order: { order_sn: '2412210ABCDEF', identifier: 'ana', months: 6 } }, { admin: true });
  assert.equal(twice.status, 409);
  const subs = (await call('adminsubscriptions', {}, { admin: true })).body.subscriptions;
  assert.equal(subs[0].status, 'ACTIVE');
  assert.equal(subs[0].delivery, 'POST');
  assert.equal(subs[0].source, 'SHOPEE');
});

test('Shopee push with a good signature links the paid order', async () => {
  Object.assign(env, { SHOPEE_PARTNER_ID: '100', SHOPEE_PARTNER_KEY: 'partner-key-for-tests', SHOPEE_ENV: 'test' });
  await register();
  await env.DB.prepare("INSERT INTO shopee_auth (shop_id, access_token, refresh_token, access_expires_at, updated_at) VALUES ('555', 'acc', 'ref', ?1, 'now')")
    .bind(Date.now() + 3600000).run();
  fetchHandler = {
    other: async (url) => {
      assert.match(url, /^https:\/\/partner\.test-stable\.shopeemobile\.com\/api\/v2\/order\/get_order_detail\?/);
      assert.match(url, /sign=[0-9a-f]{64}/);
      return Response.json({ response: { order_list: [{
        order_sn: 'SN123456', order_status: 'READY_TO_SHIP', message_to_seller: 'akun: ana@example.com',
        item_list: [{ model_sku: 'NAREHATE-3M-POST', model_quantity_purchased: 1 }],
        recipient_address: { name: 'Ana', full_address: 'Jl. Pos 1', city: 'Surabaya', state: 'Jawa Timur', zipcode: '60111' }
      }] } });
    }
  };
  const url = 'https://narehate.test/api/shopee/push';
  const body = JSON.stringify({ code: 3, shop_id: 555, data: { ordersn: 'SN123456', status: 'READY_TO_SHIP' } });
  const push = (auth) => onRequest({
    request: new Request(url, { method: 'POST', headers: { Authorization: auth }, body }),
    env, params: { path: ['shopee', 'push'] }
  });
  assert.equal((await push('bad-signature')).status, 401);
  const good = createHmac('sha256', env.SHOPEE_PARTNER_KEY).update(url + '|' + body).digest('hex');
  assert.equal((await push(good)).status, 200);

  const orders = (await call('adminshopeeorders', {}, { admin: true })).body.orders;
  assert.equal(orders[0].link_status, 'LINKED');
  assert.equal(orders[0].months, 3);
  const dispatchReady = await env.DB.prepare('SELECT city FROM postal_addresses').first();
  assert.equal(dispatchReady.city, 'Surabaya', 'address taken from the Shopee order');
});

test('Shopee buttons explain what is missing when keys are not set', async () => {
  const r = await call('adminshopeesync', {}, { admin: true });
  assert.equal(r.status, 503);
  assert.match(r.body.error, /SHOPEE_PARTNER_ID/);
});

/* ---------------- account ---------------- */
test('profile edit, password change, data download and delete', async () => {
  const first = await register();
  const second = await call('credentiallogin', { identifier: 'ana', password: READER.password });
  const s1 = first.sessionToken;
  const s2 = second.body.sessionToken;

  const p = await call('profileupdate', { sessionToken: s1, profile: { name: 'Ana Maria', email: 'ana.maria@example.com', phone: '0812' } });
  assert.equal(p.body.user.NAME, 'Ana Maria');
  assert.equal(p.body.user.EMAIL, 'ana.maria@example.com');

  assert.equal((await call('passwordchange', { sessionToken: s1, currentPassword: 'wrong', newPassword: 'whatever-new' })).status, 401);
  assert.equal((await call('passwordchange', { sessionToken: s1, currentPassword: READER.password, newPassword: 'whatever-new' })).status, 200);
  assert.equal((await call('sessionvalidate', { sessionToken: s1 })).body.authenticated, true, 'this device stays in');
  assert.equal((await call('sessionvalidate', { sessionToken: s2 })).body.authenticated, false, 'other devices are out');

  const exp = await call('accountexport', { sessionToken: s1 });
  assert.equal(exp.body.data.profile.email, 'ana.maria@example.com');
  assert.equal(exp.body.data.profile.password_hash, undefined);

  assert.equal((await call('accountdelete', { sessionToken: s1, confirm: 'nope', password: 'whatever-new' })).status, 400);
  assert.equal((await call('accountdelete', { sessionToken: s1, confirm: 'DELETE', password: 'whatever-new' })).status, 200);
  assert.equal((await call('sessionvalidate', { sessionToken: s1 })).body.authenticated, false);
  const again = await call('credentiallogin', { identifier: 'ana', password: 'whatever-new' }, { ip: '3.3.3.3' });
  assert.equal(again.body.needsRegistration, true, 'username is free again');
  const row = await env.DB.prepare('SELECT name, email, status FROM users').first();
  assert.deepEqual({ ...row }, { name: 'Deleted correspondent', email: null, status: 'DELETED' });
});

/* ---------------- health, town, backup ---------------- */
test('unexpected errors are logged and shown in Health', async () => {
  const brokenEnv = env;
  await call('version');
  brokenEnv.DB.prepare = ((orig) => function (sql) {
    if (/FROM notices/.test(sql)) throw new Error('boom in notices');
    return orig.call(this, sql);
  })(brokenEnv.DB.prepare);
  const r = await call('notices');
  assert.equal(r.status, 500);
  const health = await call('adminhealth', {}, { admin: true });
  assert.match(health.body.errors[0].message, /boom in notices/);
  assert.ok(health.body.settings.find((s) => s.name === 'SITE_URL').ok);
});

test('public town content and backup export', async () => {
  await register();
  await call('admincharactersave', { character: { name: 'The Postmistress', role: 'Head of the office' } }, { admin: true });
  await call('adminlocationsave', { location: { name: 'Lantern Street', type: 'STREET' } }, { admin: true });
  await call('adminissuesave', { issue: { issue_number: '001', title: 'First', status: 'PUBLISHED' } }, { admin: true });
  const town = await call('town');
  assert.equal(town.body.characters[0].name, 'The Postmistress');
  assert.equal(town.body.locations[0].name, 'Lantern Street');
  assert.equal((await call('issues')).body.issues.length, 1);
  const backup = await call('adminexport', {}, { admin: true });
  assert.equal(backup.body.data.users.length, 1);
  assert.equal(backup.body.data.users[0].password_hash, undefined, 'no password hashes in backups');
});

/* ---------------- plans on /subscribe.html ---------------- */
test('config lists the four plans with their own links, falling back to SHOP_URL', async () => {
  Object.assign(env, {
    SHOP_URL: 'https://shopee.co.id/narehate',
    SHOP_URL_3M: 'https://shopee.co.id/narehate-3',
    SHOP_PRICE_3M: 'Rp 135.000',
    SHOP_URL_6M: 'http://not-https.example'
  });
  const r = await call('config');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.plans.map((p) => p.months), [1, 3, 6, 12]);
  assert.equal(r.body.plans[0].url, 'https://shopee.co.id/narehate');
  assert.equal(r.body.plans[1].url, 'https://shopee.co.id/narehate-3');
  assert.equal(r.body.plans[1].price, 'Rp 135.000');
  assert.equal(r.body.plans[2].url, null, 'a link that is not https is never shown');
  for (const key of ['SHOP_URL', 'SHOP_URL_3M', 'SHOP_URL_6M']) delete env[key];
  const empty = await call('config');
  assert.ok(empty.body.plans.every((p) => p.url === null));
});
