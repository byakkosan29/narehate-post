# `registration.html`

Source: [registration.html](../../registration.html) · Map of all files: [README.md](README.md)

**What it is:** The sign-up page for new correspondents (name, username, password, email, date of birth, gender, hobbies, occupation). About 3,000 lines with its own inline scripts and styles. It posts `credentialregister` to `/api`, stores the result in sessionStorage `NAREHATE_REGISTRATION_HANDOFF`, and sends the reader back to `/`.

**Where it fits:** Reached from the door in `index.html` (and from Google sign-in for new users). Does not load `app.js`; `app.js` picks up the handoff after the redirect.

**Works with:**
- `app.js` (reads the handoff)
- `functions/_lib/auth.js` (`registerWithPassword`, fields must match)
- `assets/environments/registration-bg.webp`

**Careful:** Collects personal data. Its FILE NOTE says it loads `app.js`; it does not. Keep the handoff key name the same in both files.
