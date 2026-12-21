# `functions/_lib/correspondence.js`

Source: [functions/_lib/correspondence.js](../../../../functions/_lib/correspondence.js) · Map of all files: [README.md](../../README.md)

**What it is:** The subscription letter itself: subscriptions, postal addresses, issues, letters, My Mail, dispatch, notices and the monthly run. Reader functions: `getMySubscription`, `saveMyAddress`, `startMySubscription`, `cancelMySubscription`, `getMyMail`, `readMyLetter`, `getMyDispatches`, `getPublicNotices`. Admin functions: `adminOverview`, `adminListIssues`, `adminSaveIssue`, `adminSaveLetter`, `adminListSubscriptions`, `adminSetSubscriptionStatus`, `adminPrepareIssue`, `adminListOutbox`, `adminSendQueued`, `adminUpdateDispatch`, `adminListDispatches`, `adminSaveNotice`.

**Where it fits:** Server side. The biggest piece of business logic. `adminPrepareIssue` is the monthly run step 1 (fills My Mail, makes paper dispatches, queues emails, sends nothing); `adminSendQueued` is step 2 (sends up to 25).

**Works with:**
- `functions/api/[[path]].js` (MEMBER and ADMIN groups call it)
- `functions/_lib/mail.js` (email text and sending)
- `functions/_lib/util.js`
- `migrations/0001_init.sql` (tables it reads and writes)

**Careful:** Subscriptions start PENDING and only ACTIVE ones receive letters. Postal addresses are personal data. Running the monthly prepare twice must stay safe (unique keys stop duplicates).
