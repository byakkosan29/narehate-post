# Narehate Postal Service

*Correspondence from somewhere that never existed.*

A monthly subscription letter from the fictional town of Narehate. Readers walk into the post office, sign up at the **Teller**, and every month a new issue of letters lands in their **My Mail** by email, by paper post, or both.

This repo replaces the old Google Apps Script version (`Narehate_DB` + the `Narehate DB` spreadsheet). It runs entirely on **Cloudflare Pages** at narehate-post.pages.dev:

| Part | Where | What it does |
| --- | --- | --- |
| Website | repo root (`index.html`, `app.js`, `rooms/`, `assets/`…) | The office, the door, registration and the Teller room |
| API | `functions/api/[[path]].js` | Sign-up, sign-in, sessions, subscriptions, letters, dispatch, admin |
| Database | Cloudflare **D1** (binding `DB`) | Same tables as the old spreadsheet, plus sessions and an email outbox |
| Admin desk | `/admin/` | Issues, letters, subscribers, the monthly run, paper dispatch, notices |
| Old version | branch `legacy-apps-script-frontend` | The previous site that called Google Apps Script, saved untouched |

## Deploy on Cloudflare Pages

This repo is already connected to the Cloudflare Pages project **narehate-post**. The site is served from the repo root, so the build settings stay as they are (no build command, output directory = root). What the project still needs:

1. **Connect the database:** Pages project → *Settings* → *Bindings* → *Add* → **D1 database** → Variable name **`DB`** → database **`narehate`**. Do it for **Production**. You don't need to create tables: the API makes them the first time it runs (the schema is also in `migrations/0001_init.sql`).
2. **Add the settings** (*Settings* → *Variables and Secrets*):

   | Name | Type | Value |
   | --- | --- | --- |
   | `ADMIN_TOKEN` | Secret | A long random password (16+ characters). Unlocks `/admin/`. |
   | `GOOGLE_CLIENT_ID` | Text | Your Google OAuth Web client ID, only if you want "Sign in with Google". Add `https://narehate-post.pages.dev` to its *Authorized JavaScript origins*. |
   | `SITE_URL` | Text | `https://narehate-post.pages.dev` (used in emails: password links, unsubscribe links, and the Shopee return address) |
   | `SHOP_URL` | Text | Optional. Your Shopee shop link. Used for any plan that has no link of its own. |
   | `SHOP_URL_1M`, `SHOP_URL_3M`, `SHOP_URL_6M`, `SHOP_URL_12M` | Text | Optional. The Shopee product link of each plan, used by the plan picker `/subscribe.html`. Must start with `https://`. |
   | `SHOP_PRICE_1M`, `SHOP_PRICE_3M`, `SHOP_PRICE_6M`, `SHOP_PRICE_12M` | Text | Optional. Price text on each plan card, e.g. `Rp 45.000`. Empty shows "Price on Shopee". |
   | `ADMIN_EMAIL` | Text | Optional. Where error alerts go (at most one email an hour; needs email sending on). |
   | `SHOPEE_PARTNER_ID`, `SHOPEE_PARTNER_KEY`, `SHOPEE_ENV` | Text, Secret, Text | Optional. Automatic Shopee order sync (see *Shopee* below). |
3. **Redeploy** (*Deployments* → latest → *Retry deployment*) so the binding and settings are picked up.
4. Open `https://narehate-post.pages.dev/api/status`. You should see `"status":"ONLINE"`.

Every push to `main` deploys again on its own.

## How the monthly letter works

1. A reader signs up and picks **Subscription** at the Teller (email, post, or both; post needs an address). The subscription starts as **PENDING**.
2. The reader pays at the Shopee shop and writes their Narehate email in the order note. Link the order in `/admin/` → *Shopee* (or press *+ months* in *Subscribers*). The subscription becomes **ACTIVE** until its **paid-until** date, then turns **EXPIRED** by itself. Only ACTIVE subscriptions receive letters. (Rows made before 2026-12-21 have no paid-until date and never end until you set one.)
3. Each month: *Issues & letters* → create the issue (e.g. `002`), write its letters, set them to **PUBLISHED**.
4. *Monthly run* → **Step 1 · Prepare this issue**. For every active subscriber this:
   - puts the letters into their **My Mail** at the Teller,
   - creates a **paper dispatch** for post/both readers (see *Paper dispatch* for the envelope list),
   - **queues** one email per email/both reader.
   Running it twice is safe; nothing is duplicated. **It never sends anything.**
5. **Step 2 · Send queued emails** sends the queue in batches of 25, and only once email sending is switched on (below).
6. Update paper letters in *Paper dispatch* (PACKED → DISPATCHED → DELIVERED, plus a tracking code). Readers see it under **Dispatch** at the Teller.

## Email sending (off until you choose a service)

The code is written for [Resend](https://resend.com) (free tier: 3,000 emails a month, 100 a day). To switch it on:

1. Make a Resend account, add and verify a domain you own (it gives you DNS records to add).
2. In Cloudflare Pages → *Variables and Secrets* add:
   - `RESEND_API_KEY` (Secret)
   - `EMAIL_FROM` (Text), e.g. `Narehate Postal Service <post@yourdomain.com>`
   - `EMAIL_SENDING_ENABLED` (Text) = `true`
3. Redeploy.

Want a different service (Brevo, Mailgun, Postmark…)? Only `sendEmail()` in `functions/_lib/mail.js` needs to change.

## Shopee (paying for the letter)

Readers pay in your Shopee shop. Each order adds months to their subscription. One order number counts once.

**Where readers start:** `/subscribe.html` (open to everyone). It is linked from the gate ("New here?"), the door, the
*Subscribe* button in the Central Office header, Central Dispatch → *How to Subscribe*, and the Teller when a
subscription is waiting for payment or has ended. Readers pick 1, 3, 6 or 12 months, the button opens that plan's Shopee
product, and the page tells them to write their Narehate email in the order note and what happens after. Until a plan
has a link (`SHOP_URL_<n>M` or `SHOP_URL`), its button shows "coming soon".

**By hand (works today):** `/admin/` → *Shopee* → type the order number, the reader's email/username/NPS-C id, and the months.

**Automatic (needs Shopee Open Platform keys):**

1. Name the product variations with a SKU: `NAREHATE-1M`, `NAREHATE-3M`, `NAREHATE-6M`, `NAREHATE-12M`. Add `-POST`, `-EMAIL` or `-BOTH` to set the delivery (for example `NAREHATE-3M-POST`).
2. Ask buyers to write their Narehate email (or username) in the note to the seller.
3. At open.shopee.com make an app (type *Seller In House System*). Put its Partner ID and Key in Cloudflare as `SHOPEE_PARTNER_ID` (Text), `SHOPEE_PARTNER_KEY` (**Secret**) and `SHOPEE_ENV` (`test` first, `live` later). Redeploy.
4. In the Shopee app settings, set the redirect domain to your `SITE_URL` and the push URL to `<SITE_URL>/api/shopee/push` (order status push).
5. `/admin/` → *Shopee* → **Connect shop**, sign in as the shop owner. Then **Sync orders now** reads the last 7 days.

Paid orders whose note matches an account are linked at once; the rest wait in the list for you. The automatic part could not be tried against real Shopee yet: test with `SHOPEE_ENV=test` first.

## Accounts, safety and backups

- **Forgot password:** the gate's *Forgot password?* opens `/account.html`. With email sending off, readers are told to ask you; make a one-time link in *Subscribers* → *reset link* and send it by chat.
- **Email check:** new sign-ups get a confirmation email (once email sending is on). The admin list shows *(not confirmed)*.
- **Correspondent Portal:** clicking your name in the office opens it: edit details, change password, download my data, delete my account.
- **Unsubscribe:** every monthly email has a one-click unsubscribe link. Failed emails are tried again, three tries in all.
- **Sign-in limits:** 8 wrong passwords for one account, or 30 tries from one address, in 15 minutes → wait. Wrong admin token 5 times → that address waits 15 minutes.
- **Errors:** unexpected errors are saved; see `/admin/` → *Health*.
- **Backups:** `/admin/` → *Health* → *Download backup*. There is also a weekly encrypted backup in GitHub Actions (`.github/workflows/backup.yml`; needs three repository secrets, listed at the top of that file).
- **Privacy notice:** `/privacy.html` (Indonesian and English).

## Tests

`npm test` runs the API tests (Node 22+, nothing to install). They also run on every pull request.

## API

`GET /api/status | config | time | version | notices` and `POST /api` with `{ "action": "...", ... }`.

| Group | Actions |
| --- | --- |
| Public | `status`, `config`, `time`, `version`, `notices`, `issues`, `town`, `centralofficebackground` |
| Sign-in and links (same names as the Apps Script) | `auth`, `user`, `register`, `credentiallogin`, `credentialregister`, `sessionvalidate`, `sessionlogout`, `passwordresetrequest`, `passwordreset`, `emailconfirm`, `unsubscribe` |
| Reader (needs `sessionToken`) | `subscriptionget`, `subscriptionstart`, `subscriptioncancel`, `addresssave`, `mymail`, `letterread`, `mydispatches`, `profileupdate`, `passwordchange`, `emailcheckresend`, `accountexport`, `accountdelete` |
| Admin (needs header `X-Admin-Token`) | `adminoverview`, `adminissues`, `adminissuesave`, `adminlettersave`, `adminsubscriptions`, `adminsubscriptionstatus`, `adminsubscriptionextend`, `adminsubscriptionpaiduntil`, `adminresetlink`, `adminprepareissue`, `adminoutbox`, `adminsendqueued`, `admindispatches`, `admindispatchupdate`, `adminnotices`, `adminnoticesave`, `admintown`, `admincharactersave`, `adminlocationsave`, `adminshopeeorders`, `adminshopeelink`, `adminshopeeignore`, `adminshopeeauthlink`, `adminshopeesync`, `adminhealth`, `adminexport` |
| Shopee (called by Shopee) | `POST /api/shopee/push` (signed), `GET /api/shopee/callback` (shop sign-in) |

## What changed from the Apps Script version

- No more Google Apps Script or Sheets: the API and data live on Cloudflare (faster, no redirect through `script.google.com`).
- Passwords now use PBKDF2 with 100,000 rounds (the old version used a single SHA-256).
- Sessions live in D1, and only a hash of each session token is stored.
- Subscriptions, addresses, issues, letters, My Mail, dispatch, notices and the admin desk are new. In the Apps Script they were only empty sheets.
- The old test accounts in the spreadsheet were **not** copied. Everyone signs up fresh.
- The original Apps Script source is not in this public repo; it is kept in Rio's private `narehate` repo.

## Local development (optional)

```bash
npm i -g wrangler
cp wrangler.example.toml wrangler.toml   # then paste your D1 database id
printf 'ADMIN_TOKEN=a-long-local-token-123\n' > .dev.vars
wrangler pages dev
```

Don't commit `wrangler.toml` or `.dev.vars` (both are in `.gitignore`).
