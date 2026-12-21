# `admin/admin.js`

Source: [admin/admin.js](../../../admin/admin.js) · Map of all files: [README.md](../README.md)

**What it is:** The admin desk logic. A small `api()` helper posts to `/api` with the `X-Admin-Token` header. Functions: `guard`, `lock`, `unlock` (token entry), `loadOverview`, `loadIssues` (issues and letters), `loadSubscribers`, `loadOutbox`, `loadDispatches`, plus the monthly run buttons.

**Where it fits:** Front end of the owner's desk. Every call it makes lands in the ADMIN group of the API.

**Works with:**
- `admin/index.html` (loads it)
- `functions/api/[[path]].js` (ADMIN group: `adminoverview` ... `adminnoticesave`)
- `functions/_lib/correspondence.js` (does the real work)

**Careful:** The admin token lives only in `sessionStorage` (key `NAREHATE_ADMIN_TOKEN`) for the open tab. Never save it anywhere else or log it.
