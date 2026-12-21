# `functions/functions/[[path]].js`

Source: [functions/functions/[[path]].js](../../../../functions/functions/%5B%5Bpath%5D%5D.js) · Map of all files: [README.md](../../README.md)

**What it is:** A guard. Answers 404 "Not found" for every URL under `/functions/`.

**Where it fits:** Because the site is served from the repo root, without this the API source files would download as plain files.

**Works with:**
- `functions/migrations/[[path]].js` (same guard for `/migrations/`)

**Careful:** Do NOT delete. It is on purpose.
