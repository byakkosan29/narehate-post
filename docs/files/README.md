# File notes: a map of every file

One short note per file in this repo, so a person or an AI can find the right file fast.
Each note says what the file is, where it fits, which files it works with, and what to be careful about.
The note for `some/path.ext` lives at `docs/files/some/path.ext.md`.

## How the pieces connect

- The reader opens `index.html`, which runs `app.js` and `style.css`. New readers sign up on `registration.html`.
- After sign-in the reader walks the Central Office. Rooms are listed in `app.js` (ROOM DEFINITIONS). Only the Teller (`rooms/teller/`) has its own page so far.
- Every page talks to one API: `functions/api/[[path]].js`, which uses `functions/_lib/` and the Cloudflare D1 database (`DB`).
- The owner runs the monthly letter from `/admin/` (`admin/`).
- Pull requests pass `tools/factory/check.py` through the `gate` workflow. A push to `main` deploys on Cloudflare Pages.

## Keep these notes true

- When you change a file, update its note in the same change.
- When you add a file, add a note at the matching path and a line below.
- When you delete a file, delete its note and its line.

## Website (reader side, served from the repo root)

- [`index.html`](index.html.md): The front door and the Central Office shell: loading screen, logo, door, sign-in, the office hall with room hotspots, and the room view where rooms open.
- [`app.js`](app.js.md): The main front end, about 4,900 lines of plain JavaScript.
- [`style.css`](style.css.md): Base styles for the whole reader site (door, loading, sign-in, registration bits, Central Office, rooms, mobile navigation), about 5,300 lines with `<Start>` / `<Finish>` section comments.
- [`registration.html`](registration.html.md): The sign-up page for new correspondents (name, username, password, email, date of birth, gender, hobbies, occupation).

## Teller room

- [`rooms/teller/.gitkeep`](rooms/teller/.gitkeep.md): Empty placeholder from before the Teller room had files.
- [`rooms/teller/teller.css`](rooms/teller/teller.css.md): Styles for the Teller room only: paper-and-ink colour variables, the `TELLER.webp` background, the service buttons and the side panel.
- [`rooms/teller/teller.html`](rooms/teller/teller.html.md): The Teller room page: buttons for My Mail, Subscription and Dispatch, and a side panel where each one opens.
- [`rooms/teller/teller.js`](rooms/teller/teller.js.md): Teller logic: `showMail` and `showLetter` (My Mail), `showSubscription` and `renderSubscription` (start or cancel, choose email, post or both, postal address), `showDispatch` (paper letters and tracking).

## Rooms not built yet

- [`rooms/archives/.gitkeep`](rooms/archives/.gitkeep.md): Empty placeholder that keeps the `rooms/archives/` folder in git.
- [`rooms/dispatch/.gitkeep`](rooms/dispatch/.gitkeep.md): Empty placeholder that keeps the `rooms/dispatch/` folder in git.
- [`rooms/map/.gitkeep`](rooms/map/.gitkeep.md): Empty placeholder that keeps the `rooms/map/` folder in git.
- [`rooms/museum/.gitkeep`](rooms/museum/.gitkeep.md): Empty placeholder that keeps the `rooms/museum/` folder in git.
- [`rooms/notices/.gitkeep`](rooms/notices/.gitkeep.md): Empty placeholder that keeps the `rooms/notices/` folder in git.
- [`rooms/staff/.gitkeep`](rooms/staff/.gitkeep.md): Empty placeholder that keeps the `rooms/staff/` folder in git.

## Images

- [`assets/environments/.gitkeep`](assets/environments/.gitkeep.md): Empty placeholder so git keeps the folder.
- [`assets/environments/DISPATCH.webp`](assets/environments/DISPATCH.webp.md): Background art for a Dispatch room.
- [`assets/environments/Logo_Narehate.webp`](assets/environments/Logo_Narehate.webp.md): The Narehate Postal Service logo.
- [`assets/environments/NOTIFICATION.webp`](assets/environments/NOTIFICATION.webp.md): Background art for a notices room.
- [`assets/environments/TELLER.webp`](assets/environments/TELLER.webp.md): Background of the Teller room.
- [`assets/environments/door.webp`](assets/environments/door.webp.md): The front door scene.
- [`assets/environments/main_office.webp`](assets/environments/main_office.webp.md): The Central Office hall.
- [`assets/environments/registration-bg.webp`](assets/environments/registration-bg.webp.md): Background of the registration page.

## Admin desk (/admin/)

- [`admin/admin.css`](admin/admin.css.md): Styles for the admin desk only.
- [`admin/admin.js`](admin/admin.js.md): The admin desk logic.
- [`admin/index.html`](admin/index.html.md): The admin desk page at `/admin/`: token unlock form, overview, issues and letters, subscribers, the monthly run (prepare issue, send queued emails), email outbox, paper dispatch and notices.

## API (Cloudflare Pages Functions)

- [`functions/api/[[path]].js`](functions/api/%5B%5Bpath%5D%5D.js.md): The whole API, one Cloudflare Pages Function that answers `/api` and `/api/*`.
- [`functions/_lib/auth.js`](functions/_lib/auth.js.md): Accounts, passwords, Google sign-in and sessions.
- [`functions/_lib/correspondence.js`](functions/_lib/correspondence.js.md): The subscription letter itself: subscriptions, postal addresses, issues, letters, My Mail, dispatch, notices and the monthly run.
- [`functions/_lib/mail.js`](functions/_lib/mail.js.md): The monthly email: `renderIssueEmail` builds the text, `sendEmail` talks to Resend, `emailReady` says whether sending is switched on.
- [`functions/_lib/util.js`](functions/_lib/util.js.md): Small shared helpers: `APP` (name, version, correspondent id prefix `NPS-C-`, session length 1 hour), `ApiError` (errors safe to show visitors), `json`, `nowIso`, `str` (trims and caps text), `newId`, `toHex`, `randomHex`, `sha256Hex`, `safeEqual`, `getDb` (gets D1 and creates tables).
- [`functions/_lib/schema.js`](functions/_lib/schema.js.md): The database schema as a list of SQL strings (`SCHEMA_STATEMENTS`).

## Guards (404 on purpose, never delete)

- [`functions/functions/[[path]].js`](functions/functions/%5B%5Bpath%5D%5D.js.md): A guard.
- [`functions/migrations/[[path]].js`](functions/migrations/%5B%5Bpath%5D%5D.js.md): A guard.

## Database

- [`migrations/0001_init.sql`](migrations/0001_init.sql.md): The D1 database schema v1.

## Config and repo tooling

- [`README.md`](README.md.md): The human guide: what the project is, how it is deployed on Cloudflare Pages (D1 binding `DB`, settings `ADMIN_TOKEN`, `GOOGLE_CLIENT_ID`, `SITE_URL`), how the monthly letter works, how to switch on email (Resend), the API action list, and local development.
- [`_headers`](_headers.md): Cloudflare Pages headers file.
- [`wrangler.example.toml`](wrangler.example.toml.md): Example Cloudflare config for local development only: project name, D1 binding `DB`, `migrations_dir`, and `EMAIL_SENDING_ENABLED = "false"`.
- [`.gitignore`](.gitignore.md): Lists files git must never track: `node_modules/`, `.wrangler/`, `.dev.vars`, `wrangler.toml`, `.DS_Store`.
- [`.github/workflows/gate.yml`](.github/workflows/gate.yml.md): The GitHub Actions workflow named `gate`.
- [`tools/factory/check.py`](tools/factory/check.py.md): The gate script.
