# `functions/_lib/mail.js`

Source: [functions/_lib/mail.js](../../../../functions/_lib/mail.js) · Map of all files: [README.md](../../README.md)

**What it is:** The monthly email: `renderIssueEmail` builds the text, `sendEmail` talks to Resend, `emailReady` says whether sending is switched on.

**Where it fits:** Server side. Used only by the monthly run in `correspondence.js`.

**Works with:**
- `functions/_lib/correspondence.js`
- `README.md` > Email sending

**Careful:** Sending stays OFF until `EMAIL_SENDING_ENABLED` is `true` and `RESEND_API_KEY` and `EMAIL_FROM` are set in Cloudflare. The API key is a secret: never put it in code. To change email service, change `sendEmail()` only.
