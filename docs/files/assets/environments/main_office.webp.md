# `assets/environments/main_office.webp`

Source: [assets/environments/main_office.webp](../../../../assets/environments/main_office.webp) · Map of all files: [README.md](../../README.md)

**What it is:** The Central Office hall. WebP image.

**Where it fits:** Background after sign-in. The API returns this path from the `centralofficebackground` action, and `app.js` falls back to it.

**Works with:**
- `functions/api/[[path]].js`
- `app.js`
- `index.html`

**Careful:** Large file (0.3 to 0.6 MB). Keep the exact name: code points at it by path, and the server is case-sensitive.
