/*
 * FILE NOTE
 * What: Map Room. Lists the places of Narehate (locations table, public action "town"). Rio adds places in the admin desk → Town.
 */
(function () {
  const R = window.NarehateRoom;
  const board = document.getElementById('room-board');

  function card(place) {
    return R.el('button', { type: 'button', class: 'room-card', onclick: function () {
      R.open(place.name);
      R.show([
        place.type ? R.el('p', { class: 'teller-list-meta', text: place.type }) : null,
        R.el('div', { class: 'teller-letter-body', text: place.description || 'The cartographers have not described this place yet.' })
      ]);
    } }, [
      R.el('span', { class: 'room-card-meta', text: place.type || 'Place' }),
      R.el('span', { class: 'room-card-title', text: place.name })
    ]);
  }

  R.api('town').then(function (result) {
    board.replaceChildren.apply(board, result.locations.length
      ? result.locations.map(card)
      : [R.el('p', { class: 'room-empty', text: 'The map is still blank. The first places will be drawn in as the letters arrive.' })]);
  }).catch(function (error) {
    board.replaceChildren(R.el('p', { class: 'room-empty', text: error.message }));
  });
})();
