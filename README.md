# Narehate Postal Service

*Correspondence from somewhere that never existed.*

A monthly subscription letter from the fictional town of Narehate. Readers walk into the post office, sign up at the **Teller**, and every month a new issue arrives as a paper letter, with a sealed copy in **My Mail** that opens when the paper one arrives.

This repo replaces the old Google Apps Script version (`Narehate_DB` + the `Narehate DB` spreadsheet). It runs entirely on **Cloudflare Pages** at narehate-post.pages.dev:

| Part | Where | What it does |
| --- | --- | --- |
| Website | repo root (`index.html`, `world.js`, `world.css`, `rooms/`, `assets/`…) | The office, the door, registration and the Teller room |
| API | `functions/api/[[path]].js` | Sign-up, sign-in, sessions, subscriptions, letters, dispatch, admin |
| Database | Cloudflare **D1** (binding `DB`) | Same tables as the old spreadsheet, plus sessions and an email outbox |
| Admin desk (Staff Room) | `/admin/` | Content backend: issues and letters (editor with preview), characters and places, notices, correspondents, subscriptions, the monthly run, email outbox, paper dispatch |
| Old version | branch `legacy-apps-script-frontend` | The previous site that called Google Apps Script, saved untouched |

## Databases: live and preview

`wrangler.toml` connects the database for you:

- **Live site** (branch `main`, narehate-post.pages.dev) uses the D1 database **narehate**.
- **Previews** (any other branch, e.g. redesign.narehate-post.pages.dev) use the empty test database **narehate-preview**, so testing never touches live data.

While `wrangler.toml` is in the repo, Cloudflare takes bindings and plain-text variables from it, not from the dashboard. Secrets such as `ADMIN_TOKEN` stay in the dashboard and are set separately for Production and Preview. If you add plain-text variables (like `GOOGLE_CLIENT_ID`), put them in `wrangler.toml` under `[vars]` and `[env.preview.vars]`.

## Deploy on Cloudflare Pages

This repo is already connected to the Cloudflare Pages project **narehate-post**. The site is served from the repo root, so the build settings stay as they are (no build command, output directory = root). What the project still needs:

1. **Connect the database:** Pages project → *Settings* → *Bindings* → *Add* → **D1 database** → Variable name **`DB`** → database **`narehate`**. Do it for **Production**. You don't need to create tables: the API makes them the first time it runs (the schema is also in `migrations/0001_init.sql`).
2. **Add the settings** (*Settings* → *Variables and Secrets*):

   | Name | Type | Value |
   | --- | --- | --- |
   | `ADMIN_TOKEN` | Secret | A long random password (16+ characters). Unlocks `/admin/`. |
   | `GOOGLE_CLIENT_ID` | Text | Your Google OAuth Web client ID, only if you want "Sign in with Google". Add `https://narehate-post.pages.dev` to its *Authorized JavaScript origins*. |
   | `SITE_URL` | Text | `https://narehate-post.pages.dev` (used in the monthly email) |
3. **Redeploy** (*Deployments* → latest → *Retry deployment*) so the binding and settings are picked up.
4. Open `https://narehate-post.pages.dev/api/status`. You should see `"status":"ONLINE"`.

Every push to `main` deploys again on its own.

## How the monthly letter works

1. A reader signs up (name, email, password and birthday; 13 or older). Everything else is optional and can be filled in later under **Details** at the Teller.
2. The reader buys on **Shopee** (one issue, monthly, or 3/6/12 months; the links and prices are set in *Site settings*), then pastes the Shopee order number at the Teller → **Subscription**. The order shows as *With the clerk*.
3. In `/admin/` → *Shopee orders*, find the order in Shopee Seller Centre and press **Confirm and book** (or **Not matched**, with a note). Confirming adds the months: the reader is now *paid until* a month (the next issue month, or straight after their current paid month).
4. Each month: *Issues & letters* → create the issue (e.g. `002`), write its letters, publish them. The issue's release date decides its month.
5. *Monthly run* → **Step 1 · Prepare this issue**. For every reader paid up to that month this:
   - puts the letters into their **My Mail**, **sealed** until the paper letter arrives,
   - creates a **paper dispatch** (ship it to the address on their Shopee order; the site keeps no postal address),
   - **queues** an email (with a "last paid issue" line when it is their last one).
   Running it twice is safe; nothing is duplicated. **It never sends anything.**
6. A sealed letter opens when the reader taps **My letter arrived**, when you mark the parcel **Delivered** in *Paper dispatch*, or by itself 14 days after it ships (*Site settings* → days).
7. **Step 2 · Send queued emails** sends the queue in batches of 25, once email sending is switched on (below).

## Email sending (off until you choose a service)

The code is written for [Resend](https://resend.com) (free tier: 3,000 emails a month, 100 a day). To switch it on:

1. Make a Resend account, add and verify a domain you own (it gives you DNS records to add).
2. In Cloudflare Pages → *Variables and Secrets* add:
   - `RESEND_API_KEY` (Secret)
   - `EMAIL_FROM` (Text), e.g. `Narehate Postal Service <post@yourdomain.com>`
   - `EMAIL_SENDING_ENABLED` (Text) = `true`
3. Redeploy.

Want a different service (Brevo, Mailgun, Postmark…)? Only `sendEmail()` in `functions/_lib/mail.js` needs to change.

## API

`GET /api/status | config | time | version | notices` and `POST /api` with `{ "action": "...", ... }`.

| Group | Actions |
| --- | --- |
| Public | `status`, `config`, `time`, `version`, `notices`, `centralofficebackground` |
| Sign-in (same names as the Apps Script) | `auth`, `user`, `register`, `credentiallogin`, `credentialregister`, `sessionvalidate`, `sessionlogout` |
| Reader (needs `sessionToken`) | `subscriptionget`, `mymail`, `letterread`, `mydispatches`, `mydata`, `accountdelete`, plus orders, profile and password actions (`functions/api/[[path]].js` is the full list) |
| Admin (needs header `X-Admin-Token`) | `staffclaim` (needs `ownerKey`), `adminoverview`, `adminissues`, `adminissuesave`, `adminlettersave`, `adminsubscriptions`, `adminsubscriptionstatus`, `adminprepareissue`, `adminoutbox`, `adminsendqueued`, `admindispatches`, `admindispatchupdate`, `adminnoticesave` |

## What changed from the Apps Script version

- No more Google Apps Script or Sheets: the API and data live on Cloudflare (faster, no redirect through `script.google.com`).
- Passwords now use PBKDF2 with 100,000 rounds (the old version used a single SHA-256).
- Sessions live in D1, and only a hash of each session token is stored.
- Subscriptions, addresses, issues, letters, My Mail, dispatch, notices and the admin desk are new. In the Apps Script they were only empty sheets.
- The old test accounts in the spreadsheet were **not** copied. Everyone signs up fresh.
- The original Apps Script source is not in this public repo; it is kept in Rio's private `narehate` repo.

## Safety limits

- Wrong passwords, sign-ups, wrong owner keys and order-number guesses are limited per 15 minutes (`functions/_lib/limits.js`).
- A reader who forgets their password writes on Shopee; staff press **Forgot password** in *Correspondents* for a temporary one.
- Changing a password signs out every other device. The last active staff account cannot be removed.
- Security headers are in `_headers`. The privacy page is `privacy.html`; keep it true when you start collecting something new.

## Release checklist

1. `npm test` passes (Node 22.13 or newer; GitHub runs it on every pull request).
2. Try the preview at redesign.narehate-post.pages.dev on a phone.
3. In Cloudflare, set `ADMIN_TOKEN` (long and random) for **Production** and for **Preview**.
4. Merge into `main`, then open `/api/status`.
5. Register your own account, open `/admin/`, and claim staff with the owner key.
6. In *Site settings*, fill in the Shopee links and prices.
7. Read `/privacy` and correct anything that is not how you work.

## Local development (optional)

```bash
npm i -g wrangler
printf 'ADMIN_TOKEN=a-long-local-token-123\n' > .dev.vars
wrangler pages dev
npm test
```

Don't commit `.dev.vars` (it is in `.gitignore`).


## Design system (redesign branch)

- `ui.css` holds the shared tokens and components (vellum, ink, brass and wax; buttons, fields, status seals, empty/loading states). The Teller Ledger (`rooms/teller/ledger.css`), the lobby account menu (`world.css`) and the Staff Room (`admin/admin.css`) all use it.
- Fonts: **Cinzel** (titles only) and **EB Garamond** (everything people read or type), loaded from Google Fonts. Nothing else is downloaded.
- Background artwork in `assets/environments/` is never modified; all life is layered on top with CSS and JS.

## Content backend (Staff Room)

Everything is checked on the server against `ADMIN_TOKEN`. The extra actions live in `functions/_lib/cms.js`: list/save/delete for characters and places, list/delete for notices, delete for letters and issues, and a read-only list of correspondents. A letter or issue that has already reached a reader's My Mail (or a paper dispatch) cannot be deleted; set it to Draft or Archived instead. Characters and places that letters use can be set to Inactive instead of deleted.

## Reader journey and central control (redesign branch)

- **Reader:** register (birthday required, 13+; username is made from the email if left empty), receive the welcome letter (Laika Amberwood) in My Mail, and get short notes from the clerk at the Teller counter (order waiting, last paid issue, letter on its way, add your birthday). Notes can be dismissed. **Details** shows how many optional details are filled in, and lets readers edit name, username, birthday, gender, phone, Shopee username, hobbies, occupation and notes, and change email and password.
- **Payment is only on Shopee.** No bank details, reference codes or postal addresses are kept on the site, and there is no Email/Post choice: everyone gets paper.
- **Staff Room, Site settings:** issue day (default the 15th), sign-ups open/closed, days before a sealed letter opens by itself, the clerk's name, Shopee links and prices, welcome letter and some site wording.
- **Staff Room, Shopee orders:** confirm or reject order numbers readers send. **Subscriptions** shows each reader's paid-until month.
- **Staff Room, Correspondents:** click a name to see their details, booked months and Shopee orders, edit name, email, Shopee username and notes, give Staff Room access or disable the account.
- New tables and columns (`orders`, `users.shopee_username`, `users.nudges_hidden`, `archives.unlocked_at`, `letters.audio_url` for later) are added automatically on first run.

### Staff Room: easier jobs (branch `redesign`)
- Sign in at `/admin/` with a reader account flagged as staff. To make the first keeper, type the owner key (`ADMIN_TOKEN`) next to "Make this account staff"; after that, staff are added in Correspondents.
- Press **N** or **+ New** anywhere to add an issue, letter, notice, character or place. The home screen lists what needs doing before the next issue day.
- Issues have a steps strip, a whole-issue preview and a publish checklist. Letters autosave in the browser and can be recovered; issues and letters can be duplicated; characters and places can be added from inside the letter editor.
- Cover pictures are resized in the browser and stored in the database (table `images`, served from `/api/image?id=...`). Only staff can upload.
