/*
 * FILE NOTE
 * What: shared helpers for every room except the Teller (which keeps its own copy in teller.js): the API call, a safe
 * element builder (text only, never innerHTML), the pop-up panel, the back button and opening another room.
 * Careful: reads the session that app.js keeps in localStorage under NAREHATE_SESSION; do not rename that key.
 * Used by: rooms/<room>/<room>.html, loaded before the room's own script. Exposes window.NarehateRoom.
 */
(function () {
  const panel = document.getElementById('room-panel');
  const panelTitle = document.getElementById('room-panel-title');
  const panelBody = document.getElementById('room-panel-body');
  const panelClose = document.getElementById('room-panel-close');
  let lastFocus = null;

  function sessionToken() {
    try {
      const saved = JSON.parse(localStorage.getItem('NAREHATE_SESSION') || 'null');
      return saved && saved.sessionToken ? saved.sessionToken : null;
    } catch (error) {
      return null;
    }
  }

  async function api(action, data) {
    const response = await fetch('/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(Object.assign({ action: action, sessionToken: sessionToken() }, data || {}))
    });
    let result = null;
    try { result = await response.json(); } catch (error) { /* handled below */ }
    if (!response.ok || !result || result.success !== true) {
      const error = new Error(result && result.error ? result.error : 'The postal service did not answer.');
      error.status = response.status;
      throw error;
    }
    return result;
  }

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    Object.entries(attrs || {}).forEach(function ([key, value]) {
      if (key === 'text') node.textContent = value;
      else if (key === 'onclick') node.addEventListener('click', value);
      else if (value !== null && value !== undefined && value !== false) node.setAttribute(key, value);
    });
    (children || []).forEach(function (child) {
      if (child === null || child === undefined || child === false) return;
      node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    });
    return node;
  }

  function formatDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    return isNaN(date) ? value : date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  }

  function open(title) {
    if (!panel) return;
    lastFocus = document.activeElement;
    panelTitle.textContent = title;
    panelBody.replaceChildren(el('p', { class: 'teller-panel-note', text: 'One moment, the clerk is checking the registry…' }));
    panel.hidden = false;
    panelClose.focus();
  }

  function close() {
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function show(nodes) {
    panelBody.replaceChildren.apply(panelBody, nodes.filter(Boolean));
  }

  function signedOutNote() {
    return el('p', { class: 'teller-panel-error', text: 'This desk needs your registry. Please go back to the Central Office, sign in, and come again.' });
  }

  function showError(error) {
    const signedOut = !sessionToken() || error.status === 401;
    show([signedOut ? signedOutNote() : el('p', { class: 'teller-panel-error', text: error.message })]);
  }

  /* Ask the main page to open another room (works only inside the office). */
  function openRoom(key) {
    if (window.parent && window.parent !== window && typeof window.parent.openRoom === 'function') {
      window.parent.openRoom(key);
    } else {
      window.location.href = '/';
    }
  }

  if (panel) {
    panelClose.addEventListener('click', close);
    panel.addEventListener('click', function (event) { if (event.target === panel) close(); });
    document.addEventListener('keydown', function (event) { if (event.key === 'Escape') close(); });
  }

  const back = document.getElementById('room-back');
  if (back) {
    back.addEventListener('click', function () {
      if (window.parent && window.parent !== window && typeof window.parent.closeRoom === 'function') {
        window.parent.closeRoom();
        return;
      }
      window.location.href = '/';
    });
  }

  document.querySelectorAll('[data-service]').forEach(function (button) {
    button.addEventListener('click', function () {
      const handler = window.NarehateRoom.services[button.dataset.service];
      if (handler) handler();
    });
  });

  window.NarehateRoom = {
    api: api, el: el, formatDate: formatDate, open: open, close: close, show: show,
    showError: showError, signedOutNote: signedOutNote, sessionToken: sessionToken, openRoom: openRoom,
    services: {}
  };
})();
