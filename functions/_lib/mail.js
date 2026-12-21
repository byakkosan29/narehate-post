/*
 * FILE NOTE
 * Careful: email sending stays OFF until EMAIL_SENDING_ENABLED is "true" and RESEND_API_KEY and EMAIL_FROM are set in Cloudflare.
 * The API key is a secret and must never appear in code. To change email service, change sendEmail() only.
 */
/* =========================================================
   NAREHATE POSTAL SERVICE
   functions/_lib/mail.js
   Monthly letter email: the text, and the one place that
   talks to an email service.

   Sending is OFF until all of these are set in Cloudflare:
     EMAIL_SENDING_ENABLED = "true"
     RESEND_API_KEY        = (secret, from resend.com)
     EMAIL_FROM            = e.g. "Narehate Postal Service <post@yourdomain.com>"
   To use another service, change sendEmail() only.
   ========================================================= */

export function emailReady(env) {
  return env.EMAIL_SENDING_ENABLED === 'true' && !!env.RESEND_API_KEY && !!env.EMAIL_FROM;
}

export function renderIssueEmail(env, issue, letters, subscriber, unsubscribeUrl = '') {
  const site = (env.SITE_URL || '').replace(/\/$/, '');
  const greetingName = subscriber.name || 'Correspondent';
  const list = letters.map(l => '  - ' + l.title).join('\n');
  const subject = `Narehate Post · Issue ${issue.issue_number}: ${issue.title}`;
  const text =
`Dear ${greetingName},

The Narehate Postal Service has received new correspondence for you.

Issue ${issue.issue_number}: ${issue.title}
${issue.description ? '\n' + issue.description + '\n' : ''}
In this month's post:
${list}

${site ? 'Open your letters at the Teller: ' + site + '\n\n' : ''}Correspondence from somewhere that never existed.
Narehate Postal Service

You receive this because you subscribed to the Narehate monthly letter.
${unsubscribeUrl ? 'To stop these letters: ' + unsubscribeUrl : 'To stop, cancel your subscription at the Teller.'}`;
  return { subject, text };
}

export async function sendEmail(env, { to, subject, text, headers }) {
  if (!emailReady(env)) throw new Error('Email sending is switched off.');
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': 'Bearer ' + env.RESEND_API_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject, text, ...(headers ? { headers } : {}) })
  });
  if (!response.ok) {
    throw new Error('Email service answered ' + response.status + ': ' + (await response.text()).slice(0, 200));
  }
  return true;
}

/* ---------------------------------------------------------
   ACCOUNT EMAILS (sent at once, not through the outbox)
   --------------------------------------------------------- */
export function renderResetEmail(name, link) {
  return {
    subject: 'Narehate Post · Set a new password',
    text:
`Dear ${name || 'Correspondent'},

Someone (we hope you) asked to set a new password for your Narehate account.
Open this link within one hour to choose a new password:

${link}

If you did not ask for this, ignore this email. Your password stays the same.

Narehate Postal Service`
  };
}

export function renderVerifyEmail(name, link) {
  return {
    subject: 'Narehate Post · Confirm your email',
    text:
`Dear ${name || 'Correspondent'},

Please confirm that this is your email address, so your monthly letters reach you:

${link}

The link works for three days. If you did not make a Narehate account, ignore this email.

Narehate Postal Service`
  };
}

export function renderAlertEmail(siteUrl, lines) {
  return {
    subject: 'Narehate Post · The site logged an error',
    text:
`The Narehate site logged ${lines.length} new error(s):

${lines.join('\n')}

See the Health tab in the admin desk${siteUrl ? ' (' + siteUrl + '/admin/)' : ''}.
You get at most one of these emails per hour.`
  };
}
