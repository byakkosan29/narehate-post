/*
 * FILE NOTE
 * What: Notice Board. Shows ACTIVE, not-expired notices (public action "notices"). Rio posts them in the admin desk → Notices.
 */
(function () {
  const R = window.NarehateRoom;
  const board = document.getElementById('room-board');

  function card(notice) {
    return R.el('article', { class: 'room-card' }, [
      R.el('span', { class: 'room-card-meta', text: [notice.category, R.formatDate(notice.published_at)].filter(Boolean).join(' · ') }),
      R.el('span', { class: 'room-card-title', text: notice.title }),
      notice.content ? R.el('span', { class: 'room-card-text', text: notice.content }) : null
    ]);
  }

  R.api('notices').then(function (result) {
    board.replaceChildren.apply(board, result.notices.length
      ? result.notices.map(card)
      : [R.el('p', { class: 'room-empty', text: 'The board is empty today. Nothing ordinary or unusual to report.' })]);
  }).catch(function (error) {
    board.replaceChildren(R.el('p', { class: 'room-empty', text: error.message }));
  });
})();
