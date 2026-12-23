// A small stand-in for Cloudflare D1 on Node's built-in SQLite, so the real API runs in tests.
import { DatabaseSync } from 'node:sqlite';
import { onRequest } from '../functions/api/[[path]].js';

export function fakeD1() {
  const sql = new DatabaseSync(':memory:');
  const statement = (text, args = []) => {
    const run = () => {
      const s = sql.prepare(text);
      if (/^\s*(select|with)\b/i.test(text) || /\breturning\b/i.test(text)) return { results: s.all(...args).map((r) => ({ ...r })), meta: { changes: 0 } };
      return { results: [], meta: { changes: Number(s.run(...args).changes) } };
    };
    return {
      bind: (...values) => statement(text, values),
      first: async () => run().results[0] ?? null,
      all: async () => run(),
      run: async () => run(),
      _run: run
    };
  };
  return {
    raw: sql,
    prepare: (text) => statement(text),
    batch: async (list) => {
      sql.exec('BEGIN');
      try { const out = list.map((s) => s._run()); sql.exec('COMMIT'); return out; }
      catch (e) { sql.exec('ROLLBACK'); throw e; }
    }
  };
}

export const OWNER_KEY = 'test-owner-key-0123456789';
export const freshEnv = (extra = {}) => ({ DB: fakeD1(), ADMIN_TOKEN: OWNER_KEY, ...extra });

export async function call(env, action, data = {}, { headers = {}, method = 'POST', raw } = {}) {
  const request = method === 'GET'
    ? new Request('https://test.local/api/' + action, { headers })
    : new Request('https://test.local/api', { method, headers, body: raw ?? JSON.stringify({ action, ...data }) });
  const response = await onRequest({ request, env, params: method === 'GET' ? { path: [action] } : {} });
  return { status: response.status, body: await response.json() };
}

export const admin = (env, action, data) => call(env, action, data, { headers: { 'X-Admin-Token': OWNER_KEY } });

let serial = 0;
export async function reader(env, over = {}) {
  serial += 1;
  const data = { name: 'Reader ' + serial, email: `reader${serial}@example.com`, password: 'correct-horse-1', dob: '1990-05-05', ...over };
  const r = await call(env, 'credentialregister', { data });
  if (r.status !== 200) throw new Error('register failed: ' + r.body.error);
  return { token: r.body.sessionToken, id: r.body.user.CORRESPONDENT_ID, email: data.email, password: data.password };
}

// A release date inside the months a reader who just bought 12 has paid for.
export const soon = () => new Date(Date.now() + 70 * 864e5).toISOString().slice(0, 10);

/* An issue with one published letter, ready for the monthly run. */
export async function publishedIssue(env, number = '001', release = soon()) {
  const issue = (await admin(env, 'adminissuesave', { issue: { issue_number: number, title: 'Issue ' + number, release_date: release, status: 'PUBLISHED' } })).body.issue;
  const letter = (await admin(env, 'adminlettersave', { letter: { issue_id: issue.issue_id, title: 'A letter', body: 'Dear you', status: 'PUBLISHED' } })).body.letter;
  return { issue, letter };
}

/* A reader whose Shopee order has been confirmed, so they are paid up. */
export async function paidReader(env, over) {
  const r = await reader(env, over);
  await call(env, 'ordersubmit', { sessionToken: r.token, shopeeOrder: 'ORDER' + r.id.slice(-5) + 'AA', product: 'BUNDLE12' });
  const orders = (await admin(env, 'adminorders')).body.orders;
  const mine = orders.find((o) => o.correspondent_id === r.id);
  await admin(env, 'adminorderdecide', { orderId: mine.order_id, decision: 'CONFIRM' });
  return r;
}
