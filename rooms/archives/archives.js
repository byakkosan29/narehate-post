/*
 * FILE NOTE
 * What: Archives. "My Archive" files the reader's letters by issue (member action "mymail", "letterread");
 * "Past Issues" lists published issues (public action "issues").
 */
(function () {
  const R = window.NarehateRoom;

  async function showLetter(archiveId) {
    R.open('Letter');
    try {
      const { letter } = await R.api('letterread', { archiveId: archiveId });
      const from = [letter.character_name, letter.character_role].filter(Boolean).join(', ');
      R.show([
        R.el('p', { class: 'teller-list-meta', text: 'Issue ' + (letter.issue_number || '—') + (letter.issue_title ? ' · ' + letter.issue_title : '') }),
        R.el('h4', { class: 'teller-letter-title', text: letter.title }),
        from || letter.location_name
          ? R.el('p', { class: 'teller-letter-from', text: [from && ('From ' + from), letter.location_name].filter(Boolean).join(' · ') })
          : null,
        R.el('div', { class: 'teller-letter-body', text: letter.body || '(This letter has no text yet.)' }),
        R.el('button', { type: 'button', class: 'teller-panel-button', text: '← Back to my archive', onclick: showMine })
      ]);
    } catch (error) { R.showError(error); }
  }

  async function showMine() {
    R.open('My Archive');
    if (!R.sessionToken()) { R.show([R.signedOutNote()]); return; }
    try {
      const { mail } = await R.api('mymail');
      if (!mail.length) {
        R.show([R.el('p', { class: 'teller-panel-note', text: 'Your archive is empty. Letters are filed here once they reach you.' })]);
        return;
      }
      const groups = {};
      mail.forEach(function (item) {
        const key = item.issue_number || '—';
        (groups[key] = groups[key] || { title: item.issue_title, items: [] }).items.push(item);
      });
      const nodes = [];
      Object.keys(groups).sort().reverse().forEach(function (number) {
        const group = groups[number];
        nodes.push(R.el('h4', { class: 'teller-letter-title', text: 'Issue ' + number + (group.title ? ' · ' + group.title : '') }));
        nodes.push(R.el('ul', { class: 'teller-list' }, group.items.map(function (item) {
          return R.el('li', {}, [
            R.el('button', { type: 'button', class: 'teller-list-item' + (item.read_at ? '' : ' is-unread'), onclick: function () { showLetter(item.archive_id); } }, [
              R.el('span', { class: 'teller-list-meta', text: R.formatDate(item.date) + (item.read_at ? '' : ' · unread') }),
              R.el('span', { class: 'teller-list-title', text: item.title || 'Untitled letter' })
            ])
          ]);
        })));
      });
      R.show(nodes);
    } catch (error) { R.showError(error); }
  }

  async function showIssues() {
    R.open('Past Issues');
    try {
      const { issues } = await R.api('issues');
      if (!issues.length) {
        R.show([R.el('p', { class: 'teller-panel-note', text: 'No issue has left the office yet. The first one is being written.' })]);
        return;
      }
      R.show([R.el('ul', { class: 'teller-list' }, issues.map(function (issue) {
        return R.el('li', { class: 'teller-list-item is-static' }, [
          R.el('span', { class: 'teller-list-meta', text: 'Issue ' + issue.issue_number + ' · ' + R.formatDate(issue.release_date) + ' · ' + issue.letter_count + ' letter(s)' }),
          R.el('span', { class: 'teller-list-title', text: issue.title }),
          issue.description ? R.el('span', { class: 'room-card-text', text: issue.description }) : null
        ]);
      }))]);
    } catch (error) { R.showError(error); }
  }

  R.services.mine = showMine;
  R.services.issues = showIssues;
})();
