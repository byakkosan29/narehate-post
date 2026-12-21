# `admin/index.html`

Source: [admin/index.html](../../../admin/index.html) · Map of all files: [README.md](../README.md)

**What it is:** The admin desk page at `/admin/`: token unlock form, overview, issues and letters, subscribers, the monthly run (prepare issue, send queued emails), email outbox, paper dispatch and notices.

**Where it fits:** Separate from the reader site. Readers never see it. Locked by the `ADMIN_TOKEN` secret on the server, not by this page.

**Works with:**
- `admin/admin.js`
- `admin/admin.css`
- `_headers` (noindex and no-store for `/admin/*`)

**Careful:** Its FILE NOTE says `public/_headers`; in this repo the file is `_headers` at the root.
