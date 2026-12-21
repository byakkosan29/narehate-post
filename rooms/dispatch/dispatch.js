/*
 * FILE NOTE
 * What: Central Dispatch. "This Month's Post" shows the newest PUBLISHED issue with its price and shop button;
 * "How to Subscribe" explains paying at the Shopee shop and writing your Narehate email in the order note; its button and the
 * issue button (when the issue has no shop link of its own) open the plan picker /subscribe.html in the whole window;
 * "Track My Letters" lists the reader's paper dispatches (member action "mydispatches").
 */
(function () {
  const R = window.NarehateRoom;

  function shopButton(url, label) {
    if (!url || !/^https:\/\//.test(url)) return null;
    return R.el('a', { class: 'teller-panel-button', href: url, target: '_blank', rel: 'noopener', text: label || 'Open the shop' });
  }

  /* The plan picker (subscribe.html), opened in the whole window, not inside this room's frame. */
  function plansButton(label) {
    return R.el('a', { class: 'teller-panel-button', href: '/subscribe.html', target: '_top', text: label || 'Choose a plan' });
  }

  async function showCurrent() {
    R.open('This Month’s Post');
    try {
      const result = await R.api('issues');
      const issue = result.issues.find(function (i) { return i.status === 'PUBLISHED'; });
      if (!issue) {
        R.show([R.el('p', { class: 'teller-panel-note', text: 'The next issue is still on the writing desk. Please come back soon.' })]);
        return;
      }
      R.show([
        R.el('p', { class: 'teller-list-meta', text: 'Issue ' + issue.issue_number + ' · ' + R.formatDate(issue.release_date) }),
        R.el('h4', { class: 'teller-letter-title', text: issue.title }),
        issue.description ? R.el('div', { class: 'teller-letter-body', text: issue.description }) : null,
        issue.price ? R.el('p', { class: 'teller-panel-note', text: 'Price: ' + issue.price }) : null,
        issue.shop_url ? shopButton(issue.shop_url, issue.cta_label || 'Subscribe at the shop') : plansButton(issue.cta_label || 'Subscribe: choose a plan')
      ]);
    } catch (error) { R.showError(error); }
  }

  async function showHow() {
    R.open('How to Subscribe');
    R.show([
      R.el('ol', { class: 'room-steps' }, [
        R.el('li', { text: 'Sign in at the Correspondence Gate, so the office has your registry.' }),
        R.el('li', { text: 'At the Teller → Subscription, choose email, paper post, or both. For paper letters, add your address.' }),
        R.el('li', { text: 'Buy a 1, 3, 6 or 12 month plan at the Narehate shop.' }),
        R.el('li', { text: 'In the order note to the seller, write the email (or username) of your Narehate registry.' }),
        R.el('li', { text: 'The office links your order and your subscription becomes ACTIVE until the paid date.' })
      ]),
      plansButton('Choose a plan and buy on Shopee')
    ]);
  }

  async function showTrack() {
    R.open('Track My Letters');
    if (!R.sessionToken()) { R.show([R.signedOutNote()]); return; }
    try {
      const { dispatches } = await R.api('mydispatches');
      if (!dispatches.length) {
        R.show([R.el('p', { class: 'teller-panel-note', text: 'No paper letters are on their way to you. Posted letters appear here once they are prepared.' })]);
        return;
      }
      R.show([R.el('ul', { class: 'teller-list' }, dispatches.map(function (item) {
        return R.el('li', { class: 'teller-list-item is-static' }, [
          R.el('span', { class: 'teller-list-meta', text: 'Issue ' + (item.issue_number || '—') + ' · prepared ' + R.formatDate(item.prepared_at) }),
          R.el('span', { class: 'teller-list-title', text: item.status.replace('_', ' ') + (item.tracking_code ? ' · tracking ' + item.tracking_code : '') })
        ]);
      }))]);
    } catch (error) { R.showError(error); }
  }

  R.services.current = showCurrent;
  R.services.how = showHow;
  R.services.track = showTrack;
})();
