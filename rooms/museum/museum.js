/*
 * FILE NOTE
 * What: Postal Museum. "The Correspondents" shows the characters (public action "town"); "The Collection" shows
 * ARCHIVED issues (public action "issues"). Rio adds characters in the admin desk → Town.
 */
(function () {
  const R = window.NarehateRoom;

  async function showPeople() {
    R.open('The Correspondents');
    try {
      const { characters } = await R.api('town');
      if (!characters.length) {
        R.show([R.el('p', { class: 'teller-panel-note', text: 'The portrait hall is still empty. The curators are waiting for the first letters.' })]);
        return;
      }
      R.show(characters.map(function (person) {
        return R.el('article', { class: 'room-card' }, [
          R.el('span', { class: 'room-card-meta', text: person.role || 'Correspondent' }),
          R.el('span', { class: 'room-card-title', text: person.name }),
          person.description ? R.el('span', { class: 'room-card-text', text: person.description }) : null
        ]);
      }));
    } catch (error) { R.showError(error); }
  }

  async function showCollection() {
    R.open('The Collection');
    try {
      const { issues } = await R.api('issues');
      const kept = issues.filter(function (issue) { return issue.status === 'ARCHIVED'; });
      if (!kept.length) {
        R.show([R.el('p', { class: 'teller-panel-note', text: 'Nothing is under glass yet. Issues join the collection once they are retired.' })]);
        return;
      }
      R.show(kept.map(function (issue) {
        return R.el('article', { class: 'room-card' }, [
          R.el('span', { class: 'room-card-meta', text: 'Issue ' + issue.issue_number + ' · ' + R.formatDate(issue.release_date) }),
          R.el('span', { class: 'room-card-title', text: issue.title }),
          issue.description ? R.el('span', { class: 'room-card-text', text: issue.description }) : null
        ]);
      }));
    } catch (error) { R.showError(error); }
  }

  R.services.people = showPeople;
  R.services.collection = showCollection;
})();
