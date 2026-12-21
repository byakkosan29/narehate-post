# `_headers`

Source: [_headers](../../_headers) · Map of all files: [README.md](README.md)

**What it is:** Cloudflare Pages headers file. Every page gets `X-Content-Type-Options: nosniff` and a strict referrer policy. Everything under `/admin/` gets `noindex, nofollow` and `Cache-Control: no-store`.

**Where it fits:** Read by Cloudflare Pages at deploy time because the site is served from the repo root. Not loaded by any code.

**Works with:**
- `admin/index.html` (also has a robots meta tag)

**Careful:** Keep the `/admin/*` block: it stops search engines and caches from keeping the admin desk.
