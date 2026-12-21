# `functions/_lib/auth.js`

Source: [functions/_lib/auth.js](../../../../functions/_lib/auth.js) · Map of all files: [README.md](../../README.md)

**What it is:** Accounts, passwords, Google sign-in and sessions. Exports `hashPassword` (PBKDF2-SHA256, 100,000 rounds), `sanitizeUser`, `createSession`, `attachSession`, `validateSession`, `requireUser`, `destroySession`, `googleIdentity`, `registerWithGoogle`, `registerWithPassword`, `loginWithPassword`.

**Where it fits:** Server side (Cloudflare Pages Functions). The API's sign-in actions and every MEMBER action go through it. Request and reply shapes match the old Apps Script so the front end kept working.

**Works with:**
- `functions/api/[[path]].js` (caller)
- `functions/_lib/util.js` (helpers)
- `registration.html` (form fields must match `registerWithPassword`)

**Careful:** Never log passwords, tokens or ids. Do not lower the hashing rounds. Sessions last 1 hour and only a hash of each token is stored. Google sign-in needs `GOOGLE_CLIENT_ID` and is optional.
