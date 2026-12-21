# `wrangler.example.toml`

Source: [wrangler.example.toml](../../wrangler.example.toml) · Map of all files: [README.md](README.md)

**What it is:** Example Cloudflare config for local development only: project name, D1 binding `DB`, `migrations_dir`, and `EMAIL_SENDING_ENABLED = "false"`.

**Where it fits:** Copy it to `wrangler.toml` (git ignores that) and paste your D1 id to run `wrangler pages dev`. The live site uses the Cloudflare dashboard settings, not this file.

**Works with:**
- `.gitignore`
- `README.md` > Local development
- `migrations/0001_init.sql`

**Careful:** Never commit a real `wrangler.toml`. With a fake database id Cloudflare would use it instead of the dashboard settings and the deploy would fail.
