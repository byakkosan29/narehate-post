# `rooms/teller/teller.js`

Source: [rooms/teller/teller.js](../../../../rooms/teller/teller.js) · Map of all files: [README.md](../../README.md)

**What it is:** Teller logic: `showMail` and `showLetter` (My Mail), `showSubscription` and `renderSubscription` (start or cancel, choose email, post or both, postal address), `showDispatch` (paper letters and tracking). Calls the MEMBER actions of the API.

**Where it fits:** Reader side of the monthly letter.

**Works with:**
- `rooms/teller/teller.html`
- `functions/api/[[path]].js` (MEMBER group)
- `app.js` (owns the session)

**Careful:** Reads the session from localStorage key `NAREHATE_SESSION` that `app.js` writes. Do not rename the key in one file only.
