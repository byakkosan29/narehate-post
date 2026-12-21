# `index.html`

Source: [index.html](../../index.html) · Map of all files: [README.md](README.md)

**What it is:** The front door and the Central Office shell: loading screen, logo, door, sign-in, the office hall with room hotspots, and the room view where rooms open. Loads `style.css`, the optional Google sign-in script, then `app.js`.

**Where it fits:** The site's home page (`/`). Everything after sign-in happens inside it.

**Works with:**
- `app.js`
- `style.css`
- `assets/environments/` (logo, main office)
- `registration.html` (the sign-up link goes there)

**Careful:** The Google sign-in script is optional; the page must still load without it. Element ids are used by `app.js`; rename both together.
