/*
 * FILE NOTE
 * Careful: subscriptions start PENDING and only ACTIVE ones receive letters. Postal addresses are personal data of subscribers.
 * renewal_at means "paid until". expireSubscriptions() turns ACTIVE rows past that date into EXPIRED; it runs before every read
 * that cares (Pages has no timer). An ACTIVE row with no renewal_at never ends (rows made before 2026-12-21).
 * Used by: functions/api/[[path]].js (member and admin actions).
 */
/* =========================================================
   NAREHATE POSTAL SERVICE
   functions/_lib/correspondence.js
   The subscription letter itself: subscriptions, postal
   addresses, issues, letters, "My Mail", dispatch and the
   monthly run. None of this existed as working code in the
   Apps Script version (only empty sheets).
   ========================================================= */

import { ApiError, addMonths, getDb, newId, nowIso, siteUrl, str } from './util.js';
import { renderIssueEmail, sendEmail, emailReady } from './mail.js';
import { createToken } from './tokens.js';

const DELIVERY = ['EMAIL', 'POST', 'BOTH'];
export const PLAN_MONTHS = [1, 3, 6, 12];
const MAX_SEND_ATTEMPTS = 3;

/* ---------------------------------------------------------
   PAID PERIOD
   --------------------------------------------------------- */
export async function expireSubscriptions(db) {
  await db.prepare(
    `UPDATE subscriptions SET status = 'EXPIRED'
      WHERE status = 'ACTIVE' AND renewal_at IS NOT NULL AND renewal_at != '' AND renewal_at < ?1`
  ).bind(nowIso()).run();
}

/* Add paid months to a subscription and make it ACTIVE. Paid time that is
   left is kept: 1 month bought with 10 days left gives 1 month + 10 days. */
export async function extendSubscription(db, subscriptionId, months, source = 'MANUAL') {
  months = Number(months);
  if (!Number.isInteger(months) || months < 1 || months > 36) throw new ApiError('Months must be a whole number from 1 to 36.');
  const sub = await db.prepare('SELECT * FROM subscriptions WHERE subscription_id = ?1').bind(str(subscriptionId, 60)).first();
  if (!sub) throw new ApiError('That subscription does not exist.', 404);
  const now = nowIso();
  const stillPaid = sub.status === 'ACTIVE' && sub.renewal_at && sub.renewal_at > now;
  const paidUntil = addMonths(stillPaid ? sub.renewal_at : now, months);
  await db.prepare(
    `UPDATE subscriptions SET status = 'ACTIVE', renewal_at = ?1, source = ?2, cancelled_at = NULL,
       started_at = COALESCE(started_at, ?3) WHERE subscription_id = ?4`
  ).bind(paidUntil, str(source, 20), now, sub.subscription_id).run();
  return { subscription_id: sub.subscription_id, renewal_at: paidUntil };
}

/* The reader's current subscription row, or a new PENDING one. */
export async function ensureSubscription(db, correspondentId, delivery = 'EMAIL') {
  const current = await db.prepare(
    "SELECT * FROM subscriptions WHERE correspondent_id = ?1 AND status != 'CANCELLED' ORDER BY created_at DESC LIMIT 1"
  ).bind(correspondentId).first();
  if (current) return current;
  const id = newId('SUB');
  await db.prepare(
    `INSERT INTO subscriptions (subscription_id, correspondent_id, plan, delivery, status, created_at)
     VALUES (?1, ?2, 'MONTHLY_LETTER', ?3, 'PENDING', ?4)`
  ).bind(id, correspondentId, DELIVERY.includes(delivery) ? delivery : 'EMAIL', nowIso()).run();
  return db.prepare('SELECT * FROM subscriptions WHERE subscription_id = ?1').bind(id).first();
}

/* ---------------------------------------------------------
   CORRESPONDENT SIDE (needs a session)
   --------------------------------------------------------- */
export async function getMySubscription(env, user) {
  const db = await getDb(env);
  await expireSubscriptions(db);
  const subscription = await db.prepare(
    "SELECT * FROM subscriptions WHERE correspondent_id = ?1 AND status != 'CANCELLED' ORDER BY created_at DESC LIMIT 1"
  ).bind(user.CORRESPONDENT_ID).first();
  const address = await db.prepare(
    'SELECT * FROM postal_addresses WHERE correspondent_id = ?1 AND is_default = 1 LIMIT 1'
  ).bind(user.CORRESPONDENT_ID).first();
  return { success: true, subscription: subscription || null, address: address || null, shopUrl: env.SHOP_URL || null };
}

function cleanAddress(input = {}) {
  const address = {
    postal_name: str(input.postal_name || input.postalName, 120),
    address: str(input.address, 300),
    city: str(input.city, 100),
    province: str(input.province, 100),
    postal_code: str(input.postal_code || input.postalCode, 20),
    country: str(input.country, 80) || 'Indonesia'
  };
  if (!address.postal_name || !address.address || !address.city) {
    throw new ApiError('Name, street address and city are needed for posted letters.');
  }
  return address;
}

export async function saveMyAddress(env, user, input) {
  const db = await getDb(env);
  const address = cleanAddress(input);
  const now = nowIso();
  const existing = await db.prepare(
    'SELECT address_id FROM postal_addresses WHERE correspondent_id = ?1 AND is_default = 1 LIMIT 1'
  ).bind(user.CORRESPONDENT_ID).first();

  if (existing) {
    await db.prepare(
      `UPDATE postal_addresses SET postal_name=?1, address=?2, city=?3, province=?4, postal_code=?5,
         country=?6, updated_at=?7 WHERE address_id=?8`
    ).bind(address.postal_name, address.address, address.city, address.province,
      address.postal_code, address.country, now, existing.address_id).run();
  } else {
    await db.prepare(
      `INSERT INTO postal_addresses (address_id, correspondent_id, postal_name, address, city, province,
         postal_code, country, is_default, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1, ?9, ?9)`
    ).bind(newId('ADR'), user.CORRESPONDENT_ID, address.postal_name, address.address, address.city,
      address.province, address.postal_code, address.country, now).run();
  }
  return getMySubscription(env, user);
}

/* A new subscription starts as PENDING. Rio switches it to ACTIVE
   in the admin desk (for example after payment), and only ACTIVE
   subscriptions receive the monthly letter. */
export async function startMySubscription(env, user, payload) {
  const db = await getDb(env);
  const delivery = str(payload.delivery).toUpperCase() || 'EMAIL';
  if (!DELIVERY.includes(delivery)) throw new ApiError('Delivery must be EMAIL, POST or BOTH.');
  if (delivery !== 'EMAIL' && payload.address) await saveMyAddress(env, user, payload.address);

  const current = await getMySubscription(env, user);
  if (delivery !== 'EMAIL' && !current.address) {
    throw new ApiError('Please add a postal address for posted letters.');
  }
  if (current.subscription) {
    // An expired subscription asks again: it goes back to PENDING until a new payment.
    await db.prepare(
      "UPDATE subscriptions SET delivery = ?1, status = CASE WHEN status = 'EXPIRED' THEN 'PENDING' ELSE status END WHERE subscription_id = ?2"
    ).bind(delivery, current.subscription.subscription_id).run();
  } else {
    await db.prepare(
      `INSERT INTO subscriptions (subscription_id, correspondent_id, plan, delivery, status, created_at)
       VALUES (?1, ?2, 'MONTHLY_LETTER', ?3, 'PENDING', ?4)`
    ).bind(newId('SUB'), user.CORRESPONDENT_ID, delivery, nowIso()).run();
  }
  return getMySubscription(env, user);
}

export async function cancelMySubscription(env, user) {
  const db = await getDb(env);
  await db.prepare(
    "UPDATE subscriptions SET status = 'CANCELLED', cancelled_at = ?1 WHERE correspondent_id = ?2 AND status != 'CANCELLED'"
  ).bind(nowIso(), user.CORRESPONDENT_ID).run();
  return getMySubscription(env, user);
}

export async function getMyMail(env, user) {
  const db = await getDb(env);
  const { results } = await db.prepare(
    `SELECT a.archive_id, a.issue_id, a.letter_id, a.title, a.date, a.read_at,
            i.issue_number, i.title AS issue_title
       FROM archives a LEFT JOIN issues i ON i.issue_id = a.issue_id
      WHERE a.correspondent_id = ?1
      ORDER BY a.created_at DESC LIMIT 200`
  ).bind(user.CORRESPONDENT_ID).all();
  return { success: true, mail: results };
}

export async function readMyLetter(env, user, archiveId) {
  const db = await getDb(env);
  const row = await db.prepare(
    `SELECT a.archive_id, a.read_at, a.date, l.letter_id, l.title, l.type, l.body,
            c.name AS character_name, c.role AS character_role, loc.name AS location_name,
            i.issue_number, i.title AS issue_title
       FROM archives a
       JOIN letters l ON l.letter_id = a.letter_id
       LEFT JOIN issues i ON i.issue_id = l.issue_id
       LEFT JOIN characters c ON c.character_id = l.character_id
       LEFT JOIN locations loc ON loc.location_id = l.location_id
      WHERE a.archive_id = ?1 AND a.correspondent_id = ?2`
  ).bind(str(archiveId, 60), user.CORRESPONDENT_ID).first();
  if (!row) throw new ApiError('That letter is not in your registry.', 404);
  if (!row.read_at) {
    await db.prepare('UPDATE archives SET read_at = ?1 WHERE archive_id = ?2').bind(nowIso(), row.archive_id).run();
  }
  return { success: true, letter: row };
}

export async function getMyDispatches(env, user) {
  const db = await getDb(env);
  const { results } = await db.prepare(
    `SELECT d.dispatch_id, d.status, d.prepared_at, d.dispatched_at, d.delivered_at, d.tracking_code,
            i.issue_number, i.title AS issue_title
       FROM dispatches d LEFT JOIN issues i ON i.issue_id = d.issue_id
      WHERE d.correspondent_id = ?1 ORDER BY d.prepared_at DESC LIMIT 50`
  ).bind(user.CORRESPONDENT_ID).all();
  return { success: true, dispatches: results };
}

export async function getPublicNotices(env) {
  const db = await getDb(env);
  const { results } = await db.prepare(
    `SELECT notice_id, title, category, content, published_at FROM notices
      WHERE status = 'ACTIVE' AND (expires_at IS NULL OR expires_at = '' OR expires_at > ?1)
      ORDER BY published_at DESC LIMIT 30`
  ).bind(nowIso()).all();
  return { success: true, notices: results };
}

/* ---------------------------------------------------------
   ADMIN DESK (needs ADMIN_TOKEN)
   --------------------------------------------------------- */
export async function adminOverview(env) {
  const db = await getDb(env);
  await expireSubscriptions(db);
  const count = async (sql, ...args) => ((await db.prepare(sql).bind(...args).first()) || {}).n || 0;
  const in14 = new Date(Date.now() + 14 * 86400000).toISOString();
  return {
    success: true,
    emailReady: emailReady(env),
    counts: {
      correspondents: await count('SELECT COUNT(*) AS n FROM users'),
      activeSubscriptions: await count("SELECT COUNT(*) AS n FROM subscriptions WHERE status = 'ACTIVE'"),
      pendingSubscriptions: await count("SELECT COUNT(*) AS n FROM subscriptions WHERE status = 'PENDING'"),
      issues: await count('SELECT COUNT(*) AS n FROM issues'),
      letters: await count('SELECT COUNT(*) AS n FROM letters'),
      queuedEmails: await count("SELECT COUNT(*) AS n FROM email_outbox WHERE status = 'QUEUED'"),
      endingSoon: await count("SELECT COUNT(*) AS n FROM subscriptions WHERE status = 'ACTIVE' AND renewal_at != '' AND renewal_at <= ?1", in14),
      noEndDate: await count("SELECT COUNT(*) AS n FROM subscriptions WHERE status = 'ACTIVE' AND (renewal_at IS NULL OR renewal_at = '')"),
      unmatchedShopee: await count("SELECT COUNT(*) AS n FROM shopee_orders WHERE link_status = 'UNMATCHED'"),
      errorsThisWeek: await count('SELECT COUNT(*) AS n FROM error_log WHERE at > ?1', new Date(Date.now() - 7 * 86400000).toISOString())
    }
  };
}

export async function adminListIssues(env) {
  const db = await getDb(env);
  const issues = (await db.prepare('SELECT * FROM issues ORDER BY issue_number DESC').all()).results;
  const letters = (await db.prepare('SELECT * FROM letters ORDER BY issue_id, published_at').all()).results;
  return { success: true, issues, letters };
}

export async function adminSaveIssue(env, input = {}) {
  const db = await getDb(env);
  const issue = {
    issue_id: str(input.issue_id, 60) || newId('ISS'),
    issue_number: str(input.issue_number, 10),
    title: str(input.title, 200),
    description: str(input.description, 2000),
    release_date: str(input.release_date, 10),
    status: str(input.status, 20).toUpperCase() || 'DRAFT',
    hero_image: str(input.hero_image, 500),
    price: str(input.price, 50),
    shop_url: str(input.shop_url, 500),
    cta_label: str(input.cta_label, 80)
  };
  if (!issue.issue_number || !issue.title) throw new ApiError('Issue number and title are required.');
  await db.prepare(
    `INSERT INTO issues (issue_id, issue_number, title, description, release_date, status, hero_image, price, shop_url, cta_label)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
     ON CONFLICT(issue_id) DO UPDATE SET issue_number=?2, title=?3, description=?4, release_date=?5,
       status=?6, hero_image=?7, price=?8, shop_url=?9, cta_label=?10`
  ).bind(issue.issue_id, issue.issue_number, issue.title, issue.description, issue.release_date,
    issue.status, issue.hero_image, issue.price, issue.shop_url, issue.cta_label).run();
  return { success: true, issue };
}

export async function adminSaveLetter(env, input = {}) {
  const db = await getDb(env);
  const letter = {
    letter_id: str(input.letter_id, 60) || newId('LTR'),
    issue_id: str(input.issue_id, 60),
    character_id: str(input.character_id, 60) || null,
    location_id: str(input.location_id, 60) || null,
    title: str(input.title, 200),
    type: str(input.type, 30).toUpperCase() || 'LETTER',
    body: String(input.body ?? '').slice(0, 50000),
    status: str(input.status, 20).toUpperCase() || 'DRAFT'
  };
  if (!letter.issue_id || !letter.title) throw new ApiError('Issue and title are required.');
  const issue = await db.prepare('SELECT issue_id FROM issues WHERE issue_id = ?1').bind(letter.issue_id).first();
  if (!issue) throw new ApiError('That issue does not exist.');
  await db.prepare(
    `INSERT INTO letters (letter_id, issue_id, character_id, location_id, title, type, body, published_at, status)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
     ON CONFLICT(letter_id) DO UPDATE SET issue_id=?2, character_id=?3, location_id=?4, title=?5,
       type=?6, body=?7, published_at=COALESCE(letters.published_at, ?8), status=?9`
  ).bind(letter.letter_id, letter.issue_id, letter.character_id, letter.location_id, letter.title,
    letter.type, letter.body, letter.status === 'PUBLISHED' ? nowIso() : null, letter.status).run();
  return { success: true, letter };
}

export async function adminListSubscriptions(env) {
  const db = await getDb(env);
  await expireSubscriptions(db);
  const { results } = await db.prepare(
    `SELECT s.subscription_id, s.status, s.delivery, s.started_at, s.renewal_at, s.source, s.current_issue, s.created_at,
            u.correspondent_id, u.name, u.username, u.email, u.email_verified_at,
            a.city, a.country
       FROM subscriptions s
       JOIN users u ON u.correspondent_id = s.correspondent_id
       LEFT JOIN postal_addresses a ON a.correspondent_id = s.correspondent_id AND a.is_default = 1
      ORDER BY s.created_at DESC LIMIT 500`
  ).all();
  return { success: true, subscriptions: results };
}

export async function adminExtendSubscription(env, subscriptionId, months) {
  const db = await getDb(env);
  const result = await extendSubscription(db, subscriptionId, months, 'MANUAL');
  return { ...(await adminListSubscriptions(env)), extended: result };
}

/* Fix a "paid until" date by hand (empty = no end date). */
export async function adminSetPaidUntil(env, subscriptionId, date) {
  const db = await getDb(env);
  const value = str(date, 10);
  if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new ApiError('Use a date like 2027-03-31.');
  await db.prepare(
    `UPDATE subscriptions SET renewal_at = ?1,
       status = CASE WHEN status = 'EXPIRED' AND (?1 IS NULL OR ?1 > ?2) THEN 'ACTIVE' ELSE status END
     WHERE subscription_id = ?3`
  ).bind(value ? value + 'T23:59:59.000Z' : null, nowIso(), str(subscriptionId, 60)).run();
  return adminListSubscriptions(env);
}

export async function adminSetSubscriptionStatus(env, subscriptionId, status) {
  const db = await getDb(env);
  status = str(status, 20).toUpperCase();
  if (!['PENDING', 'ACTIVE', 'INACTIVE', 'EXPIRED', 'CANCELLED'].includes(status)) throw new ApiError('Unknown status.');
  await db.prepare(
    `UPDATE subscriptions SET status = ?1,
       started_at = CASE WHEN ?1 = 'ACTIVE' AND started_at IS NULL THEN ?2 ELSE started_at END,
       cancelled_at = CASE WHEN ?1 = 'CANCELLED' THEN ?2 ELSE cancelled_at END
     WHERE subscription_id = ?3`
  ).bind(status, nowIso(), str(subscriptionId, 60)).run();
  return adminListSubscriptions(env);
}

/* ---------------------------------------------------------
   MONTHLY RUN
   For one issue and every ACTIVE subscription:
     1. put each PUBLISHED letter into the correspondent's My Mail
     2. create a dispatch row for posted letters (POST / BOTH)
     3. queue one email (EMAIL / BOTH)
   Safe to run twice: existing rows are skipped.
   It never sends an email by itself.
   --------------------------------------------------------- */
export async function adminPrepareIssue(env, issueId) {
  const db = await getDb(env);
  const issue = await db.prepare('SELECT * FROM issues WHERE issue_id = ?1').bind(str(issueId, 60)).first();
  if (!issue) throw new ApiError('That issue does not exist.', 404);
  await expireSubscriptions(db);

  const letters = (await db.prepare(
    "SELECT * FROM letters WHERE issue_id = ?1 AND status = 'PUBLISHED' ORDER BY published_at"
  ).bind(issue.issue_id).all()).results;
  if (!letters.length) throw new ApiError('This issue has no published letters yet.');

  const subscribers = (await db.prepare(
    `SELECT s.subscription_id, s.delivery, u.correspondent_id, u.name, u.email,
            (SELECT address_id FROM postal_addresses a WHERE a.correspondent_id = u.correspondent_id AND a.is_default = 1) AS address_id
       FROM subscriptions s JOIN users u ON u.correspondent_id = s.correspondent_id
      WHERE s.status = 'ACTIVE' AND u.status = 'ACTIVE'`
  ).all()).results;

  const now = nowIso();
  const today = now.slice(0, 10);
  const summary = { subscribers: subscribers.length, mailItems: 0, dispatches: 0, emailsQueued: 0, missingAddress: 0, missingEmail: 0 };

  for (const sub of subscribers) {
    const statements = [];
    for (const letter of letters) {
      statements.push(db.prepare(
        `INSERT OR IGNORE INTO archives (archive_id, correspondent_id, issue_id, letter_id, type, title, date, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`
      ).bind(newId('ARC'), sub.correspondent_id, issue.issue_id, letter.letter_id, letter.type, letter.title, today, now));
    }
    if (sub.delivery === 'POST' || sub.delivery === 'BOTH') {
      if (sub.address_id) {
        statements.push(db.prepare(
          `INSERT OR IGNORE INTO dispatches (dispatch_id, correspondent_id, subscription_id, issue_id, address_id, status, prepared_at)
           VALUES (?1, ?2, ?3, ?4, ?5, 'PREPARING', ?6)`
        ).bind(newId('DSP'), sub.correspondent_id, sub.subscription_id, issue.issue_id, sub.address_id, now));
        summary.dispatches++;
      } else {
        summary.missingAddress++;
      }
    }
    if (sub.delivery === 'EMAIL' || sub.delivery === 'BOTH') {
      if (sub.email) {
        const already = await db.prepare('SELECT 1 FROM email_outbox WHERE correspondent_id = ?1 AND issue_id = ?2')
          .bind(sub.correspondent_id, issue.issue_id).first();
        const unsubscribeUrl = already || !siteUrl(env) ? ''
          : siteUrl(env) + '/account.html#unsubscribe=' + (await createToken(db, sub.correspondent_id, 'UNSUBSCRIBE'));
        const email = renderIssueEmail(env, issue, letters, sub, unsubscribeUrl);
        statements.push(db.prepare(
          `INSERT OR IGNORE INTO email_outbox (outbox_id, correspondent_id, issue_id, to_email, subject, body_text, status, created_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'QUEUED', ?7)`
        ).bind(newId('OUT'), sub.correspondent_id, issue.issue_id, sub.email, email.subject, email.text, now));
        summary.emailsQueued++;
      } else {
        summary.missingEmail++;
      }
    }
    statements.push(db.prepare('UPDATE subscriptions SET current_issue = ?1 WHERE subscription_id = ?2')
      .bind(issue.issue_number, sub.subscription_id));
    await db.batch(statements);
    summary.mailItems += letters.length;
  }
  return { success: true, issue: { issue_id: issue.issue_id, issue_number: issue.issue_number, title: issue.title }, summary };
}

export async function adminListOutbox(env) {
  const db = await getDb(env);
  const { results } = await db.prepare(
    'SELECT outbox_id, issue_id, to_email, subject, status, error, attempts, created_at, sent_at FROM email_outbox ORDER BY created_at DESC LIMIT 300'
  ).all();
  return { success: true, emailReady: emailReady(env), outbox: results };
}

export async function adminSendQueued(env, limit = 25) {
  if (!emailReady(env)) {
    return { success: false, sent: 0, error: 'Email sending is switched off. See "Email sending" in the README.' };
  }
  const db = await getDb(env);
  const queued = (await db.prepare(
    `SELECT * FROM email_outbox
      WHERE status = 'QUEUED' OR (status = 'FAILED' AND attempts < ?2)
      ORDER BY attempts, created_at LIMIT ?1`
  ).bind(Math.min(Number(limit) || 25, 50), MAX_SEND_ATTEMPTS).all()).results;
  let sent = 0, failed = 0;
  for (const item of queued) {
    try {
      const unsubscribe = /(https:\/\/\S+#unsubscribe=[0-9a-f]+)/.exec(item.body_text || '');
      await sendEmail(env, {
        to: item.to_email, subject: item.subject, text: item.body_text,
        headers: unsubscribe ? { 'List-Unsubscribe': '<' + unsubscribe[1] + '>' } : undefined
      });
      await db.prepare("UPDATE email_outbox SET status = 'SENT', sent_at = ?1, error = NULL, attempts = attempts + 1 WHERE outbox_id = ?2")
        .bind(nowIso(), item.outbox_id).run();
      sent++;
    } catch (error) {
      await db.prepare("UPDATE email_outbox SET status = 'FAILED', error = ?1, attempts = attempts + 1 WHERE outbox_id = ?2")
        .bind(String(error.message || error).slice(0, 500), item.outbox_id).run();
      failed++;
    }
  }
  const left = await db.prepare(
    "SELECT COUNT(*) AS n FROM email_outbox WHERE status = 'QUEUED' OR (status = 'FAILED' AND attempts < ?1)"
  ).bind(MAX_SEND_ATTEMPTS).first();
  return { success: true, sent, failed, remaining: Number(left && left.n) || 0 };
}

export async function adminUpdateDispatch(env, input = {}) {
  const db = await getDb(env);
  const status = str(input.status, 20).toUpperCase();
  const allowed = ['PREPARING', 'PACKED', 'DISPATCHED', 'IN_TRANSIT', 'DELIVERED'];
  if (!allowed.includes(status)) throw new ApiError('Unknown dispatch status.');
  const now = nowIso();
  await db.prepare(
    `UPDATE dispatches SET status = ?1, tracking_code = COALESCE(NULLIF(?2, ''), tracking_code),
       dispatched_at = CASE WHEN ?1 = 'DISPATCHED' AND dispatched_at IS NULL THEN ?3 ELSE dispatched_at END,
       delivered_at = CASE WHEN ?1 = 'DELIVERED' THEN ?3 ELSE delivered_at END
     WHERE dispatch_id = ?4`
  ).bind(status, str(input.tracking_code, 80), now, str(input.dispatch_id, 60)).run();
  return adminListDispatches(env);
}

export async function adminListDispatches(env) {
  const db = await getDb(env);
  const { results } = await db.prepare(
    `SELECT d.dispatch_id, d.status, d.prepared_at, d.dispatched_at, d.delivered_at, d.tracking_code,
            i.issue_number, u.name, a.postal_name, a.address, a.city, a.province, a.postal_code, a.country
       FROM dispatches d
       LEFT JOIN issues i ON i.issue_id = d.issue_id
       LEFT JOIN users u ON u.correspondent_id = d.correspondent_id
       LEFT JOIN postal_addresses a ON a.address_id = d.address_id
      ORDER BY d.prepared_at DESC LIMIT 500`
  ).all();
  return { success: true, dispatches: results };
}

export async function adminSaveNotice(env, input = {}) {
  const db = await getDb(env);
  const notice = {
    notice_id: str(input.notice_id, 60) || newId('NTC'),
    title: str(input.title, 200),
    category: str(input.category, 60),
    content: str(input.content, 5000),
    expires_at: str(input.expires_at, 30) || null,
    status: str(input.status, 20).toUpperCase() || 'ACTIVE'
  };
  if (!notice.title) throw new ApiError('Notice title is required.');
  await db.prepare(
    `INSERT INTO notices (notice_id, title, category, content, published_at, expires_at, status)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
     ON CONFLICT(notice_id) DO UPDATE SET title=?2, category=?3, content=?4, expires_at=?6, status=?7`
  ).bind(notice.notice_id, notice.title, notice.category, notice.content, nowIso(), notice.expires_at, notice.status).run();
  return { success: true, notice };
}

/* ---------------------------------------------------------
   TOWN CONTENT (for the Map Room, the Museum and Central
   Dispatch). Public: no personal data here.
   --------------------------------------------------------- */
export async function getPublicIssues(env) {
  const db = await getDb(env);
  const { results } = await db.prepare(
    `SELECT i.issue_id, i.issue_number, i.title, i.description, i.release_date, i.status, i.hero_image, i.price, i.shop_url, i.cta_label,
            (SELECT COUNT(*) FROM letters l WHERE l.issue_id = i.issue_id AND l.status = 'PUBLISHED') AS letter_count
       FROM issues i WHERE i.status IN ('PUBLISHED', 'ARCHIVED') ORDER BY i.issue_number DESC LIMIT 60`
  ).all();
  return { success: true, issues: results, shopUrl: env.SHOP_URL || null };
}

export async function getPublicTown(env) {
  const db = await getDb(env);
  const characters = (await db.prepare(
    "SELECT character_id, name, role, description FROM characters WHERE status = 'ACTIVE' ORDER BY name LIMIT 200"
  ).all()).results;
  const locations = (await db.prepare(
    "SELECT location_id, name, type, description FROM locations WHERE status = 'ACTIVE' ORDER BY name LIMIT 200"
  ).all()).results;
  return { success: true, characters, locations };
}

export async function adminListTown(env) {
  const db = await getDb(env);
  return {
    success: true,
    characters: (await db.prepare('SELECT * FROM characters ORDER BY name').all()).results,
    locations: (await db.prepare('SELECT * FROM locations ORDER BY name').all()).results
  };
}

export async function adminSaveCharacter(env, input = {}) {
  const db = await getDb(env);
  const row = {
    character_id: str(input.character_id, 60) || newId('CHR'),
    name: str(input.name, 120),
    role: str(input.role, 120),
    description: str(input.description, 3000),
    status: str(input.status, 20).toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE'
  };
  if (!row.name) throw new ApiError('Name is required.');
  await db.prepare(
    `INSERT INTO characters (character_id, name, role, description, status, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
     ON CONFLICT(character_id) DO UPDATE SET name=?2, role=?3, description=?4, status=?5`
  ).bind(row.character_id, row.name, row.role, row.description, row.status, nowIso()).run();
  return { success: true, character: row };
}

export async function adminSaveLocation(env, input = {}) {
  const db = await getDb(env);
  const row = {
    location_id: str(input.location_id, 60) || newId('LOC'),
    name: str(input.name, 120),
    type: str(input.type, 60),
    description: str(input.description, 3000),
    status: str(input.status, 20).toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE'
  };
  if (!row.name) throw new ApiError('Name is required.');
  await db.prepare(
    `INSERT INTO locations (location_id, name, type, description, status, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
     ON CONFLICT(location_id) DO UPDATE SET name=?2, type=?3, description=?4, status=?5`
  ).bind(row.location_id, row.name, row.type, row.description, row.status, nowIso()).run();
  return { success: true, location: row };
}

export async function adminListNotices(env) {
  const db = await getDb(env);
  return { success: true, notices: (await db.prepare('SELECT * FROM notices ORDER BY published_at DESC LIMIT 100').all()).results };
}
