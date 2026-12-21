# `functions/_lib/util.js`

Source: [functions/_lib/util.js](../../../../functions/_lib/util.js) · Map of all files: [README.md](../../README.md)

**What it is:** Small shared helpers: `APP` (name, version, correspondent id prefix `NPS-C-`, session length 1 hour), `ApiError` (errors safe to show visitors), `json`, `nowIso`, `str` (trims and caps text), `newId`, `toHex`, `randomHex`, `sha256Hex`, `safeEqual`, `getDb` (gets D1 and creates tables).

**Where it fits:** Server side. The base layer every other file in `functions/` imports.

**Works with:**
- `functions/_lib/schema.js`
- every file in `functions/_lib/` and `functions/api/`

**Careful:** `safeEqual` compares secrets in constant time; keep using it for tokens. The D1 binding must be called `DB`.
