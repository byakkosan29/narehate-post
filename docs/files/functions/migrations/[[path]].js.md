# `functions/migrations/[[path]].js`

Source: [functions/migrations/[[path]].js](../../../../functions/migrations/%5B%5Bpath%5D%5D.js) · Map of all files: [README.md](../../README.md)

**What it is:** A guard. Answers 404 "Not found" for every URL under `/migrations/`.

**Where it fits:** Hides the database schema file from visitors, because the site is served from the repo root.

**Works with:**
- `functions/functions/[[path]].js` (same guard for `/functions/`)
- `migrations/0001_init.sql` (what it hides)

**Careful:** Do NOT delete. It is on purpose.
