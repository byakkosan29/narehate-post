# `functions/_lib/schema.js`

Source: [functions/_lib/schema.js](../../../../functions/_lib/schema.js) · Map of all files: [README.md](../../README.md)

**What it is:** The database schema as a list of SQL strings (`SCHEMA_STATEMENTS`). The API runs them on first use, so tables create themselves.

**Where it fits:** Server side. The code copy of `migrations/0001_init.sql`.

**Works with:**
- `functions/_lib/util.js` (`getDb` runs these)
- `migrations/0001_init.sql`

**Careful:** Change it and the SQL file together, or new databases will differ from old ones. Its comment mentions a python script in the README; the README has no such script, so copy by hand.
