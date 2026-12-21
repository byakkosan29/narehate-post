# `app.js`

Source: [app.js](../../app.js) · Map of all files: [README.md](README.md)

**What it is:** The main front end, about 4,900 lines of plain JavaScript. Sections are marked `<Start>` / `<Finish>`. Main parts: application state (`APP`), Cloudflare API helper (posts to `/api`), session management (localStorage key `NAREHATE_SESSION`), loading screen, public config and Central Office background, Google sign-in (optional), door and environment navigation, registration handoff (reads sessionStorage `NAREHATE_REGISTRATION_HANDOFF`), room definitions and the room loader, history, credential sign-in events, app boot.

**Where it fits:** The brain of the reader site. It runs inside `index.html`. Rooms are defined in ROOM DEFINITIONS; a room with a `path` (today only the Teller: `/rooms/teller/teller.html`) is loaded from its folder, the rest use a fallback room.

**Works with:**
- `index.html` (loads it)
- `style.css`
- `registration.html` (hands the new session back through sessionStorage)
- `rooms/teller/teller.js` (reads the same `NAREHATE_SESSION`)
- `functions/api/[[path]].js` (PUBLIC and sign-in actions)

**Careful:** Holds the reader's `sessionToken`; never print it. Do not rename the storage keys: the Teller and registration pages depend on them. Its FILE NOTE says it is used by `registration.html`, but that page has its own inline script and does not load `app.js`. To add a room: add it to ROOM DEFINITIONS and, if it has its own page, a folder under `rooms/`.
