import test from 'node:test';
import assert from 'node:assert/strict';
import { freshEnv, call, admin, reader, OWNER_KEY } from './harness.js';

test('inherited object names are not API actions and never return the environment', async () => {
  const env = freshEnv();
  for (const action of ['constructor', 'tostring', 'valueof', '__proto__', 'hasownproperty']) {
    for (const res of [await call(env, action), await call(env, action, {}, { method: 'GET' })]) {
      assert.equal(res.body.success, false, action);
      assert.ok(!JSON.stringify(res.body).includes(OWNER_KEY), action);
    }
  }
});

test('a body that is not a JSON object is a clean 400', async () => {
  for (const raw of ['null', '7', '"x"', '[]', '{bad']) {
    assert.equal((await call(freshEnv(), 'x', {}, { raw })).status, 400, raw);
  }
});

test('a huge body is refused', async () => {
  const res = await call(freshEnv(), 'x', {}, { raw: JSON.stringify({ action: 'time', pad: 'a'.repeat(3_000_000) }) });
  assert.equal(res.status, 413);
});

test('password guessing is stopped after a few tries', async () => {
  const env = freshEnv();
  const r = await reader(env);
  const headers = { 'CF-Connecting-IP': '10.0.0.1' };
  const statuses = [];
  for (let i = 0; i < 10; i++) statuses.push((await call(env, 'credentiallogin', { identifier: r.email, password: 'wrong-' + i }, { headers })).status);
  assert.equal(statuses[0], 401);
  assert.equal(statuses.at(-1), 429);
  // the right password is also held back from the same place, but the reader elsewhere can still get in
  assert.equal((await call(env, 'credentiallogin', { identifier: r.email, password: r.password }, { headers })).status, 429);
  assert.equal((await call(env, 'credentiallogin', { identifier: r.email, password: r.password }, { headers: { 'CF-Connecting-IP': '10.0.0.2' } })).status, 200);
});

test('guessing the owner key is stopped', async () => {
  const env = freshEnv();
  let last;
  for (let i = 0; i < 12; i++) last = await call(env, 'adminoverview', {}, { headers: { 'X-Admin-Token': 'guess-guess-guess-' + i, 'CF-Connecting-IP': '10.0.0.3' } });
  assert.equal(last.status, 429);
});

test('a stranger cannot make themselves the first staff member', async () => {
  const env = freshEnv();
  const stranger = await reader(env);
  assert.equal((await call(env, 'staffclaim', { sessionToken: stranger.token })).status, 403);
  assert.equal((await call(env, 'staffclaim', { sessionToken: stranger.token, ownerKey: 'wrong-key-wrong-key' })).status, 403);
  assert.equal((await call(env, 'adminoverview', { sessionToken: stranger.token })).status, 401);
  assert.equal((await call(env, 'staffclaim', { sessionToken: stranger.token, ownerKey: OWNER_KEY })).status, 200);
  assert.equal((await call(env, 'adminoverview', { sessionToken: stranger.token })).status, 200);
});

test('changing the password signs out every other device', async () => {
  const env = freshEnv();
  const r = await reader(env);
  const other = (await call(env, 'credentiallogin', { identifier: r.email, password: r.password })).body.sessionToken;
  const changed = await call(env, 'passwordchange', { sessionToken: r.token, currentPassword: r.password, newPassword: 'another-horse-2' });
  assert.equal(changed.status, 200);
  assert.equal((await call(env, 'sessionvalidate', { sessionToken: r.token })).body.success, true);
  assert.equal((await call(env, 'sessionvalidate', { sessionToken: other })).body.success, false);
});

test('a phone number taken as somebody else’s username does not lock them out', async () => {
  const env = freshEnv();
  const victim = await reader(env);
  env.DB.raw.prepare('UPDATE users SET phone = ? WHERE correspondent_id = ?').run('08123456789', victim.id);
  await reader(env, { username: '08123456789', password: 'attacker-pass-9' });
  const res = await call(env, 'credentiallogin', { identifier: '08123456789', password: victim.password });
  assert.equal(res.body.user?.CORRESPONDENT_ID, victim.id);
});

test('the last active staff account cannot be disabled, and disabling signs the reader out', async () => {
  const env = freshEnv();
  const keeper = await reader(env);
  await call(env, 'staffclaim', { sessionToken: keeper.token, ownerKey: OWNER_KEY });
  assert.equal((await admin(env, 'adminusersave', { user: { correspondent_id: keeper.id, name: 'K', status: 'DISABLED' } })).status, 400);
  const other = await reader(env);
  await admin(env, 'adminusersave', { user: { correspondent_id: other.id, name: 'O', email: other.email, status: 'DISABLED' } });
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) n FROM sessions WHERE correspondent_id = ?').get(other.id).n, 0);
});

test('links saved by staff must be https or on this site', async () => {
  const env = freshEnv();
  for (const bad of ['javascript:alert(1)', 'http://x.example', '//evil.example', 'data:text/html,x']) {
    assert.equal((await admin(env, 'adminsettingssave', { values: { shopee_single: bad } })).status, 400, bad);
    assert.equal((await admin(env, 'adminissuesave', { issue: { issue_number: '009', title: 't', shop_url: bad } })).status, 400, bad);
  }
  assert.equal((await admin(env, 'adminsettingssave', { values: { shopee_single: 'https://shopee.co.id/x' } })).status, 200);
});

test('staff can give a locked-out reader a temporary password', async () => {
  const env = freshEnv();
  const a = await reader(env);
  assert.equal((await call(env, 'adminpasswordreset', { correspondentId: a.id })).status, 401);
  assert.equal((await call(env, 'adminpasswordreset', { correspondentId: a.id, sessionToken: a.token })).status, 401);
  const reset = (await admin(env, 'adminpasswordreset', { correspondentId: a.id })).body;
  assert.match(reset.temporaryPassword, /^[a-z2-9]{12}$/);
  assert.equal((await call(env, 'sessionvalidate', { sessionToken: a.token })).body.authenticated, false);
  assert.equal((await call(env, 'credentiallogin', { identifier: a.email, password: a.password })).status >= 400, true);
  assert.equal((await call(env, 'credentiallogin', { identifier: a.email, password: reset.temporaryPassword })).status, 200);
});
