/*
 * FILE NOTE
 * Careful: email sending stays OFF until EMAIL_SENDING_ENABLED is "true" and RESEND_API_KEY and EMAIL_FROM are set in Cloudflare.
 * The API key is a secret and must never appear in code. To change email service, change sendEmail() only.
 */
/* =========================================================
   NAREHATE POSTAL SERVICE
   functions/_lib/mail.js
   The one place that talks to an email service.

   Sending is OFF until all of these are set in Cloudflare:
     EMAIL_SENDING_ENABLED = "true"
     RESEND_API_KEY        = (secret, from resend.com)
     EMAIL_FROM            = e.g. "Narehate Postal Service <post@yourdomain.com>"
   To use another service, change sendEmail() only.
   ========================================================= */

export function emailReady(env) {
  return env.EMAIL_SENDING_ENABLED === 'true' && !!env.RESEND_API_KEY && !!env.EMAIL_FROM;
}

export async function sendEmail(env, { to, subject, text }) {
  if (!emailReady(env)) throw new Error('Email sending is switched off.');
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': 'Bearer ' + env.RESEND_API_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject, text })
  });
  if (!response.ok) {
    throw new Error('Email service answered ' + response.status + ': ' + (await response.text()).slice(0, 200));
  }
  return true;
}
