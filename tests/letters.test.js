import test from 'node:test';
import assert from 'node:assert/strict';
import { nextIssueDate } from '../functions/_lib/studio.js';
import { freshEnv, call, admin, reader, paidReader, publishedIssue } from './harness.js';

const count = (env, sql, ...a) => env.DB.raw.prepare(sql).get(...a).n;

test('the monthly run reaches every paid reader once, even when run twice', async () => {
  const env = freshEnv();
  const a = await paidReader(env);
  await paidReader(env);
  await reader(env); // not paid
  const { issue } = await publishedIssue(env);
  const first = (await admin(env, 'adminprepareissue', { issueId: issue.issue_id })).body.summary;
  assert.deepEqual([first.subscribers, first.mailItems, first.dispatches, first.emailsQueued], [2, 2, 2, 2]);
  const second = (await admin(env, 'adminprepareissue', { issueId: issue.issue_id })).body.summary;
  assert.deepEqual([second.mailItems, second.dispatches, second.emailsQueued], [0, 0, 0]);
  assert.equal(count(env, 'SELECT COUNT(*) n FROM dispatches WHERE correspondent_id = ?', a.id), 1);
});

test('a reader with two active memberships still gets one parcel', async () => {
  const env = freshEnv();
  const a = await paidReader(env);
  env.DB.raw.prepare("INSERT INTO subscriptions (subscription_id, correspondent_id, status, paid_until, created_at) VALUES ('SUB-X', ?, 'ACTIVE', '2040-01', '2020')").run(a.id);
  const { issue } = await publishedIssue(env);
  await admin(env, 'adminprepareissue', { issueId: issue.issue_id });
  assert.equal(count(env, 'SELECT COUNT(*) n FROM dispatches'), 1);
});

test('a sealed letter cannot be opened before the parcel has shipped', async () => {
  const env = freshEnv();
  const a = await paidReader(env);
  const { issue } = await publishedIssue(env);
  await admin(env, 'adminprepareissue', { issueId: issue.issue_id });
  assert.equal((await call(env, 'letterarrived', { sessionToken: a.token, issueId: issue.issue_id })).status, 409);
  const d = (await admin(env, 'admindispatches')).body.dispatches[0];
  await admin(env, 'admindispatchupdate', { dispatch: { dispatch_id: d.dispatch_id, status: 'DISPATCHED' } });
  assert.equal((await call(env, 'letterarrived', { sessionToken: a.token, issueId: issue.issue_id })).status, 200);
  const mail = (await call(env, 'mymail', { sessionToken: a.token })).body.mail;
  assert.ok(mail.every((m) => m.unlocked_at));
});

test('confirming the same order twice books it once', async () => {
  const env = freshEnv();
  const r = await reader(env);
  await call(env, 'ordersubmit', { sessionToken: r.token, shopeeOrder: 'ABC123456', product: 'BUNDLE3' });
  const id = (await admin(env, 'adminorders')).body.orders[0].order_id;
  const results = await Promise.all([1, 2].map(() => admin(env, 'adminorderdecide', { orderId: id, decision: 'CONFIRM' })));
  assert.deepEqual(results.map((x) => x.status).sort(), [200, 409]);
  assert.equal(count(env, "SELECT COUNT(*) n FROM subscriptions WHERE status = 'ACTIVE'"), 1);
});

test('bad issue input gives a readable 400, not a server error', async () => {
  const env = freshEnv();
  await publishedIssue(env, '001');
  const dup = await admin(env, 'adminissuesave', { issue: { issue_number: '001', title: 'again' } });
  assert.equal(dup.status, 409);
  assert.equal((await admin(env, 'adminissuesave', { issue: { issue_number: '002', title: 't', release_date: '2030-02-31' } })).status, 400);
  assert.equal((await admin(env, 'adminissuesave', { issue: { issue_number: '002', title: 't', status: 'WHATEVER' } })).status, 400);
});

test('each queued email is sent once, and failures can be retried', async (t) => {
  const env = freshEnv({ EMAIL_SENDING_ENABLED: 'true', RESEND_API_KEY: 'test-value', EMAIL_FROM: 'post@example.com' });
  await paidReader(env);
  const sent = [];
  let fail = true;
  t.mock.method(globalThis, 'fetch', async (url, init) => { if (fail) return new Response('nope', { status: 500 }); sent.push(JSON.parse(init.body).to[0]); return new Response('{}'); });
  const a = (await admin(env, 'adminsendqueued', { limit: 25 })).body;
  assert.equal(a.failed, 1);
  fail = false;
  const both = await Promise.all([1, 2].map(() => admin(env, 'adminsendqueued', { limit: 25, retryFailed: true })));
  assert.equal(sent.length, 1, JSON.stringify(both.map((x) => x.body)));
});

test('a reader can take a copy of their data and delete the account', async () => {
  const env = freshEnv();
  const a = await paidReader(env);
  const copy = (await call(env, 'mydata', { sessionToken: a.token })).body;
  assert.equal(copy.profile.email, a.email);
  assert.ok(copy.orders.length === 1 && !JSON.stringify(copy).includes('password'));
  assert.equal((await call(env, 'accountdelete', { sessionToken: a.token, confirm: 'DELETE', currentPassword: 'nope' })).status, 403);
  assert.equal((await call(env, 'accountdelete', { sessionToken: a.token, confirm: 'DELETE', currentPassword: a.password })).status, 200);
  for (const table of ['users', 'sessions', 'subscriptions', 'archives', 'email_outbox', 'orders']) {
    assert.equal(count(env, `SELECT COUNT(*) n FROM ${table} WHERE correspondent_id = ?`, a.id), 0, table);
  }
  // the Shopee order number stays used, so it cannot be claimed a second time
  const b = await reader(env);
  assert.equal((await call(env, 'ordersubmit', { sessionToken: b.token, shopeeOrder: copy.orders[0].shopee_order })).status, 400);
});

test('a "not matched" order number can be sent again', async () => {
  const env = freshEnv();
  const a = await reader(env);
  const b = await reader(env);
  const send = (who) => call(env, 'ordersubmit', { sessionToken: who.token, shopeeOrder: 'RETRY123456', product: 'BUNDLE3' });
  await send(a);
  const first = (await admin(env, 'adminorders')).body.orders[0];
  await admin(env, 'adminorderdecide', { orderId: first.order_id, decision: 'REJECT', note: 'not found yet' });
  assert.equal((await send(b)).status, 200);
  const again = (await admin(env, 'adminorders')).body.orders;
  assert.deepEqual([again.length, again[0].status, again[0].correspondent_id, again[0].note], [1, 'PENDING', b.id, null]);
  assert.equal((await send(a)).status, 400, 'a waiting number stays taken');
});

test('the issue day turns over at midnight in Jakarta, not in UTC', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2030-03-15T18:00:00Z') }); // 16 March, 01:00 in Jakarta
  assert.equal(nextIssueDate(15), '2030-04-15');
});
