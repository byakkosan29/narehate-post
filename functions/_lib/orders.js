/* =========================================================
   NAREHATE POSTAL SERVICE
   functions/_lib/orders.js
   <Start> SHOPEE ORDERS + SEALED LETTERS
   How a reader gets letters now:
     1. buys on Shopee (one issue, monthly, or 3 / 6 / 12 months)
     2. pastes the Shopee order number at the Teller
     3. the clerk (Staff Room) confirms it -> "paid until" month
     4. on each issue day, everyone paid up to that month gets a
        parcel (shipped through Shopee to the Shopee address) and
        the letters appear in My Mail, SEALED
     5. a sealed letter opens when the reader taps "My letter
        arrived", the clerk marks it delivered, or N days after
        it was shipped
   No postal address and no bank details are kept on the site.
   ========================================================= */

import { ApiError, getDb, newId, nowIso, str } from './util.js';
import { readSettingsPublicSafe, nextIssueDate } from './studio.js';

export const PRODUCTS = {
  SINGLE:   { months: 1,  label: 'One issue',           link: 'shopee_single',   price: 'price_single' },
  MONTHLY:  { months: 1,  label: 'Monthly subscription', link: 'shopee_monthly',  price: 'price_monthly' },
  BUNDLE3:  { months: 3,  label: '3 months',            link: 'shopee_bundle3',  price: 'price_bundle3' },
  BUNDLE6:  { months: 6,  label: '6 months',            link: 'shopee_bundle6',  price: 'price_bundle6' },
  BUNDLE12: { months: 12, label: '12 months',           link: 'shopee_bundle12', price: 'price_bundle12' }
};

/* ---------- months as 'YYYY-MM' ---------- */
const monthOf = (dateText) => String(dateText || '').slice(0, 7);
function addMonths(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
export function monthLabel(ym) {
  if (!/^\d{4}-\d{2}$/.test(ym || '')) return '';
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}
/* The month of the next issue that has not gone out yet. */
async function upcomingMonth(env) {
  const s = await readSettingsPublicSafe(env);
  return monthOf(nextIssueDate(s.issue_day));
}

/* Shopee order numbers are letters and digits (e.g. 2412150ABCDEF1). */
function cleanOrderNo(value) {
  const v = str(value, 40).toUpperCase().replace(/[\s#-]/g, '');
  if (!/^[A-Z0-9]{6,30}$/.test(v)) throw new ApiError('That does not look like a Shopee order number. It is the long code on your Shopee order page.');
  return v;
}

async function membership(db, correspondentId) {
  return db.prepare("SELECT * FROM subscriptions WHERE correspondent_id = ?1 AND status != 'CANCELLED' ORDER BY created_at DESC LIMIT 1")
    .bind(correspondentId).first();
}

/* ---------------------------------------------------------
   READER SIDE
   --------------------------------------------------------- */
export async function getMyLetters(env, user) {
  const db = await getDb(env);
  const s = await readSettingsPublicSafe(env);
  const sub = await membership(db, user.CORRESPONDENT_ID);
  const { results: orders } = await db.prepare(
    'SELECT order_id, shopee_order, product, status, months, from_month, to_month, note, created_at, decided_at FROM orders WHERE correspondent_id = ?1 ORDER BY created_at DESC LIMIT 20'
  ).bind(user.CORRESPONDENT_ID).all();
  const next = nextIssueDate(s.issue_day);
  const paidUntil = sub && sub.status === 'ACTIVE' ? sub.paid_until || '' : '';
  const upcoming = monthOf(next);
  const issuesLeft = paidUntil && paidUntil >= upcoming
    ? (Number(paidUntil.slice(0, 4)) - Number(upcoming.slice(0, 4))) * 12 + Number(paidUntil.slice(5)) - Number(upcoming.slice(5)) + 1
    : 0;
  const products = Object.entries(PRODUCTS).map(([key, p]) => ({ key, label: p.label, months: p.months, link: s[p.link] || '', price: s[p.price] || '' }));
  return {
    success: true,
    products, orders,
    paidUntil, paidUntilLabel: monthLabel(paidUntil), issuesLeft,
    nextIssueDate: next
  };
}

export async function submitOrder(env, user, input = {}) {
  const db = await getDb(env);
  const shopee = cleanOrderNo(input.shopeeOrder);
  const product = PRODUCTS[str(input.product, 20).toUpperCase()] ? str(input.product, 20).toUpperCase() : null;
  const taken = await db.prepare('SELECT order_id, correspondent_id, status FROM orders WHERE shopee_order = ?1').bind(shopee).first();
  if (taken && taken.status !== 'REJECTED') {
    throw new ApiError(taken.correspondent_id === user.CORRESPONDENT_ID
      ? 'You have already sent this order number. The clerk will confirm it soon.'
      : 'This order number is already registered to another correspondent. If it is yours, write to the post office.');
  }
  const pending = await db.prepare("SELECT COUNT(*) AS n FROM orders WHERE correspondent_id = ?1 AND status = 'PENDING'").bind(user.CORRESPONDENT_ID).first();
  if (Number(pending && pending.n) >= 5) throw new ApiError('You have several orders waiting already. Please wait for the clerk to confirm them.');
  // A "not matched" number can be sent again (a typo, or the clerk could not see it yet).
  const save = taken
    ? "UPDATE orders SET order_id = ?1, correspondent_id = ?2, shopee_order = ?3, product = ?4, status = 'PENDING', created_at = ?5, note = NULL, decided_at = NULL WHERE shopee_order = ?3 AND status = 'REJECTED'"
    : "INSERT INTO orders (order_id, correspondent_id, shopee_order, product, status, created_at) VALUES (?1, ?2, ?3, ?4, 'PENDING', ?5)";
  await db.prepare(save).bind(newId('ORD'), user.CORRESPONDENT_ID, shopee, product, nowIso()).run();
  return getMyLetters(env, user);
}

const SHIPPED = ['DISPATCHED', 'IN_TRANSIT', 'DELIVERED'];

/* Reader says the paper letter arrived: opens that issue in My Mail. */
export async function letterArrived(env, user, issueId) {
  const db = await getDb(env);
  const id = str(issueId, 60);
  const now = nowIso();
  const d = await db.prepare('SELECT dispatch_id, status FROM dispatches WHERE correspondent_id = ?1 AND issue_id = ?2').bind(user.CORRESPONDENT_ID, id).first();
  if (!d) throw new ApiError('There is no letter on its way for that issue.', 404);
  if (!SHIPPED.includes(d.status)) throw new ApiError('Your letter has not left the post office yet. This opens once it is shipped.', 409);
  await db.batch([
    db.prepare("UPDATE dispatches SET status = 'DELIVERED', delivered_at = COALESCE(delivered_at, ?1) WHERE dispatch_id = ?2").bind(now, d.dispatch_id),
    db.prepare('UPDATE archives SET unlocked_at = ?1 WHERE correspondent_id = ?2 AND issue_id = ?3 AND unlocked_at IS NULL').bind(now, user.CORRESPONDENT_ID, id)
  ]);
  return { success: true };
}

/* Opens sealed letters whose parcel is delivered or was shipped N days ago. Called before My Mail is read. */
export async function autoUnlock(env, correspondentId) {
  const db = await getDb(env);
  const s = await readSettingsPublicSafe(env);
  const days = Math.min(90, Math.max(1, parseInt(s.unlock_days, 10) || 14));
  const now = nowIso();
  const cutoff = new Date(Date.now() - days * 864e5).toISOString();
  await db.prepare(
    `UPDATE archives SET unlocked_at = ?1
      WHERE correspondent_id = ?2 AND unlocked_at IS NULL AND EXISTS (
        SELECT 1 FROM dispatches d WHERE d.correspondent_id = archives.correspondent_id AND d.issue_id = archives.issue_id
          AND (d.delivered_at IS NOT NULL OR (d.dispatched_at IS NOT NULL AND d.dispatched_at <= ?3)))`
  ).bind(now, correspondentId, cutoff).run();
}

/* Gentle notes from the clerk. Never blocking; each can be hidden. */
export async function getMyNudges(env, user) {
  const db = await getDb(env);
  const row = await db.prepare('SELECT birth_date, gender, phone, hobbies, occupation, shopee_username, nudges_hidden FROM users WHERE correspondent_id = ?1').bind(user.CORRESPONDENT_ID).first() || {};
  let hidden = [];
  try { hidden = JSON.parse(row.nudges_hidden || '[]'); } catch (e) { hidden = []; }
  const letters = await getMyLetters(env, user);
  const notes = [];
  const pending = letters.orders.filter((o) => o.status === 'PENDING');
  // <Start> FIRST VISIT: the clerk greets a reader who has not bought anything yet
  if (!letters.orders.length && !letters.paidUntil) notes.push({ key: 'welcome', text: 'Welcome to the Central Office. A first letter is waiting for you in My Mail. When you would like letters every month, buy them on Shopee and bring me the order number under Subscription.', action: 'mail' });
  // <Finish> FIRST VISIT
  if (pending.length) notes.push({ key: 'order-wait', text: 'Your Shopee order ' + pending[0].shopee_order + ' is with the clerk. Your letters are booked as soon as it is confirmed.', action: 'subscription' });
  const rejected = letters.orders.find((o) => o.status === 'REJECTED' && Date.now() - Date.parse(o.decided_at || 0) < 30 * 864e5);
  if (rejected) notes.push({ key: 'order-rej-' + rejected.order_id, text: 'The clerk could not match Shopee order ' + rejected.shopee_order + (rejected.note ? ': ' + rejected.note : '.'), action: 'subscription' });
  if (letters.paidUntil && letters.issuesLeft === 1) notes.push({ key: 'last-' + letters.paidUntil, text: 'The next issue is the last one you have paid for. Book more months on Shopee to keep the letters coming.', action: 'subscription' });
  const sealed = await db.prepare(
    `SELECT a.issue_id, i.issue_number FROM archives a LEFT JOIN issues i ON i.issue_id = a.issue_id
      WHERE a.correspondent_id = ?1 AND a.unlocked_at IS NULL GROUP BY a.issue_id LIMIT 1`
  ).bind(user.CORRESPONDENT_ID).first();
  if (sealed) notes.push({ key: 'sealed-' + sealed.issue_id, text: 'Issue ' + (sealed.issue_number || '') + ' is on its way to you. When the paper letter arrives, tap "My letter arrived" in My Mail to open your copy here.', action: 'mail' });
  if (!row.birth_date) notes.push({ key: 'birthday', text: 'We do not know your birthday yet. Add it in My details and a character may write to you on the day.', action: 'details' });
  const optional = ['gender', 'phone', 'hobbies', 'occupation', 'shopee_username'];
  const filled = optional.filter((k) => String(row[k] || '').trim()).length + (row.birth_date ? 1 : 0);
  return {
    success: true,
    nudges: notes.filter((n) => !hidden.includes(n.key)),
    profile: { filled, total: optional.length + 1 }
  };
}

export async function hideNudge(env, user, key) {
  const db = await getDb(env);
  const row = await db.prepare('SELECT nudges_hidden FROM users WHERE correspondent_id = ?1').bind(user.CORRESPONDENT_ID).first() || {};
  let hidden = [];
  try { hidden = JSON.parse(row.nudges_hidden || '[]'); } catch (e) { hidden = []; }
  const k = str(key, 80);
  if (k && !hidden.includes(k)) hidden.push(k);
  await db.prepare('UPDATE users SET nudges_hidden = ?1 WHERE correspondent_id = ?2').bind(JSON.stringify(hidden.slice(-60)), user.CORRESPONDENT_ID).run();
  return { success: true };
}

/* ---------------------------------------------------------
   STAFF ROOM
   --------------------------------------------------------- */
export async function adminListOrders(env) {
  const db = await getDb(env);
  const { results } = await db.prepare(
    `SELECT o.*, u.name, u.username, u.email, u.shopee_username,
            (SELECT s.paid_until FROM subscriptions s WHERE s.correspondent_id = o.correspondent_id AND s.status = 'ACTIVE' ORDER BY s.created_at DESC LIMIT 1) AS paid_until
       FROM orders o JOIN users u ON u.correspondent_id = o.correspondent_id
      ORDER BY CASE o.status WHEN 'PENDING' THEN 0 ELSE 1 END, o.created_at DESC LIMIT 300`
  ).all();
  return { success: true, orders: results, products: Object.entries(PRODUCTS).map(([key, p]) => ({ key, label: p.label, months: p.months })) };
}

export async function adminDecideOrder(env, input = {}) {
  const db = await getDb(env);
  const order = await db.prepare('SELECT * FROM orders WHERE order_id = ?1').bind(str(input.orderId, 60)).first();
  if (!order) throw new ApiError('That order does not exist.', 404);
  if (order.status !== 'PENDING') throw new ApiError('This order was already ' + order.status.toLowerCase() + '.', 409);
  const now = nowIso();
  if (str(input.decision, 10).toUpperCase() === 'REJECT') {
    await db.prepare("UPDATE orders SET status = 'REJECTED', note = ?1, decided_at = ?2 WHERE order_id = ?3 AND status = 'PENDING'")
      .bind(str(input.note, 300) || null, now, order.order_id).run();
    return adminListOrders(env);
  }
  const productKey = str(input.product, 20).toUpperCase() || order.product;
  const product = PRODUCTS[productKey];
  if (!product) throw new ApiError('Choose what was bought on Shopee.');
  // the paid months continue from the reader's current paid-until month, or start with the next issue
  const sub = await membership(db, order.correspondent_id);
  const upcoming = await upcomingMonth(env);
  const current = sub && sub.status === 'ACTIVE' && sub.paid_until ? sub.paid_until : '';
  const from = current && current >= upcoming ? addMonths(current, 1) : upcoming;
  const to = addMonths(from, product.months - 1);
  const plan = productKey === 'SINGLE' ? 'SINGLE_ISSUE' : 'MONTHLY_LETTER';
  // Claim the order first: if two people confirm at once, only one books the months.
  const claimed = await db.prepare("UPDATE orders SET status = 'CONFIRMED', product = ?1, months = ?2, from_month = ?3, to_month = ?4, note = ?5, decided_at = ?6 WHERE order_id = ?7 AND status = 'PENDING'")
    .bind(productKey, product.months, from, to, str(input.note, 300) || null, now, order.order_id).run();
  if (!claimed.meta.changes) throw new ApiError('This order was already decided.', 409);
  const statements = [];
  if (sub) {
    statements.push(db.prepare("UPDATE subscriptions SET status = 'ACTIVE', plan = ?1, delivery = 'POST', paid_until = ?2, started_at = COALESCE(started_at, ?3) WHERE subscription_id = ?4")
      .bind(plan, to, now, sub.subscription_id));
  } else {
    statements.push(db.prepare("INSERT INTO subscriptions (subscription_id, correspondent_id, plan, delivery, status, paid_until, started_at, created_at) VALUES (?1, ?2, ?3, 'POST', 'ACTIVE', ?4, ?5, ?5)")
      .bind(newId('SUB'), order.correspondent_id, plan, to, now));
  }
  const user = await db.prepare('SELECT name, email FROM users WHERE correspondent_id = ?1').bind(order.correspondent_id).first();
  if (user && user.email) {
    statements.push(db.prepare(
      `INSERT OR IGNORE INTO email_outbox (outbox_id, correspondent_id, issue_id, to_email, subject, body_text, status, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'QUEUED', ?7)`
    ).bind(newId('OUT'), order.correspondent_id, 'NOTE:order:' + order.order_id, user.email,
      'Your letters are booked',
      'Dear ' + user.name + ',\n\nThe Central Office has confirmed your Shopee order ' + order.shopee_order + '.\nYour letters are booked from ' + monthLabel(from) + ' to ' + monthLabel(to) + '.\n\nWith regards,\nNarehate Postal Service', now));
  }
  try {
    await db.batch(statements);
  } catch (error) {
    // The months were not booked: put the order back so it can be confirmed again.
    await db.prepare("UPDATE orders SET status = 'PENDING', decided_at = NULL WHERE order_id = ?1").bind(order.order_id).run();
    throw error;
  }
  return adminListOrders(env);
}
/* <Finish> SHOPEE ORDERS + SEALED LETTERS */
