/*
 * FILE NOTE
 * Careful: subscriptions start PENDING and only ACTIVE ones receive letters. Postal addresses are personal data of subscribers.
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

import { ApiError, getDb, newId, nowIso, str } from './util.js';
import { renderIssueEmail, sendEmail, emailReady } from './mail.js';
import { paymentInfo, grantWelcomeLetter, paymentReference } from './studio.js';
import { autoUnlock } from './orders.js';

const DELIVERY = ['EMAIL', 'POST', 'BOTH'];

/* ---------------------------------------------------------
   CORRESPONDENT SIDE (needs a session)
   --------------------------------------------------------- */
export async function getMySubscription(env, user) {
  const db = await getDb(env);
  const subscription = await db.prepare(
    "SELECT * FROM subscriptions WHERE correspondent_id = ?1 AND status != 'CANCELLED' ORDER BY created_at DESC LIMIT 1"
  ).bind(user.CORRESPONDENT_ID).first();
  const address = await db.prepare(
    'SELECT * FROM postal_addresses WHERE correspondent_id = ?1 AND is_default = 1 LIMIT 1'
  ).bind(user.CORRESPONDENT_ID).first();
  // <Start> PAYMENTS: bank-transfer details and reference code for the Teller
  const payment = subscription ? await paymentInfo(env, user, subscription) : null;
  return { success: true, subscription: subscription || null, address: address || null, payment };
  // <Finish> PAYMENTS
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
  // <Start> PAYMENTS: plan choice (monthly or one single issue)
  const plan = str(payload.plan).toUpperCase() === 'SINGLE_ISSUE' ? 'SINGLE_ISSUE' : 'MONTHLY_LETTER';
  if (current.subscription) {
    await db.prepare('UPDATE subscriptions SET delivery = ?1, plan = ?2 WHERE subscription_id = ?3')
      .bind(delivery, plan, current.subscription.subscription_id).run();
  } else {
    await db.prepare(
      `INSERT INTO subscriptions (subscription_id, correspondent_id, plan, delivery, status, created_at)
       VALUES (?1, ?2, ?3, ?4, 'PENDING', ?5)`
    ).bind(newId('SUB'), user.CORRESPONDENT_ID, plan, delivery, nowIso()).run();
  }
  // <Finish> PAYMENTS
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
  await grantWelcomeLetter(env, user.CORRESPONDENT_ID); // <Start>/<Finish> WELCOME LETTER
  await autoUnlock(env, user.CORRESPONDENT_ID); // <Start>/<Finish> SEALED LETTERS
  const { results } = await db.prepare(
    `SELECT a.archive_id, a.issue_id, a.letter_id, a.title, a.date, a.read_at, a.unlocked_at,
            i.issue_number, i.title AS issue_title, i.hero_image AS issue_cover,
            (SELECT d.status FROM dispatches d WHERE d.correspondent_id = a.correspondent_id AND d.issue_id = a.issue_id LIMIT 1) AS parcel_status
       FROM archives a LEFT JOIN issues i ON i.issue_id = a.issue_id
      WHERE a.correspondent_id = ?1
      ORDER BY a.created_at DESC LIMIT 200`
  ).bind(user.CORRESPONDENT_ID).all();
  return { success: true, mail: results };
}

export async function readMyLetter(env, user, archiveId) {
  const db = await getDb(env);
  const row = await db.prepare(
    `SELECT a.archive_id, a.read_at, a.date, a.unlocked_at, a.issue_id, l.letter_id, l.title, l.type, l.body, l.audio_url,
            c.name AS character_name, c.role AS character_role, loc.name AS location_name,
            i.issue_number, i.title AS issue_title, i.hero_image AS issue_cover
       FROM archives a
       JOIN letters l ON l.letter_id = a.letter_id
       LEFT JOIN issues i ON i.issue_id = l.issue_id
       LEFT JOIN characters c ON c.character_id = l.character_id
       LEFT JOIN locations loc ON loc.location_id = l.location_id
      WHERE a.archive_id = ?1 AND a.correspondent_id = ?2`
  ).bind(str(archiveId, 60), user.CORRESPONDENT_ID).first();
  if (!row) throw new ApiError('That letter is not in your registry.', 404);
  // <Start> SEALED LETTERS: the text stays sealed until the paper letter has arrived
  if (!row.unlocked_at) {
    return { success: true, letter: { archive_id: row.archive_id, issue_id: row.issue_id, title: row.title, issue_number: row.issue_number, issue_title: row.issue_title, issue_cover: row.issue_cover, sealed: true } };
  }
  // <Finish> SEALED LETTERS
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
      WHERE status = 'ACTIVE' AND (expires_at IS NULL OR expires_at = '' OR substr(expires_at, 1, 10) >= substr(?1, 1, 10))
      ORDER BY published_at DESC LIMIT 30`
  ).bind(nowIso()).all();
  return { success: true, notices: results };
}

/* ---------------------------------------------------------
   ADMIN DESK (needs ADMIN_TOKEN)
   --------------------------------------------------------- */
export async function adminOverview(env) {
  const db = await getDb(env);
  const count = async (sql) => ((await db.prepare(sql).first()) || {}).n || 0;
  return {
    success: true,
    emailReady: emailReady(env),
    counts: {
      correspondents: await count('SELECT COUNT(*) AS n FROM users'),
      activeSubscriptions: await count("SELECT COUNT(*) AS n FROM subscriptions WHERE status = 'ACTIVE'"),
      pendingSubscriptions: await count("SELECT COUNT(*) AS n FROM subscriptions WHERE status = 'PENDING'"),
      pendingOrders: await count("SELECT COUNT(*) AS n FROM orders WHERE status = 'PENDING'"), // <Start>/<Finish> SHOPEE
      issues: await count('SELECT COUNT(*) AS n FROM issues'),
      letters: await count('SELECT COUNT(*) AS n FROM letters'),
      queuedEmails: await count("SELECT COUNT(*) AS n FROM email_outbox WHERE status = 'QUEUED'")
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
  const { results } = await db.prepare(
    `SELECT s.subscription_id, s.status, s.delivery, s.plan, s.paid_claimed_at, s.paid_until, s.started_at, s.current_issue, s.created_at,
            u.correspondent_id, u.name, u.username, u.email,
            a.city, a.country
       FROM subscriptions s
       JOIN users u ON u.correspondent_id = s.correspondent_id
       LEFT JOIN postal_addresses a ON a.correspondent_id = s.correspondent_id AND a.is_default = 1
      ORDER BY s.created_at DESC LIMIT 500`
  ).all();
  for (const r of results) r.reference = paymentReference(r.correspondent_id);
  return { success: true, subscriptions: results };
}

export async function adminSetSubscriptionStatus(env, subscriptionId, status) {
  const db = await getDb(env);
  status = str(status, 20).toUpperCase();
  if (!['PENDING', 'ACTIVE', 'INACTIVE', 'CANCELLED'].includes(status)) throw new ApiError('Unknown status.');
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

  const letters = (await db.prepare(
    "SELECT * FROM letters WHERE issue_id = ?1 AND status = 'PUBLISHED' ORDER BY published_at"
  ).bind(issue.issue_id).all()).results;
  if (!letters.length) throw new ApiError('This issue has no published letters yet.');

  // <Start> PAID-UNTIL: everyone paid up to this issue's month gets it (paper via Shopee, sealed copy in My Mail)
  const issueMonth = String(issue.release_date || nowIso()).slice(0, 7);
  const subscribers = (await db.prepare(
    `SELECT s.subscription_id, s.paid_until, u.correspondent_id, u.name, u.email
       FROM subscriptions s JOIN users u ON u.correspondent_id = s.correspondent_id
      WHERE s.status = 'ACTIVE' AND u.status = 'ACTIVE' AND s.paid_until IS NOT NULL AND s.paid_until >= ?1`
  ).bind(issueMonth).all()).results;

  const now = nowIso();
  const today = now.slice(0, 10);
  const summary = { subscribers: subscribers.length, mailItems: 0, dispatches: 0, emailsQueued: 0, lastIssue: 0, month: issueMonth };

  for (const sub of subscribers) {
    const statements = [];
    for (const letter of letters) {
      statements.push(db.prepare(
        `INSERT OR IGNORE INTO archives (archive_id, correspondent_id, issue_id, letter_id, type, title, date, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`
      ).bind(newId('ARC'), sub.correspondent_id, issue.issue_id, letter.letter_id, letter.type, letter.title, today, now));
    }
    statements.push(db.prepare(
      `INSERT OR IGNORE INTO dispatches (dispatch_id, correspondent_id, subscription_id, issue_id, status, prepared_at)
       VALUES (?1, ?2, ?3, ?4, 'PREPARING', ?5)`
    ).bind(newId('DSP'), sub.correspondent_id, sub.subscription_id, issue.issue_id, now));
    summary.dispatches++;
    if (sub.email) {
      const last = sub.paid_until === issueMonth;
      if (last) summary.lastIssue++;
      statements.push(db.prepare(
        `INSERT OR IGNORE INTO email_outbox (outbox_id, correspondent_id, issue_id, to_email, subject, body_text, status, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'QUEUED', ?7)`
      ).bind(newId('OUT'), sub.correspondent_id, issue.issue_id, sub.email,
        'Issue ' + issue.issue_number + ' is on its way',
        'Dear ' + sub.name + ',\n\nIssue ' + issue.issue_number + (issue.title ? ' (' + issue.title + ')' : '') + ' is being prepared and will reach you by post.\nWhen it arrives, tap "My letter arrived" in My Mail to open your copy online.' +
        (last ? '\n\nThis is the last issue you have paid for. Book more months on Shopee to keep the letters coming.' : '') +
        '\n\nWith regards,\nNarehate Postal Service', now));
      summary.emailsQueued++;
    }
    statements.push(db.prepare('UPDATE subscriptions SET current_issue = ?1 WHERE subscription_id = ?2')
      .bind(issue.issue_number, sub.subscription_id));
    await db.batch(statements);
    summary.mailItems += letters.length;
  }
  // <Finish> PAID-UNTIL
  return { success: true, issue: { issue_id: issue.issue_id, issue_number: issue.issue_number, title: issue.title }, summary };
}

export async function adminListOutbox(env) {
  const db = await getDb(env);
  const { results } = await db.prepare(
    'SELECT outbox_id, issue_id, to_email, subject, status, error, created_at, sent_at FROM email_outbox ORDER BY created_at DESC LIMIT 300'
  ).all();
  return { success: true, emailReady: emailReady(env), outbox: results };
}

export async function adminSendQueued(env, limit = 25) {
  if (!emailReady(env)) {
    return { success: false, sent: 0, error: 'Email sending is switched off. See "Email sending" in the README.' };
  }
  const db = await getDb(env);
  const queued = (await db.prepare(
    "SELECT * FROM email_outbox WHERE status = 'QUEUED' ORDER BY created_at LIMIT ?1"
  ).bind(Math.min(Number(limit) || 25, 50)).all()).results;
  let sent = 0, failed = 0;
  for (const item of queued) {
    try {
      await sendEmail(env, { to: item.to_email, subject: item.subject, text: item.body_text });
      await db.prepare("UPDATE email_outbox SET status = 'SENT', sent_at = ?1, error = NULL WHERE outbox_id = ?2")
        .bind(nowIso(), item.outbox_id).run();
      sent++;
    } catch (error) {
      await db.prepare("UPDATE email_outbox SET status = 'FAILED', error = ?1 WHERE outbox_id = ?2")
        .bind(String(error.message || error).slice(0, 500), item.outbox_id).run();
      failed++;
    }
  }
  return { success: true, sent, failed, remaining: Math.max(0, queued.length - sent - failed) };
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
  if (status === 'DELIVERED') { // <Start>/<Finish> SEALED LETTERS: delivered opens the digital copy
    await db.prepare(
      `UPDATE archives SET unlocked_at = ?1 WHERE unlocked_at IS NULL AND EXISTS (
         SELECT 1 FROM dispatches d WHERE d.dispatch_id = ?2 AND d.correspondent_id = archives.correspondent_id AND d.issue_id = archives.issue_id)`
    ).bind(now, str(input.dispatch_id, 60)).run();
  }
  return adminListDispatches(env);
}

export async function adminListDispatches(env) {
  const db = await getDb(env);
  const { results } = await db.prepare(
    `SELECT d.dispatch_id, d.status, d.prepared_at, d.dispatched_at, d.delivered_at, d.tracking_code,
            i.issue_number, u.name, u.username, u.email, u.shopee_username
       FROM dispatches d
       LEFT JOIN issues i ON i.issue_id = d.issue_id
       LEFT JOIN users u ON u.correspondent_id = d.correspondent_id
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
