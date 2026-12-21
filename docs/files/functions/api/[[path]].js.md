# `functions/api/[[path]].js`

Source: [functions/api/[[path]].js](../../../../functions/api/%5B%5Bpath%5D%5D.js) · Map of all files: [README.md](../../README.md)

**What it is:** The whole API, one Cloudflare Pages Function that answers `/api` and `/api/*`. `GET /api/status|config|time|version|notices` and `POST /api` with `{ action, ...data }`. Actions sit in groups: PUBLIC (status, config, time, version, notices, centralofficebackground, and the sign-in actions auth, user, register, credentiallogin, credentialregister, sessionvalidate, sessionlogout), MEMBER (needs `sessionToken`: subscriptionget, subscriptionstart, subscriptioncancel, addresssave, mymail, letterread, mydispatches) and ADMIN (needs header `X-Admin-Token` equal to the `ADMIN_TOKEN` secret: adminoverview ... adminnoticesave).

**Where it fits:** The only door between the browser and the database. `/api/status` also creates the tables.

**Works with:**
- `functions/_lib/auth.js`
- `functions/_lib/correspondence.js`
- `functions/_lib/util.js`
- callers: `app.js`, `registration.html`, `rooms/teller/teller.js`, `admin/admin.js`

**Careful:** A new action goes in exactly one group. Never put an admin action in PUBLIC. The admin desk stays locked until `ADMIN_TOKEN` (16+ characters) is set.
