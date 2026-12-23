/*
 * FILE NOTE
 * What: The admin desk logic. Calls /api with the X-Admin-Token header; the token lives only in sessionStorage for the open tab.
 * Careful: never save the token anywhere else. All admin actions are listed in the ADMIN group of functions/api/[[path]].js.
 */
/* =========================================================
   NAREHATE POSTAL SERVICE — STAFF ROOM
   admin.js: the scriptorium.
   Every action goes to /api with the staff token in the
   X-Admin-Token header; the server decides, never this page.
   Token is kept in sessionStorage (this tab only).
   ========================================================= */
(function () {
  'use strict';

  const TOKEN_KEY = 'NAREHATE_ADMIN_TOKEN';
  const $ = (selector, root) => (root || document).querySelector(selector);
  const state = {
    issues: [], letters: [], characters: [], locations: [],
    issueId: null,            // selected issue ('' = creating a new one)
    letterEdit: null,         // letter being edited, or {} for a new one, or null
    preview: false,
    counts: null, emailReady: false
  };

  /* ---------- helpers ---------- */
  // The reader session the rest of the site already keeps (same origin).
  function readerToken() {
    try { const s = JSON.parse(localStorage.getItem('NAREHATE_SESSION') || 'null'); return (s && s.sessionToken) || ''; } catch (e) { return ''; }
  }
  async function api(action, data) {
    let response;
    try {
      response = await fetch('/api', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Admin-Token': sessionStorage.getItem(TOKEN_KEY) || '' },
        body: JSON.stringify(Object.assign({ action, sessionToken: readerToken() }, data || {}))
      });
    } catch (error) {
      throw new Error('The post office could not be reached.');
    }
    let result = null;
    try { result = await response.json(); } catch (error) { /* below */ }
    if (!response.ok || !result || result.success !== true) {
      const error = new Error(result && result.error ? result.error : 'Request failed.');
      error.status = response.status;
      throw error;
    }
    return result;
  }

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([key, value]) => {
      if (key === 'text') node.textContent = value;
      else if (key === 'onclick') node.addEventListener('click', value);
      else if (key === 'value') node.value = value;
      else if (value !== null && value !== undefined && value !== false) node.setAttribute(key, value === true ? '' : value);
    });
    [].concat(children || []).forEach((child) => {
      if (child === null || child === undefined || child === false) return;
      node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    });
    return node;
  }

  const short = (value) => (value ? String(value).slice(0, 10) : '—');
  const seal = (status) => el('span', { class: 'ui-seal is-' + String(status || 'draft').toLowerCase(), text: String(status || 'DRAFT').replace('_', ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()) });
  const options = (list, selected, blank) => [blank ? el('option', { value: '', text: blank }) : null].concat(list.map(([value, label]) => el('option', { value, text: label, selected: value === selected })));

  function table(headers, rows, emptyText) {
    if (!rows.length) return empty('Nothing here yet', emptyText || '');
    return el('div', { class: 'table-wrap' }, [el('table', {}, [
      el('thead', {}, [el('tr', {}, headers.map((h) => el('th', { text: h, scope: 'col' })))]),
      el('tbody', {}, rows.map((cells) => el('tr', {}, cells.map((c) => el('td', { class: c && c.isActions ? 'actions' : null }, [c instanceof Node ? c : document.createTextNode(c == null ? '' : String(c))])))))
    ])]);
  }
  function actions(...nodes) { const d = el('div', {}, nodes); d.isActions = true; return d; }
  function empty(title, text, button) { return el('div', { class: 'empty' }, [el('h4', { text: title }), text ? el('p', { text }) : null, button]); }

  function field(label, control, wide) { return el('label', { class: 'ui-field' + (wide ? ' wide' : '') }, [el('span', { text: label }), control]); }
  function input(name, value, attrs) { return el('input', Object.assign({ class: 'ui-input', name, value: value == null ? '' : value }, attrs || {})); }
  function select(name, list, selected, blank) { return el('select', { class: 'ui-select', name }, options(list, selected, blank)); }
  function formData(form) { return Object.fromEntries(new FormData(form).entries()); }

  function flash(message, isError) {
    const box = $('#flash');
    box.textContent = message;
    box.className = 'flash' + (isError ? ' is-error' : '');
    box.hidden = false;
    clearTimeout(flash.timer);
    flash.timer = setTimeout(() => { box.hidden = true; }, isError ? 9000 : 5000);
  }

  function confirmDialog(title, text, okLabel, danger) {
    const dialog = $('#confirm');
    $('#confirm-title').textContent = title;
    $('#confirm-text').textContent = text;
    const ok = $('#confirm-ok');
    ok.textContent = okLabel || 'Confirm';
    ok.classList.toggle('is-danger', !!danger);
    ok.classList.toggle('is-primary', !danger);
    return new Promise((resolve) => {
      dialog.addEventListener('close', () => resolve(dialog.returnValue === 'yes'), { once: true });
      dialog.returnValue = 'no';
      dialog.showModal();
    });
  }

  async function guard(task, button) {
    if (button) button.setAttribute('aria-busy', 'true');
    try { await task(); } catch (error) {
      if (error.status === 401 || error.status === 503) { lock(); const box = $('#unlock-error'); box.textContent = error.message; box.hidden = false; return; }
      flash(error.message, true);
    } finally { if (button) button.removeAttribute('aria-busy'); }
  }

  /* ---------- lock / unlock ---------- */
  function lock() {
    sessionStorage.removeItem(TOKEN_KEY);
    $('#desk').hidden = true;
    $('#lock').hidden = true;
    $('#quick').hidden = true;
    $('#jump-btn').hidden = true;
    $('#unlock').hidden = false;
  }
  async function unlock() {
    await api('adminoverview');
    $('#unlock').hidden = true;
    $('#unlock-error').hidden = true;
    $('#desk').hidden = false;
    $('#lock').hidden = false;
    $('#quick').hidden = false;
    $('#jump-btn').hidden = false;
    show(location.hash.slice(1) || (function () { try { return localStorage.getItem('nps-last-tab'); } catch (e) { return ''; } })() || 'overview');
  }
  function unlockError(message) { const box = $('#unlock-error'); box.textContent = message; box.hidden = false; }
  async function afterSignIn() {
    const st = await api('staffstatus');
    if (st.isStaff) return unlock();
    $('#claim-box').hidden = !st.canClaim;
    unlockError(st.canClaim ? 'This account is not staff yet.' : 'This account is not staff. Ask the Staff Room keeper to add you.');
  }
  $('#unlock-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const token = $('#token').value.trim();
    const identifier = $('#staff-user').value.trim();
    const password = $('#staff-pass').value;
    $('#unlock-error').hidden = true;
    if (token) {
      sessionStorage.setItem(TOKEN_KEY, token);
      $('#token').value = '';
      guard(unlock, event.submitter);
      return;
    }
    if (!identifier || !password) { unlockError('Enter your username and password.'); return; }
    guard(async () => {
      const result = await api('credentiallogin', { identifier, password, sessionToken: '' });
      localStorage.setItem('NAREHATE_SESSION', JSON.stringify({ sessionToken: result.sessionToken, expiresAt: result.expiresAt || null }));
      $('#staff-pass').value = '';
      await afterSignIn();
    }, event.submitter);
  });
  $('#claim-btn').addEventListener('click', () => guard(async () => {
    const ownerKey = $('#claim-key').value.trim();
    if (!ownerKey) { unlockError('Type the owner key first.'); $('#claim-key').focus(); return; }
    await api('staffclaim', { ownerKey });
    $('#claim-key').value = '';
    $('#claim-box').hidden = true;
    await unlock();
  }, $('#claim-btn')));
  $('#lock').addEventListener('click', lock);
  $('#side-lock').addEventListener('click', lock);

  /* ---------- navigation ---------- */
  const loaders = {
    overview: loadOverview, issues: loadIssues, cast: loadCast, notices: loadNotices, paper: () => {}, letter: () => {}, rooms: loadRooms,
    settings: loadSettings, correspondents: () => loadUsers(), subscribers: loadSubscribers, orders: loadOrders, monthly: loadMonthly, dispatch: loadDispatches
  };
  function show(tab) {
    if (!loaders[tab]) tab = 'overview';
    document.querySelectorAll('[data-tab]').forEach((a) => { if (a.getAttribute('aria-current')) a.removeAttribute('aria-current'); if (a.dataset.tab === tab || (a.dataset.also || '').split(' ').includes(tab)) a.setAttribute('aria-current', 'page'); });
    try { localStorage.setItem('nps-last-tab', tab); } catch (e) { /* ignore */ }
    $('#tab-more').setAttribute('aria-expanded', 'false');
    window.scrollTo(0, 0);
    document.querySelectorAll('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== tab; });
    $('#side').classList.remove('is-open');
    $('#menu-toggle').setAttribute('aria-expanded', 'false');
    if (location.hash !== '#' + tab) history.replaceState(null, '', '#' + tab);
    return guard(loaders[tab]);
  }
  window.addEventListener('hashchange', () => { if (!$('#desk').hidden) show(location.hash.slice(1)); });
  $('#menu-toggle').addEventListener('click', () => {
    const open = $('#side').classList.toggle('is-open');
    $('#menu-toggle').setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  $('#tab-more').addEventListener('click', () => {
    const open = $('#side').classList.toggle('is-open');
    $('#tab-more').setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  document.addEventListener('click', (e) => { if ($('#side').classList.contains('is-open') && !e.target.closest('#side, #tab-more, #menu-toggle')) { $('#side').classList.remove('is-open'); $('#tab-more').setAttribute('aria-expanded', 'false'); } });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('#side').classList.remove('is-open'); });

  /* <Start> MENU RAIL: shrink the side menu to icons on desktop (remembered) */
  (function () {
    const desk = $('#desk'), btn = $('#rail-toggle');
    const set = (on) => { desk.classList.toggle('rail', on); btn.setAttribute('aria-pressed', on ? 'true' : 'false'); try { localStorage.setItem('nps-rail', on ? '1' : '0'); } catch (e) { /* ignore */ } };
    try { if (localStorage.getItem('nps-rail') === '1') set(true); } catch (e) { /* ignore */ }
    btn.addEventListener('click', () => set(!desk.classList.contains('rail')));
  })();
  /* <Finish> MENU RAIL */

  /* <Start> JUMP TO: one box to reach any section, issue, letter, character or place (press / or tap Jump to...) */
  const TABS = [['overview', 'Overview'], ['issues', 'Issues & letters'], ['cast', 'Characters & places'], ['notices', 'Notices'], ['rooms', 'Front page rooms (map, museum, archives, dispatch)'], ['paper', 'Newspaper maker'], ['letter', 'Handwritten letter maker'], ['orders', 'Shopee orders'], ['correspondents', 'Correspondents'], ['subscribers', 'Subscriptions'], ['monthly', 'Monthly run'], ['dispatch', 'Paper dispatch'], ['settings', 'Site settings']];
  function jumpItems() {
    const out = TABS.map(([t, l]) => ({ label: l, hint: 'section', go: () => show(t) }));
    state.issues.forEach((i) => out.push({ label: 'Issue ' + i.issue_number + ' \u00b7 ' + (i.title || ''), hint: 'issue', go: async () => { state.issueId = i.issue_id; state.letterEdit = null; await show('issues'); } }));
    state.letters.forEach((l) => out.push({ label: l.title || 'Untitled letter', hint: 'letter', go: async () => { state.issueId = l.issue_id; state.letterEdit = l; state.preview = false; await show('issues'); const ed = $('#letter-editor'); if (ed) ed.scrollIntoView({ block: 'start' }); } }));
    state.characters.forEach((c) => out.push({ label: c.name, hint: 'character', go: () => show('cast') }));
    state.locations.forEach((c) => out.push({ label: c.name, hint: 'place', go: () => show('cast') }));
    return out;
  }
  function jumpPaint() {
    const q = $('#jump-q').value.trim().toLowerCase();
    const list = jumpItems().filter((x) => !q || x.label.toLowerCase().includes(q) || x.hint.includes(q)).slice(0, 30);
    $('#jump-list').replaceChildren(...(list.length ? list.map((x) => el('li', {}, [el('button', { type: 'button', role: 'option', onclick: () => { $('#jump').close(); guard(x.go); } }, [el('span', { text: x.label }), el('small', { text: x.hint })])])) : [el('li', { class: 'ui-muted', text: 'Nothing found.' })]));
  }
  async function openJump() {
    if ($('#desk').hidden) return;
    $('#side').classList.remove('is-open');
    try { if (!state.issues.length) { const d = await api('adminissues'); state.issues = d.issues; state.letters = d.letters; } if (!state.characters.length && typeof loadCastData === 'function') await loadCastData(); } catch (e) { /* the sections still work */ }
    $('#jump-q').value = ''; jumpPaint();
    if (!$('#jump').open) $('#jump').showModal();
    $('#jump-q').focus();
  }
  $('#jump-btn').addEventListener('click', openJump);
  $('#jump-q').addEventListener('input', jumpPaint);
  $('#jump-q').addEventListener('keydown', (e) => { if (e.key === 'Enter') { const b = $('#jump-list button'); if (b) b.click(); } });
  $('#jump').addEventListener('click', (e) => { if (e.target === $('#jump')) $('#jump').close(); });
  document.addEventListener('keydown', (e) => { const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target.tagName || '')) || e.target.isContentEditable; if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); openJump(); } });
  /* <Finish> JUMP TO */

  /* ---------- overview ---------- */
  async function loadOverview() {
    const [{ counts, emailReady }, issueData, site] = await Promise.all([api('adminoverview'), api('adminissues'), api('sitesettings')]);
    state.counts = counts; state.emailReady = emailReady; state.issues = issueData.issues; state.letters = issueData.letters;
    const labels = [['correspondents', 'Correspondents'], ['activeSubscriptions', 'Active subscriptions'], ['pendingOrders', 'Shopee orders waiting'], ['issues', 'Issues'], ['letters', 'Letters'], ['queuedEmails', 'Emails queued']];
    $('#counts').replaceChildren(...labels.map(([k, l]) => el('div', {}, [el('dd', { text: String(counts[k]) }), el('dt', { text: l })])));
    const pending = $('#nav-pending');
    pending.textContent = counts.pendingSubscriptions;
    pending.hidden = !counts.pendingSubscriptions;
    setOrderCount(counts.pendingOrders);

    const cards = [];
    // <Start> TO-DO CARDS
    const due = site.nextIssueDate ? new Date(site.nextIssueDate + 'T00:00:00') : null;
    const days = due ? Math.round((due - new Date(new Date().toDateString())) / 86400000) : null;
    const when = due ? due.toLocaleDateString(undefined, { day: 'numeric', month: 'long' }) + (days === 0 ? ' (today)' : days === 1 ? ' (tomorrow)' : ' (in ' + days + ' days)') : 'on the issue day';
    const latest = state.issues.slice().sort((x, y) => String(y.issue_number).localeCompare(String(x.issue_number), undefined, { numeric: true }))[0];
    if (!latest) {
      cards.push(todo('No issue yet', 'The next post goes out ' + when + '. Start with issue 001.', 'Create the first issue', () => openNew('issue'), true));
    } else {
      const own = state.letters.filter((l) => l.issue_id === latest.issue_id);
      const drafts = own.filter((l) => l.status !== 'PUBLISHED').length;
      const nocast = own.filter((l) => !l.character_id || !l.location_id).length;
      const problems = [];
      if (!own.length) problems.push('it has no letters yet');
      if (drafts) problems.push(drafts + (drafts === 1 ? ' letter is' : ' letters are') + ' still a draft');
      if (nocast) problems.push(nocast + (nocast === 1 ? ' letter has' : ' letters have') + ' no character or place');
      if (latest.status !== 'PUBLISHED') problems.push('the issue is not published');
      const ready = !problems.length;
      cards.push(todo('Issue ' + latest.issue_number + ' \u00b7 ' + latest.title, 'Next post: ' + when + '. ' + (ready ? 'Everything is ready.' : 'Not ready: ' + problems.join(', ') + '.'),
        ready ? 'Open issue' : 'Finish it', () => { state.issueId = latest.issue_id; state.letterEdit = null; show('issues'); }, !ready, ready ? 'ok' : 'warn'));
    }
    if (counts.pendingOrders) cards.push(todo('Shopee orders waiting', counts.pendingOrders + (counts.pendingOrders === 1 ? ' reader has' : ' readers have') + ' sent an order number. Match it in Shopee, then confirm.', 'Review orders', () => show('orders'), true, 'warn'));
    if (counts.pendingSubscriptions) cards.push(todo('Payments waiting', counts.pendingSubscriptions + (counts.pendingSubscriptions === 1 ? ' reader is' : ' readers are') + ' waiting for you to confirm payment.', 'Review', () => show('subscribers'), true, 'warn'));
    if (counts.queuedEmails && emailReady) cards.push(todo('Emails are queued', counts.queuedEmails + ' waiting to be sent.', 'Open the monthly run', () => show('monthly'), false));
    // <Finish> TO-DO CARDS
    $('#todo').replaceChildren(...cards);
    $('#quick-row').replaceChildren(...QUICK.map(([k, label]) => el('button', { type: 'button', class: 'ui-btn', text: '+ ' + label, onclick: () => openNew(k) })),
      el('button', { type: 'button', class: 'ui-btn is-quiet', text: 'Make newspaper', onclick: () => show('paper') }),
      el('button', { type: 'button', class: 'ui-btn is-quiet', text: 'Handwritten letter', onclick: () => show('letter') }));
    $('#email-state').textContent = emailReady ? 'Email sending is ON.' : 'Email sending is OFF. Emails are queued but nothing is sent until an email service is set up (README \u2192 Email sending).';
  }
  function todo(title, text, button, onclick, primary, tone) {
    return el('div', { class: 'attn ui-glass on-dark' + (tone ? ' is-' + tone : '') }, [
      el('div', {}, [el('strong', { text: title }), el('p', { class: 'ui-muted', text: text })]),
      el('button', { type: 'button', class: 'ui-btn is-small' + (primary ? ' is-primary' : ''), text: button, onclick })
    ]);
  }

  /* <Start> QUICK ADD: one + New menu, and a helper that opens the right editor */
  const QUICK = [['issue', 'Issue'], ['letter', 'Letter'], ['notice', 'Notice'], ['character', 'Character'], ['place', 'Place']];
  async function openNew(kind) {
    setQuick(false);
    if (kind === 'issue') {
      await show('issues'); state.issueId = ''; state.letterEdit = null; renderIssues();
    } else if (kind === 'letter') {
      await show('issues');
      if (!state.issues.length) { flash('Create an issue first, then add its letters.'); state.issueId = ''; renderIssues(); return; }
      if (!state.issues.some((i) => i.issue_id === state.issueId)) state.issueId = state.issues[0].issue_id;
      state.letterEdit = {}; state.preview = false; renderIssues();
      const ed = $('#letter-editor'); if (ed) { ed.scrollIntoView({ behavior: 'smooth', block: 'start' }); const f = ed.querySelector('input[name=title]'); if (f) f.focus(); }
    } else if (kind === 'notice') {
      await show('notices'); renderNotices({}); const f = document.querySelector('#notice-editor input[name=title]'); if (f) f.focus();
    } else {
      await show('cast');
      const f = document.querySelector(kind === 'character' ? '#cast-characters input[name=name]' : '#cast-locations input[name=name]');
      if (f) { f.scrollIntoView({ behavior: 'smooth', block: 'center' }); f.focus(); }
    }
  }
  function setQuick(open) {
    $('#quick-menu').hidden = !open;
    $('#quick-btn').setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) { const first = $('#quick-menu button'); if (first) first.focus(); }
  }
  $('#quick-btn').addEventListener('click', () => setQuick($('#quick-menu').hidden));
  $('#quick-menu').addEventListener('click', (e) => { const b = e.target.closest('[data-new]'); if (b) guard(() => openNew(b.dataset.new)); });
  document.addEventListener('click', (e) => { if (!e.target.closest('#quick')) setQuick(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (!$('#quick-menu').hidden) { setQuick(false); $('#quick-btn').focus(); } return; }
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target.tagName || '')) || e.target.isContentEditable;
    if (e.key === 'n' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey && !$('#desk').hidden) { e.preventDefault(); setQuick(true); }
  });
  /* <Finish> QUICK ADD */

  /* ---------- issues & letters ---------- */
  async function loadIssues() {
    const [issues, cast, site] = await Promise.all([api('adminissues'), loadCastData(), api('sitesettings').catch(() => ({}))]);
    state.issues = issues.issues; state.letters = issues.letters; state.nextDate = site.nextIssueDate || '';
    if (state.issueId === null && state.issues.length) state.issueId = state.issues[0].issue_id;
    if (state.issueId && !state.issues.some((i) => i.issue_id === state.issueId)) state.issueId = state.issues[0] ? state.issues[0].issue_id : null;
    renderIssues();
  }
  async function loadCastData() {
    const [c, l] = await Promise.all([api('admincharacters'), api('adminlocations')]);
    state.characters = c.characters; state.locations = l.locations;
  }

  function renderIssues() {
    const list = $('#issue-list');
    list.replaceChildren(...(state.issues.length ? state.issues.map((issue) => {
      const mine = state.letters.filter((l) => l.issue_id === issue.issue_id);
      const n = mine.length; const drafts = mine.filter((l) => l.status !== 'PUBLISHED').length;
      return el('button', { type: 'button', role: 'listitem', class: 'issue-pick', 'aria-current': issue.issue_id === state.issueId ? 'true' : null, onclick: () => { state.issueId = issue.issue_id; state.letterEdit = null; renderIssues(); } }, [
        el('strong', { text: issue.issue_number + ' · ' + issue.title }),
        el('small', {}, [seal(issue.status), n + (n === 1 ? ' letter' : ' letters') + (drafts ? ' \u00b7 ' + drafts + (drafts === 1 ? ' draft' : ' drafts') : '')])
      ]);
    }) : [empty('No issues yet', 'Create issue 001 to begin.')]));

    const detail = $('#issue-detail');
    const issue = state.issues.find((i) => i.issue_id === state.issueId);
    if (state.issueId === '' || !issue) {
      detail.replaceChildren(issueForm(null));
      return;
    }
    detail.replaceChildren(stepper(issue), issuePanel(issue), lettersPanel(issue));
    if (state.letterEdit) detail.appendChild(letterEditor(issue));
    detail.appendChild(publishPanel(issue));
  }

  // <Start> IMAGE PICKER: choose a picture; it is shrunk in the browser, stored, and its address saved in the field
  function imagePicker(name, current) {
    const hidden = el('input', { type: 'hidden', name, value: current || '' });
    const img = el('img', { class: 'img-prev', alt: '', hidden: !current, src: current || '' });
    const note = el('span', { class: 'ui-hint', text: current ? 'Cover picture set.' : 'PNG, JPEG or WebP. It is resized for you.' });
    const file = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', class: 'ui-sr', id: 'pick-' + name });
    const remove = el('button', { type: 'button', class: 'ui-btn is-small is-quiet', text: 'Remove', hidden: !current, onclick: () => { hidden.value = ''; img.hidden = true; img.removeAttribute('src'); remove.hidden = true; note.textContent = 'Cover removed. Save the issue to keep this.'; } });
    file.addEventListener('change', () => {
      const f = file.files && file.files[0]; if (!f) return;
      guard(async () => {
        note.textContent = 'Preparing the picture…';
        const bmp = await createImageBitmap(f);
        const scale = Math.min(1, 1200 / Math.max(bmp.width, bmp.height));
        const c = document.createElement('canvas'); c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
        c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
        let dataUrl = c.toDataURL('image/webp', 0.85); if (!dataUrl.startsWith('data:image/webp')) dataUrl = c.toDataURL('image/jpeg', 0.85);
        const r = await api('adminimageupload', { dataUrl });
        hidden.value = r.url; img.src = r.url; img.hidden = false; remove.hidden = false;
        note.textContent = 'Picture ready. Save the issue to keep it.';
      });
    });
    return el('div', { class: 'ui-field image-field' }, [el('span', { text: 'Cover picture' }), img,
      el('div', { class: 'row' }, [el('label', { class: 'ui-btn is-small', for: 'pick-' + name, text: 'Choose picture' }), remove]), file, hidden, note]);
  }
  // <Finish> IMAGE PICKER

  function suggestNumber() {
    const nums = state.issues.map((i) => parseInt(i.issue_number, 10)).filter((n) => !isNaN(n));
    return String((nums.length ? Math.max(...nums) : 0) + 1).padStart(3, '0');
  }
  function issueForm(issue) {
    const form = el('form', { class: 'form', novalidate: true }, [
      el('input', { type: 'hidden', name: 'issue_id', value: issue ? issue.issue_id : '' }),
      field('Issue number', input('issue_number', issue ? issue.issue_number : suggestNumber(), { placeholder: '001', required: true, class: 'ui-input' })),
      field('Title', input('title', issue && issue.title, { required: true })),
      field('Release date', input('release_date', issue ? issue.release_date : state.nextDate, { type: 'date' })),
      field('Status', select('status', [['DRAFT', 'Draft'], ['PUBLISHED', 'Published'], ['ARCHIVED', 'Archived']], issue ? issue.status : 'DRAFT')),
      field('Description', el('textarea', { class: 'ui-textarea', name: 'description', rows: 3, text: issue ? issue.description || '' : '' }), true),
      field('Price shown to readers', input('price', issue && issue.price)),
      field('Shop link', input('shop_url', issue && issue.shop_url, { type: 'url' })),
      field('Button label', input('cta_label', issue && issue.cta_label)),
      imagePicker('hero_image', issue && issue.hero_image),
      el('div', { class: 'form-actions' }, [
        el('button', { type: 'submit', class: 'ui-btn is-primary', text: issue ? 'Save issue' : 'Create issue' }),
        issue ? null : (state.issues.length ? el('button', { type: 'button', class: 'ui-btn is-quiet', text: 'Cancel', onclick: () => { state.issueId = state.issues[0].issue_id; renderIssues(); } }) : null)
      ])
    ]);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const data = formData(form);
      if (!data.issue_number.trim() || !data.title.trim()) { flash('An issue needs a number and a title.', true); return; }
      guard(async () => {
        const result = await api('adminissuesave', { issue: data });
        state.issueId = result.issue.issue_id;
        flash('Issue saved.');
        await loadIssues();
      }, event.submitter);
    });
    return issue ? form : el('div', { class: 'panel' }, [el('h3', { text: 'New issue' }), form]);
  }

  // <Start> GUIDED ISSUE: steps strip, whole-issue preview and a publish checklist
  function readiness(issue) {
    const own = state.letters.filter((l) => l.issue_id === issue.issue_id);
    const checks = [
      [!!issue.release_date, 'It has a release date'],
      [own.length > 0, 'It has at least one letter'],
      [own.length > 0 && own.every((l) => l.character_id && l.location_id), 'Every letter has a character and a place'],
      [own.length > 0 && own.every((l) => l.body && l.body.trim()), 'Every letter has text']
    ];
    const drafts = own.filter((l) => l.status !== 'PUBLISHED').length;
    return { own, checks, drafts, ok: checks.every((c) => c[0]) };
  }
  function stepper(issue) {
    const r = readiness(issue);
    const done = [true, r.own.length > 0, r.ok, issue.status === 'PUBLISHED' && !r.drafts];
    const labels = ['Details', 'Letters', 'Check', 'Publish'];
    const current = done.indexOf(false);
    return el('ol', { class: 'strip', 'aria-label': 'Steps for this issue' }, labels.map((l, i) =>
      el('li', { class: (done[i] ? 'is-done ' : '') + (i === current ? 'is-current' : ''), 'aria-current': i === current ? 'step' : null }, [el('span', { class: 'step-n', text: done[i] ? '\u2713' : String(i + 1) }), l])));
  }
  // <Start> HANDWRITING PREVIEW: shows a letter as handwriting, one style per character (maker lives in ./letter/)
  const HAND_LABELS = { laika: 'Laika', anna: 'Anna', pell: 'Mrs. Pell', clerk: 'Postal clerk', tomas: 'Tomas', quick: 'Quick hand', nps: 'NPS (typed)' };
  function handFor(ch) {
    const key = 'nps-hand:' + (ch ? ch.character_id : 'none');
    try { const saved = localStorage.getItem(key); if (saved && HAND_LABELS[saved]) return { key, style: saved }; } catch (e) {}
    const n = ((ch && (ch.name + ' ' + (ch.role || ''))) || '').toLowerCase();
    const guess = /laika/.test(n) ? 'laika' : /anna/.test(n) ? 'anna' : /pell/.test(n) ? 'pell' : /tomas/.test(n) ? 'tomas'
      : /clerk|petugas|post office/.test(n) ? 'clerk' : /nps|postal service/.test(n) ? 'nps' : 'quick';
    return { key, style: guess };
  }
  let handId = 0;
  function handFrame(text, style) {
    const id = 'hand' + (++handId);
    const f = el('iframe', { title: 'Handwritten letter', class: 'hand-frame', src: './letter/letter.html?embed=1', style: 'width:100%;height:80vh;border:0;background:transparent;display:block' });
    const onMsg = (ev) => {
      // Each repaint makes a new frame: drop the listener once its frame has left the page.
      if (loaded && !f.isConnected) return window.removeEventListener('message', onMsg);
      const d = ev.data;
      if (ev.origin === location.origin && d && d.handDone && d.id === id) f.style.height = Math.max(300, d.height + 8) + 'px';
    };
    let loaded = false;
    window.addEventListener('message', onMsg);
    const send = () => f.contentWindow && f.contentWindow.postMessage({ hand: true, id, text: text || '(no text yet)', style }, location.origin);
    f.addEventListener('load', () => { loaded = true; setTimeout(send, 50); });
    return f;
  }
  function handBlock(ch, text, repaint) {
    const h = handFor(ch);
    const sel = el('select', { class: 'ui-input', style: 'width:auto', 'aria-label': 'Handwriting', onchange: (e) => { try { localStorage.setItem(h.key, e.target.value); } catch (x) {} repaint(); } },
      Object.keys(HAND_LABELS).map((k) => el('option', { value: k, text: HAND_LABELS[k], selected: k === h.style })));
    return el('div', { class: 'hand-block' }, [
      el('p', { class: 'ui-hint', style: 'display:flex;gap:.6rem;align-items:center;flex-wrap:wrap' }, [el('span', { text: 'Handwriting for ' + (ch ? ch.name : 'this letter') + ':' }), sel]),
      handFrame(text, h.style)]);
  }
  // <End> HANDWRITING PREVIEW

  function letterPreview(issue, letter) {
    const ch = state.characters.find((c) => c.character_id === letter.character_id);
    const lo = state.locations.find((x) => x.location_id === letter.location_id);
    return el('article', { class: 'preview' }, [
      el('p', { class: 'ui-label', text: 'Issue ' + issue.issue_number + ' \u00b7 ' + issue.title }),
      el('h4', { text: letter.title || 'Untitled letter' }),
      (ch || lo) ? el('p', { class: 'from', text: (ch ? 'From ' + ch.name : '') + (ch && lo ? ' \u00b7 ' : '') + (lo ? lo.name : '') }) : null,
      el('hr', { class: 'ui-rule is-ornate' }),
      handBlock(ch, letter.body, renderIssues)
    ]);
  }
  function publishPanel(issue) {
    const r = readiness(issue);
    const wrap = el('div', { class: 'panel publish' }, [
      el('div', { class: 'panel-head' }, [el('h3', { text: 'Check and publish' }),
        el('button', { type: 'button', class: 'ui-btn is-small', text: state.previewIssue === issue.issue_id ? 'Hide preview' : 'Preview the whole issue', onclick: () => { state.previewIssue = state.previewIssue === issue.issue_id ? null : issue.issue_id; renderIssues(); } })]),
      el('ul', { class: 'checklist' }, r.checks.map(([ok, text]) => el('li', { class: ok ? 'is-ok' : 'is-todo' }, [el('span', { 'aria-hidden': 'true', text: ok ? '\u2713' : '\u25CB' }), el('span', { class: 'ui-sr', text: ok ? 'Done: ' : 'To do: ' }), text])))
    ]);
    if (state.previewIssue === issue.issue_id) wrap.appendChild(el('div', { class: 'preview-list ui-sheet paper' }, r.own.length ? r.own.map((l) => letterPreview(issue, l)) : [el('p', { class: 'ui-muted', text: 'No letters to preview yet.' })]));
    const already = issue.status === 'PUBLISHED' && !r.drafts;
    wrap.appendChild(el('div', { class: 'form-actions' }, [
      el('button', { type: 'button', class: 'ui-btn is-primary', disabled: !r.ok || already, text: already ? 'Published' : 'Publish this issue', onclick: async () => {
        const n = r.drafts;
        if (!(await confirmDialog('Publish issue ' + issue.issue_number + '?', 'The issue and ' + (n ? n + (n === 1 ? ' draft letter' : ' draft letters') : 'all its letters') + ' become PUBLISHED. Published letters go out in the monthly run.', 'Publish', false))) return;
        guard(async () => {
          for (const l of r.own.filter((x) => x.status !== 'PUBLISHED')) {
            await api('adminlettersave', { letter: { letter_id: l.letter_id, issue_id: issue.issue_id, title: l.title, body: l.body, type: l.type, status: 'PUBLISHED', character_id: l.character_id || '', location_id: l.location_id || '' } });
          }
          await api('adminissuesave', { issue: Object.assign({}, issue, { status: 'PUBLISHED' }) });
          flash('Issue ' + issue.issue_number + ' is published.'); await loadIssues();
        }, null);
      } }),
      r.ok ? null : el('span', { class: 'ui-hint', text: 'Finish the items above to publish.' })
    ]));
    return wrap;
  }
  // <Finish> GUIDED ISSUE

  function issuePanel(issue) {
    const wrap = el('div', { class: 'panel' });
    const head = el('div', { class: 'panel-head' }, [
      el('div', {}, [el('h3', { text: 'Issue ' + issue.issue_number + ' · ' + issue.title }), el('p', { class: 'ui-muted', style: 'margin:4px 0 0', text: (issue.release_date ? 'Releases ' + issue.release_date : 'No release date') + (issue.description ? ' — ' + issue.description : '') })]),
      el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' }, [
        seal(issue.status),
        el('button', { type: 'button', class: 'ui-btn is-small', text: 'Duplicate', onclick: () => guard(() => duplicateIssue(issue)) }),
        el('button', { type: 'button', class: 'ui-btn is-small', text: 'Edit details', onclick: () => { wrap.replaceChildren(el('h3', { text: 'Edit issue ' + issue.issue_number }), issueForm(issue)); } }),
        el('button', { type: 'button', class: 'ui-btn is-small is-danger', text: 'Delete', onclick: async () => {
          if (!(await confirmDialog('Delete issue ' + issue.issue_number + '?', 'Its draft letters are deleted with it. This cannot be undone. An issue that has already gone to readers cannot be deleted; archive it instead.', 'Delete issue', true))) return;
          guard(async () => { await api('adminissuedelete', { issueId: issue.issue_id }); state.issueId = null; flash('Issue deleted.'); await loadIssues(); });
        } })
      ])
    ]);
    wrap.appendChild(head);
    return wrap;
  }

  // <Start> DUPLICATE ISSUE: copies the details and every letter (as drafts) under the next number
  async function duplicateIssue(issue) {
    const nums = state.issues.map((i) => parseInt(i.issue_number, 10)).filter((n) => !isNaN(n));
    const next = String((nums.length ? Math.max(...nums) : 0) + 1).padStart(3, '0');
    const made = await api('adminissuesave', { issue: { issue_number: next, title: issue.title + ' (copy)', description: issue.description || '', status: 'DRAFT', price: issue.price || '', shop_url: issue.shop_url || '', cta_label: issue.cta_label || '', hero_image: issue.hero_image || '' } });
    for (const l of state.letters.filter((x) => x.issue_id === issue.issue_id)) {
      await api('adminlettersave', { letter: { issue_id: made.issue.issue_id, title: l.title, body: l.body, type: l.type, status: 'DRAFT', character_id: l.character_id || '', location_id: l.location_id || '' } });
    }
    state.issueId = made.issue.issue_id; flash('Copied as issue ' + next + '. Change its title and release date.'); await loadIssues();
  }
  // <Finish> DUPLICATE ISSUE

  function lettersPanel(issue) {
    const own = state.letters.filter((l) => l.issue_id === issue.issue_id);
    const name = (id, list, key) => { const f = list.find((x) => x[key] === id); return f ? f.name : '—'; };
    const rows = own.map((letter) => [
      el('span', {}, [el('strong', { text: letter.title }), el('small', { class: 'ui-muted', style: 'display:block', text: (letter.type || 'LETTER').toLowerCase() })]),
      el('span', {}, [name(letter.character_id, state.characters, 'character_id'), el('small', { class: 'ui-muted', style: 'display:block', text: name(letter.location_id, state.locations, 'location_id') })]),
      seal(letter.status),
      actions(
        el('button', { type: 'button', class: 'ui-btn is-small is-quiet', text: 'Edit', onclick: () => { state.letterEdit = letter; state.preview = false; renderIssues(); $('#letter-editor').scrollIntoView({ behavior: 'smooth', block: 'start' }); } }),
        el('button', { type: 'button', class: 'ui-btn is-small is-quiet', text: 'Duplicate', onclick: () => guard(async () => { await api('adminlettersave', { letter: { issue_id: issue.issue_id, title: letter.title + ' (copy)', body: letter.body, type: letter.type, status: 'DRAFT', character_id: letter.character_id || '', location_id: letter.location_id || '' } }); flash('Copied as a draft.'); await loadIssues(); }) }),
        el('button', { type: 'button', class: 'ui-btn is-small is-quiet is-danger', text: 'Delete', onclick: async () => {
          if (!(await confirmDialog('Delete “' + letter.title + '”?', 'A letter that has already reached a reader cannot be deleted. Set it to Draft instead.', 'Delete letter', true))) return;
          guard(async () => { await api('adminletterdelete', { letterId: letter.letter_id }); if (state.letterEdit && state.letterEdit.letter_id === letter.letter_id) state.letterEdit = null; flash('Letter deleted.'); await loadIssues(); });
        } })
      )
    ]);
    return el('div', { class: 'panel' }, [
      el('div', { class: 'panel-head' }, [el('h3', { text: 'Letters' }), el('button', { type: 'button', class: 'ui-btn is-primary is-small', text: 'New letter', onclick: () => { state.letterEdit = {}; state.preview = false; renderIssues(); $('#letter-editor').scrollIntoView({ behavior: 'smooth', block: 'start' }); } })]),
      table(['Letter', 'From \u00b7 place', 'Status', ''], rows, 'This issue has no letters yet. Write the first one.')
    ]);
  }

  function letterEditor(issue) {
    const letter = state.letterEdit;
    const isNew = !letter.letter_id;
    const draft = { title: letter.title || '', body: letter.body || '', type: letter.type || 'LETTER', status: letter.status || 'DRAFT', character_id: letter.character_id || '', location_id: letter.location_id || '' };
    // <Start> AUTOSAVE: the draft is kept in this browser until the letter is saved
    const draftKey = 'nps-draft:' + (letter.letter_id || 'new:' + issue.issue_id);
    let offer = null;
    try { const saved = JSON.parse(localStorage.getItem(draftKey) || 'null'); if (saved && (saved.title || saved.body) && (saved.title !== draft.title || saved.body !== draft.body)) offer = saved; } catch (e) { /* ignore */ }
    const persist = () => { try { if (draft.title || draft.body) localStorage.setItem(draftKey, JSON.stringify(draft)); } catch (e) { /* storage full */ } };
    const forget = () => { try { localStorage.removeItem(draftKey); } catch (e) { /* ignore */ } };
    const words = (t) => (t.trim() ? t.trim().split(/\s+/).length : 0);
    // <Finish> AUTOSAVE
    const form = el('form', { class: 'form', novalidate: true, id: 'letter-editor' });
    const sheet = el('div', { class: 'ui-sheet paper', id: 'letter-sheet' }, [form]);

    // <Start> ADD WHILE WRITING: make a character or place without leaving the letter
    function addPerson(kind, persistDraft, repaint) {
      const isChar = kind === 'character';
      const host = el('span', { class: 'cast-add-item' });
      const open = el('button', { type: 'button', class: 'ui-btn is-small is-quiet', text: isChar ? '+ New character' : '+ New place', onclick: () => { host.replaceChildren(formEl); nameIn.focus(); } });
      const nameIn = el('input', { class: 'ui-input', placeholder: isChar ? 'Name' : 'Place name', 'aria-label': isChar ? 'New character name' : 'New place name' });
      const roleIn = el('input', { class: 'ui-input', placeholder: isChar ? 'Role (optional)' : 'Kind of place (optional)', 'aria-label': 'Role or kind' });
      const go = () => {
        if (!nameIn.value.trim()) { flash('A name is needed.', true); nameIn.focus(); return; }
        guard(async () => {
          const r = await api(isChar ? 'admincharactersave' : 'adminlocationsave', { [kind]: { name: nameIn.value.trim(), [isChar ? 'role' : 'type']: roleIn.value.trim(), status: 'ACTIVE' } });
          await loadCastData();
          const saved = r[kind];
          draft[isChar ? 'character_id' : 'location_id'] = saved[isChar ? 'character_id' : 'location_id'];
          persistDraft(); flash((isChar ? 'Character' : 'Place') + ' added and selected.'); repaint();
        });
      };
      const formEl = el('span', { class: 'cast-add-form' }, [nameIn, roleIn,
        el('button', { type: 'button', class: 'ui-btn is-small is-primary', text: 'Add', onclick: go }),
        el('button', { type: 'button', class: 'ui-btn is-small is-quiet', text: 'Cancel', onclick: () => host.replaceChildren(open) })]);
      [nameIn, roleIn].forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } }));
      host.appendChild(open);
      return host;
    }
    // <Finish> ADD WHILE WRITING

    function paint() {
      const body = el('textarea', { class: 'ui-textarea', name: 'body', rows: 14, text: draft.body, placeholder: 'Dear Correspondent,' });
      const countText = (t) => words(t).toLocaleString() + ' words \u00b7 ' + t.length.toLocaleString() + ' characters';
      const count = el('span', { class: 'count', text: countText(draft.body) });
      body.addEventListener('input', () => { draft.body = body.value; count.textContent = countText(body.value); persist(); });
      const titleInput = input('title', draft.title, { required: true });
      titleInput.addEventListener('input', () => { draft.title = titleInput.value; persist(); });
      const typeSel = select('type', [['LETTER', 'Letter'], ['POSTCARD', 'Postcard'], ['NOTICE', 'Notice'], ['TELEGRAM', 'Telegram']], draft.type);
      const statusSel = select('status', [['DRAFT', 'Draft (not sent)'], ['PUBLISHED', 'Published (goes out in the run)']], draft.status);
      const charSel = select('character_id', state.characters.filter((c) => c.status === 'ACTIVE' || c.character_id === draft.character_id).map((c) => [c.character_id, c.name + (c.role ? ' — ' + c.role : '')]), draft.character_id, 'No character');
      const locSel = select('location_id', state.locations.filter((x) => x.status === 'ACTIVE' || x.location_id === draft.location_id).map((x) => [x.location_id, x.name]), draft.location_id, 'No place');
      [typeSel, statusSel, charSel, locSel].forEach((s) => s.addEventListener('change', () => { draft[s.name] = s.value; persist(); }));

      const toggle = el('div', { class: 'tabs-mini', role: 'group', 'aria-label': 'Write or preview' }, [
        el('button', { type: 'button', 'aria-pressed': state.preview ? 'false' : 'true', text: 'Write', onclick: () => { state.preview = false; paint(); } }),
        el('button', { type: 'button', 'aria-pressed': state.preview ? 'true' : 'false', text: 'Preview', onclick: () => { state.preview = true; paint(); } })
      ]);
      const head = el('div', { class: 'wide panel-head' }, [el('h3', { class: 'editor-title', text: (isNew ? 'New letter' : 'Edit letter') + ' · issue ' + issue.issue_number }), toggle]);

      const kids = [head];
      if (offer) {
        kids.push(el('div', { class: 'wide recover', role: 'status' }, [
          el('span', { text: 'Unsaved text from your last session was found.' }),
          el('button', { type: 'button', class: 'ui-btn is-small', text: 'Recover it', onclick: () => { Object.assign(draft, offer); offer = null; paint(); } }),
          el('button', { type: 'button', class: 'ui-btn is-small is-quiet', text: 'Discard', onclick: () => { forget(); offer = null; paint(); } })
        ]));
      }
      if (state.preview) {
        const ch = state.characters.find((c) => c.character_id === draft.character_id);
        const lo = state.locations.find((x) => x.location_id === draft.location_id);
        const from = [ch ? [ch.name, ch.role].filter(Boolean).join(', ') : '', lo ? lo.name : ''].filter(Boolean);
        kids.push(el('div', { class: 'wide preview' }, [
          el('p', { class: 'ui-label', text: 'Issue ' + issue.issue_number + ' · ' + issue.title }),
          el('h4', { text: draft.title || 'Untitled letter' }),
          from.length ? el('p', { class: 'from', text: (ch ? 'From ' + from[0] : '') + (ch && lo ? ' · ' : '') + (lo ? lo.name : '') }) : null,
          el('hr', { class: 'ui-rule is-ornate' }),
          handBlock(ch, draft.body, paint)
        ]));
        kids.push(el('p', { class: 'ui-hint wide', text: 'This is the handwritten letter that goes in the envelope. Readers also see the typed text in My Mail.' }));
      } else {
        kids.push(field('Title', titleInput, true), field('Type', typeSel), field('Status', statusSel), field('Written by', charSel), field('Written from', locSel),
          el('div', { class: 'wide cast-add' }, [addPerson('character', persist, paint), addPerson('location', persist, paint)]),
          el('div', { class: 'ui-field wide' }, [el('span', { text: 'Letter text' }), body, count]));
      }
      kids.push(el('div', { class: 'form-actions' }, [
        el('button', { type: 'submit', class: 'ui-btn is-primary', text: 'Save letter' }),
        el('button', { type: 'button', class: 'ui-btn is-quiet', text: 'Close', onclick: () => { state.letterEdit = null; renderIssues(); } })
      ]));
      form.replaceChildren(...kids);
    }
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!draft.title.trim()) { state.preview = false; paint(); flash('A letter needs a title.', true); return; }
      guard(async () => {
        const saved = await api('adminlettersave', { letter: Object.assign({}, draft, { letter_id: letter.letter_id || '', issue_id: issue.issue_id }) });
        forget(); state.letterEdit = null;
        flash(draft.status === 'PUBLISHED' ? 'Letter saved and published.' : 'Letter saved as a draft.');
        await loadIssues();
      }, event.submitter);
    });
    paint();
    return sheet;
  }
  $('#new-issue').addEventListener('click', () => { state.issueId = ''; state.letterEdit = null; renderIssues(); });

  /* ---------- characters & places ---------- */
  async function loadCast() { await loadCastData(); renderCast(); }

  function castSection(host, kind) {
    const isChar = kind === 'character';
    const list = isChar ? state.characters : state.locations;
    const idKey = isChar ? 'character_id' : 'location_id';
    const second = isChar ? 'role' : 'type';
    let editing = null;
    function paint() {
      const form = el('form', { class: 'form', novalidate: true }, [
        el('input', { type: 'hidden', name: idKey, value: editing ? editing[idKey] : '' }),
        field('Name', input('name', editing && editing.name, { required: true })),
        field(isChar ? 'Role' : 'Kind of place', input(second, editing && editing[second], { placeholder: isChar ? 'Keeper of tides' : 'Harbour, village, station…' })),
        field('Description', el('textarea', { class: 'ui-textarea', name: 'description', rows: 3, text: editing ? editing.description || '' : '' }), true),
        field('Status', select('status', [['ACTIVE', 'Active'], ['INACTIVE', 'Inactive']], editing ? editing.status : 'ACTIVE')),
        el('div', { class: 'form-actions' }, [
          el('button', { type: 'submit', class: 'ui-btn is-primary is-small', text: editing ? 'Save' : (isChar ? 'Add character' : 'Add place') }),
          editing ? el('button', { type: 'button', class: 'ui-btn is-quiet is-small', text: 'Cancel', onclick: () => { editing = null; paint(); } }) : null
        ])
      ]);
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        const data = formData(form);
        if (!data.name.trim()) { flash('A name is needed.', true); return; }
        guard(async () => {
          await api(isChar ? 'admincharactersave' : 'adminlocationsave', { [kind]: data });
          editing = null; flash('Saved.'); await loadCastData(); renderCast();
        }, event.submitter);
      });
      const rows = list.map((x) => [
        el('strong', { text: x.name }), x[second] || '—', seal(x.status), String(x.letters || 0),
        actions(
          el('button', { type: 'button', class: 'ui-btn is-small is-quiet', text: 'Edit', onclick: () => { editing = x; paint(); } }),
          el('button', { type: 'button', class: 'ui-btn is-small is-quiet is-danger', text: 'Delete', onclick: async () => {
            if (!(await confirmDialog('Delete ' + x.name + '?', 'If letters use it, set it to Inactive instead.', 'Delete', true))) return;
            guard(async () => { await api(isChar ? 'admincharacterdelete' : 'adminlocationdelete', { [isChar ? 'characterId' : 'locationId']: x[idKey] }); flash('Deleted.'); await loadCastData(); renderCast(); });
          } })
        )
      ]);
      host.replaceChildren(el('div', { class: 'panel' }, [el('h3', { text: isChar ? 'Characters' : 'Places' }), form]), el('div', { style: 'margin-top:16px' }, [table(['Name', isChar ? 'Role' : 'Kind', 'Status', 'Letters', ''], rows, isChar ? 'No characters yet.' : 'No places yet.')]));
    }
    paint();
  }
  function renderCast() { castSection($('#cast-characters'), 'character'); castSection($('#cast-locations'), 'location'); }

  /* ---------- notices ---------- */
  let notices = [];
  async function loadNotices() { notices = (await api('adminnotices')).notices; renderNotices(); }
  function renderNotices(editing) {
    $('#notice-editor').replaceChildren(...(editing ? [noticeForm(editing)] : []));
    $('#notice-list').replaceChildren(table(['Title', 'Category', 'Status', 'Expires', 'Posted', ''], notices.map((n) => [
      el('strong', { text: n.title }), n.category || '—', seal(n.status), short(n.expires_at), short(n.published_at),
      actions(
        el('button', { type: 'button', class: 'ui-btn is-small is-quiet', text: 'Edit', onclick: () => { renderNotices(n); $('#notice-editor').scrollIntoView({ behavior: 'smooth' }); } }),
        el('button', { type: 'button', class: 'ui-btn is-small is-quiet is-danger', text: 'Delete', onclick: async () => {
          if (!(await confirmDialog('Delete this notice?', '“' + n.title + '” is taken off the board for good. To keep a record, set it to Archived instead.', 'Delete notice', true))) return;
          guard(async () => { notices = (await api('adminnoticedelete', { noticeId: n.notice_id })).notices; flash('Notice deleted.'); renderNotices(); });
        } })
      )
    ]), 'Nothing is pinned to the board.'));
  }
  function noticeForm(n) {
    const form = el('form', { class: 'form panel', novalidate: true }, [
      el('input', { type: 'hidden', name: 'notice_id', value: n.notice_id || '' }),
      el('h3', { class: 'wide', text: n.notice_id ? 'Edit notice' : 'New notice' }),
      field('Title', input('title', n.title, { required: true })),
      field('Category', input('category', n.category, { placeholder: 'Opening times, warning…' })),
      field('Expires', input('expires_at', short(n.expires_at) === '—' ? '' : short(n.expires_at), { type: 'date' })),
      field('Status', select('status', [['ACTIVE', 'Active (on the board)'], ['ARCHIVED', 'Archived (hidden)']], n.status || 'ACTIVE')),
      field('Text', el('textarea', { class: 'ui-textarea', name: 'content', rows: 4, text: n.content || '' }), true),
      el('div', { class: 'form-actions' }, [el('button', { type: 'submit', class: 'ui-btn is-primary', text: 'Pin notice' }), el('button', { type: 'button', class: 'ui-btn is-quiet', text: 'Cancel', onclick: () => renderNotices() })])
    ]);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const data = formData(form);
      if (!data.title.trim()) { flash('A notice needs a title.', true); return; }
      guard(async () => { await api('adminnoticesave', { notice: data }); flash('Notice saved.'); await loadNotices(); }, event.submitter);
    });
    return form;
  }
  $('#new-notice').addEventListener('click', () => { renderNotices({}); $('#notice-editor').scrollIntoView({ behavior: 'smooth' }); });


  /* <Start> FRONT PAGE ROOMS: words and switches for each room, plus the Museum objects */
  let museumItems = [];
  const ROOM_SETS = [
    ['notices', 'Notice Board', ['text_notice_head', 'text_notice_intro'], 'Notices themselves are written in Notices.', () => show('notices'), 'Open Notices'],
    ['map', 'Map Room', ['map_open', 'text_map_head', 'text_map_intro', 'text_map_soon', 'text_map_empty'], 'Open: a reader sees a pin for every place named in the letters they have opened. Places and their descriptions come from Characters & places.', () => show('cast'), 'Edit places'],
    ['archives', 'Archives', ['text_archives_head', 'text_archives_intro', 'text_archives_empty'], 'The Archives always shows the issues a reader has received. You can change the words only.'],
    ['museum', 'Museum', ['museum_open', 'text_museum_head', 'text_museum_intro', 'text_museum_soon', 'text_museum_empty'], 'Open: a reader sees the objects of every issue they have opened. Add the objects below.'],
    ['dispatch', 'Central Dispatch', ['text_dispatch_head', 'text_dispatch_intro', 'text_dispatch_note'], 'Readers follow their own parcel at the Teller. You prepare and mark parcels in Paper dispatch.', () => show('dispatch'), 'Open Paper dispatch']
  ];
  async function loadRooms() {
    const [{ fields }, issues, art] = await Promise.all([api('adminsettings'), api('adminissues'), api('adminartifacts')]);
    state.issues = issues.issues; state.letters = issues.letters; museumItems = art.artifacts;
    const by = Object.fromEntries(fields.map((f) => [f.key, f]));
    const groups = ROOM_SETS.map(([key, title, keys, hint, go, goLabel]) => el('section', { class: 'ui-sheet paper settings-group' }, [
      el('div', { class: 'panel-head' }, [el('h3', { class: 'editor-title', text: title }), go ? el('button', { type: 'button', class: 'ui-btn is-small is-quiet', text: goLabel, onclick: go }) : null]),
      el('p', { class: 'ui-muted', text: hint }),
      el('div', { class: 'grid2' }, keys.filter((k) => by[k]).map((k) => {
        const f = by[k];
        if (k.endsWith('_open')) return field('Room status', select(k, [['0', 'Opening soon (closed)'], ['1', 'Open']], f.value));
        const t = el('textarea', { class: 'ui-textarea', name: k, rows: 2 }); t.value = f.value;
        return field(f.label, t, true);
      }))
    ]));
    const form = el('form', { novalidate: true, class: 'settings-form' }, groups.concat([el('div', { class: 'row' }, [el('button', { type: 'submit', class: 'ui-btn is-primary', text: 'Save the rooms' })])]));
    form.addEventListener('submit', (event) => { event.preventDefault(); guard(async () => { await api('adminsettingssave', { values: formData(form) }); flash('Rooms saved. The front page shows them right away.'); await loadRooms(); }, event.submitter); });
    $('#rooms-form').replaceChildren(form);
    renderMuseum(null);
  }
  function renderMuseum(editing) {
    const box = $('#museum-items');
    const issueName = (i) => i.issue_number + ' \u00b7 ' + i.title;
    const list = el('section', { class: 'ui-sheet paper settings-group' }, [
      el('div', { class: 'panel-head' }, [el('h3', { class: 'editor-title', text: 'Museum objects' }), el('button', { type: 'button', class: 'ui-btn is-primary is-small', text: 'New object', onclick: () => renderMuseum({}) })]),
      el('p', { class: 'ui-muted', text: 'Each object travels with one issue. A reader sees it once they have opened a letter of that issue.' }),
      table(['Object', 'Issue', 'Status', ''], museumItems.map((o) => [
        el('span', {}, [el('strong', { text: o.name }), el('small', { class: 'ui-muted', style: 'display:block', text: o.type || '' })]),
        (o.issue_number || '\u2014') + '', seal(o.status === 'HIDDEN' ? 'ARCHIVED' : 'ACTIVE'),
        actions(
          el('button', { type: 'button', class: 'ui-btn is-small is-quiet', text: 'Edit', onclick: () => renderMuseum(o) }),
          el('button', { type: 'button', class: 'ui-btn is-small is-quiet is-danger', text: 'Delete', onclick: async () => {
            if (!(await confirmDialog('Delete this object?', '\u201c' + o.name + '\u201d leaves the Museum for good. To keep it, hide it instead.', 'Delete object', true))) return;
            guard(async () => { museumItems = (await api('adminartifactdelete', { artifactId: o.artifact_id })).artifacts; flash('Object deleted.'); renderMuseum(null); });
          } }))
      ]), 'No objects yet. Add the first one.')
    ]);
    const nodes = [list];
    if (editing) {
      const img = el('input', { type: 'hidden', name: 'image', value: editing.image || '' });
      const prev = el('img', { alt: '', style: 'max-width:160px;max-height:160px;border-radius:8px;display:' + (editing.image ? 'block' : 'none'), src: editing.image || '' });
      const file = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', class: 'ui-input' });
      file.addEventListener('change', () => { if (file.files[0]) guard(async () => {
        const dataUrl = await shrinkImage(file.files[0]);
        const r = await api('adminimageupload', { dataUrl });
        img.value = r.url; prev.src = r.url; prev.style.display = 'block'; flash('Picture uploaded. Save the object to keep it.');
      }); });
      const form = el('form', { class: 'form panel', novalidate: true }, [
        el('input', { type: 'hidden', name: 'artifact_id', value: editing.artifact_id || '' }), img,
        el('h3', { class: 'wide', text: editing.artifact_id ? 'Edit object' : 'New object' }),
        field('Name', input('name', editing.name, { required: true })),
        field('Travels with issue', select('issue_id', state.issues.map((i) => [i.issue_id, issueName(i)]), editing.issue_id, 'Choose an issue')),
        field('Kind', input('type', editing.type, { placeholder: 'Key, photograph, ticket\u2026' })),
        field('Status', select('status', [['ACTIVE', 'Shown in the Museum'], ['HIDDEN', 'Hidden']], editing.status || 'ACTIVE')),
        field('Description', el('textarea', { class: 'ui-textarea', name: 'description', rows: 4, text: editing.description || '' }), true),
        el('div', { class: 'ui-field wide' }, [el('span', { text: 'Picture (optional)' }), file, prev]),
        el('div', { class: 'form-actions' }, [el('button', { type: 'submit', class: 'ui-btn is-primary', text: 'Save object' }), el('button', { type: 'button', class: 'ui-btn is-quiet', text: 'Cancel', onclick: () => renderMuseum(null) })])
      ]);
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        const data = formData(form);
        if (!data.name.trim()) { flash('The object needs a name.', true); return; }
        guard(async () => { museumItems = (await api('adminartifactsave', { artifact: data })).artifacts; flash('Object saved.'); renderMuseum(null); }, event.submitter);
      });
      nodes.push(form);
    }
    box.replaceChildren(...nodes);
  }
  // pictures are shrunk in the browser so they stay under the upload limit
  function shrinkImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file), im = new Image();
      im.onload = () => {
        const max = 900, k = Math.min(1, max / Math.max(im.width, im.height));
        const c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url); resolve(c.toDataURL('image/jpeg', 0.82));
      };
      im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That picture could not be read.')); };
      im.src = url;
    });
  }
  /* <Finish> FRONT PAGE ROOMS */

  /* ---------- correspondents ---------- */
  async function loadUsers() {
    const { users } = await api('adminusers', { search: $('#user-search').value });
    $('#user-list').replaceChildren(table(['Name', 'Username', 'Email', 'Subscription', 'Joined', 'Last seen'], users.map((u) => [
      el('button', { type: 'button', class: 'link-btn', text: u.name, onclick: () => guard(() => openUser(u.correspondent_id)) }), '@' + u.username, u.email || '—',
      u.subscription_status ? el('span', {}, [seal(u.subscription_status), ' ' + (u.subscription_delivery || '').toLowerCase()]) : 'None', short(u.joined_at), short(u.last_login)
    ]), 'No correspondent matches.'));
  }
  let searchTimer;
  $('#user-search').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => guard(loadUsers), 250); });

  /* ---------- subscriptions ---------- */
  async function loadSubscribers() {
    const { subscriptions } = await api('adminsubscriptions');
    const pending = subscriptions.filter((s) => s.status === 'PENDING').length;
    const badge = $('#nav-pending'); badge.textContent = pending; badge.hidden = !pending;
    // <Start> SHOPEE: paid-until months instead of bank references
    $('#subscriber-list').replaceChildren(table(['Correspondent', 'Plan', 'Paid until', 'Status'], subscriptions.map((s) => {
      const sel = el('select', { class: 'ui-select', 'aria-label': 'Status of ' + s.name }, options(['PENDING', 'ACTIVE', 'INACTIVE', 'CANCELLED'].map((v) => [v, v.charAt(0) + v.slice(1).toLowerCase()]), s.status));
      sel.addEventListener('change', () => guard(async () => { await api('adminsubscriptionstatus', { subscriptionId: s.subscription_id, status: sel.value }); flash(s.name + ' is now ' + sel.value.toLowerCase() + '.'); await loadSubscribers(); }));
      return [el('span', {}, [el('strong', { text: s.name }), ' ', el('span', { class: 'ui-muted', text: s.email || '' })]),
        s.plan === 'SINGLE_ISSUE' ? 'One issue' : 'Monthly', s.paid_until ? monthName(s.paid_until) : '—', sel];
    }), 'No one has letters booked yet.'));
    // <Finish> SHOPEE
  }

  /* <Start> SHOPEE ORDERS ---------- */
  let orderFilter = 'PENDING';
  let productList = [];
  function productName(key) { const p = productList.find((x) => x.key === key); return p ? p.label : (key ? key.toLowerCase() : 'Not said'); }
  function monthName(m) { const d = new Date(String(m).slice(0, 7) + '-01T00:00:00'); return isNaN(d) ? m : d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }); }
  function setOrderCount(n) { const b = $('#nav-orders'); b.textContent = n || ''; b.hidden = !n; const t = $('#tab-orders'); if (t) { t.textContent = n || ''; t.hidden = !n; } }
  async function loadOrders() {
    const { orders, products } = await api('adminorders');
    productList = products;
    setOrderCount(orders.filter((o) => o.status === 'PENDING').length);
    $('#order-filter').replaceChildren(...['PENDING', 'CONFIRMED', 'REJECTED', 'ALL'].map((st) => {
      const n = st === 'ALL' ? orders.length : orders.filter((o) => o.status === st).length;
      const label = { PENDING: 'Waiting', CONFIRMED: 'Confirmed', REJECTED: 'Not matched', ALL: 'All' }[st];
      return el('button', { type: 'button', class: 'chip', 'aria-pressed': orderFilter === st ? 'true' : 'false', text: label + ' · ' + n, onclick: () => { orderFilter = st; guard(loadOrders); } });
    }));
    const shown = orders.filter((o) => orderFilter === 'ALL' || o.status === orderFilter);
    if (!shown.length) {
      $('#order-list').replaceChildren(empty(orderFilter === 'PENDING' ? 'No orders waiting' : 'Nothing here', orderFilter === 'PENDING' ? 'When a reader sends a Shopee order number from the Teller it appears here.' : ''));
      return;
    }
    $('#order-list').replaceChildren(...shown.map((o) => {
      const who = el('div', {}, [
        el('strong', { text: o.name }), ' ', el('span', { class: 'ui-muted', text: '@' + o.username }),
        el('p', { class: 'ui-muted', text: [o.shopee_username ? 'Shopee: ' + o.shopee_username : 'No Shopee username', o.email, o.paid_until ? 'paid until ' + monthName(o.paid_until) : 'nothing booked yet'].filter(Boolean).join(' · ') })
      ]);
      const top = el('div', { class: 'parcel-top' }, [el('code', { class: 'order-no', text: o.shopee_order }), seal(o.status)]);
      if (o.status !== 'PENDING') {
        return el('article', { class: 'parcel order' }, [top, who,
          el('p', { text: (o.status === 'CONFIRMED' ? productName(o.product) + ' · ' + monthName(o.from_month) + (o.to_month !== o.from_month ? ' to ' + monthName(o.to_month) : '') : 'Not matched') + (o.note ? ' · ' + o.note : '') }),
          el('p', { class: 'ui-muted', text: 'Sent ' + short(o.created_at) + (o.decided_at ? ' · decided ' + short(o.decided_at) : '') })]);
      }
      const product = select('product', products.map((p) => [p.key, p.label + ' (' + p.months + (p.months === 1 ? ' issue' : ' issues') + ')']), o.product || '', o.product ? null : 'What did they buy?');
      product.setAttribute('aria-label', 'What was bought on Shopee');
      const note = input('note', '', { placeholder: 'Note for the reader (optional)', 'aria-label': 'Note for the reader' });
      const decide = (decision) => async (e) => {
        const button = e.currentTarget;
        if (decision === 'CONFIRM' && !product.value) { flash('Choose what they bought first.', true); product.focus(); return; }
        if (decision === 'REJECT' && !(await confirmDialog('Not matched?', 'The reader sees that order ' + o.shopee_order + ' could not be matched' + (note.value ? ', with your note.' : '. Add a note to say why.'), 'Mark not matched', true))) return;
        guard(async () => {
          await api('adminorderdecide', { orderId: o.order_id, decision, product: product.value, note: note.value });
          flash(decision === 'REJECT' ? 'Order marked not matched.' : o.name + ' is booked.');
          await loadOrders();
        }, button);
      };
      return el('article', { class: 'parcel order' }, [top, who,
        el('p', { class: 'ui-muted', text: 'Reader says: ' + (o.product ? productName(o.product) : 'not sure') + ' · sent ' + short(o.created_at) }),
        el('div', { class: 'parcel-fields' }, [product, note]),
        el('div', { class: 'row' }, [
          el('button', { type: 'button', class: 'ui-btn is-primary is-small', text: 'Confirm and book', onclick: decide('CONFIRM') }),
          el('button', { type: 'button', class: 'ui-btn is-quiet is-small', text: 'Not matched', onclick: decide('REJECT') })
        ])
      ]);
    }));
  }
  /* <Finish> SHOPEE ORDERS */

  /* ---------- correspondent detail ---------- */
  async function openUser(id) {
    const r = await api('adminuserget', { correspondentId: id });
    const u = r.user;
    const form = el('form', { class: 'ui-sheet paper', novalidate: true }, [
      el('p', { class: 'editor-title', text: u.name + ' · @' + u.username }),
      el('p', { class: 'ui-muted', text: u.correspondent_id + ' · joined ' + short(u.joined_at) + ' · ' + r.mailCount + (r.mailCount === 1 ? ' letter' : ' letters') + ' in My Mail' }),
      el('div', { class: 'grid2' }, [
        field('Name', input('name', u.name)), field('Email', input('email', u.email, { type: 'email' })),
        field('Phone', input('phone', u.phone)), field('Account', select('status', [['ACTIVE', 'Active'], ['DISABLED', 'Disabled']], u.status)),
        field('Staff Room access', select('is_staff', [['0', 'Reader only'], ['1', 'Staff (can open the Staff Room)']], String(Number(u.is_staff) === 1 ? 1 : 0))),
        field('Shopee username', input('shopee_username', u.shopee_username)),
        field('Notes from the reader', el('textarea', { class: 'ui-textarea', name: 'notes', rows: 3 }), true)
      ]),
      el('p', { class: 'ui-muted', text: [u.birth_date ? 'Birthday ' + u.birth_date : 'No birthday', u.gender ? u.gender.toLowerCase().replace(/_/g, ' ') : '', u.occupation, u.hobbies ? 'likes ' + u.hobbies : ''].filter(Boolean).join(' · ') }),
      el('div', { class: 'row' }, [
        el('button', { type: 'submit', class: 'ui-btn is-primary', text: 'Save correspondent' }),
        el('button', { type: 'button', class: 'ui-btn is-quiet', text: 'Forgot password', onclick: (e) => resetPassword(u, e.currentTarget) }),
        el('button', { type: 'button', class: 'ui-btn is-quiet', text: 'Close', onclick: () => $('#user-detail').replaceChildren() })
      ]),
      el('p', { class: 'temp-password', role: 'status' }),
      el('h3', { text: 'Letters booked' }),
      table(['Plan', 'Paid until', 'Status', 'Since'], r.subscriptions.map((s) => [s.plan === 'SINGLE_ISSUE' ? 'One issue' : 'Monthly', s.paid_until ? monthName(s.paid_until) : '—', seal(s.status), short(s.started_at || s.created_at)]), 'No letters booked yet.'),
      el('h3', { text: 'Shopee orders' }),
      table(['Order', 'Bought', 'Status', 'Months'], (r.orders || []).map((o) => [el('code', { text: o.shopee_order }), productName(o.product), seal(o.status), o.from_month ? monthName(o.from_month) + (o.to_month !== o.from_month ? ' to ' + monthName(o.to_month) : '') : (o.note || '—')]), 'No orders sent yet.')
    ]);
    form.querySelector('textarea').value = u.notes || '';
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const d = formData(form);
      guard(async () => {
        await api('adminusersave', { user: { correspondent_id: u.correspondent_id, name: d.name, email: d.email, phone: d.phone, notes: d.notes, status: d.status, is_staff: d.is_staff === '1', shopee_username: d.shopee_username } });
        flash('Correspondent saved.'); await loadUsers();
      }, event.submitter);
    });
    $('#user-detail').replaceChildren(form);
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function resetPassword(u, button) {
    if (!(await confirmDialog('Make a temporary password?', u.name + ' is signed out everywhere and the old password stops working. Only do this after checking it is really them, for example by their Shopee chat.', 'Make it', true))) return;
    guard(async () => {
      const { temporaryPassword } = await api('adminpasswordreset', { correspondentId: u.correspondent_id });
      $('#user-detail .temp-password').replaceChildren('Temporary password: ', el('code', { class: 'order-no', text: temporaryPassword }), ' Send it to them now; it is not shown again. They can change it under My details.');
    }, button);
  }

  /* ---------- site settings ---------- */
  async function loadSettings() {
    const [{ fields, nextIssueDate }, issues] = await Promise.all([api('adminsettings'), api('adminissues')]);
    const by = Object.fromEntries(fields.map((f) => [f.key, f]));
    const letterList = issues.letters.map((l) => {
      const issue = issues.issues.find((i) => i.issue_id === l.issue_id);
      return [l.letter_id, (issue ? issue.issue_number + ' · ' : '') + l.title + (l.status === 'PUBLISHED' ? '' : ' (draft)')];
    });
    const group = (title, keys, hint) => el('section', { class: 'ui-sheet paper settings-group' }, [
      el('h3', { class: 'editor-title', text: title }), hint ? el('p', { class: 'ui-muted', text: hint }) : null,
      el('div', { class: 'grid2' }, keys.filter((k) => by[k]).map((k) => {
        const f = by[k];
        if (k === 'welcome_letter_id') return field(f.label, select(k, letterList, f.value, 'No welcome letter'), true);
        if (k === 'signups_open') return field(f.label, select(k, [['1', 'Open'], ['0', 'Closed']], f.value));
        if (k === 'payment_note' || k.startsWith('text_')) { const t = el('textarea', { class: 'ui-textarea', name: k, rows: 2 }); t.value = f.value; return field(f.label, t, true); }
        return field(f.label, input(k, f.value));
      }))
    ]);
    const form = el('form', { novalidate: true, class: 'settings-form' }, [
      group('The issue', ['issue_day', 'signups_open', 'unlock_days', 'clerk_name'], 'Next issue day: ' + nextIssueDate + '. The digital copy of a letter opens when the reader says it arrived, when you mark the parcel delivered, or this many days after it ships.'),
      group('Shopee shop', ['shopee_single', 'price_single', 'shopee_monthly', 'price_monthly', 'shopee_bundle3', 'price_bundle3', 'shopee_bundle6', 'price_bundle6', 'shopee_bundle12', 'price_bundle12'], 'Paste each Shopee product link and the price to show. Readers only see products that have a link.'),
      group('Welcome', ['welcome_letter_id'], 'Every reader receives this letter once in My Mail. Write it in Issues & letters (for example an issue 000 with Laika Amberwood as the writer), publish it, then choose it here.'),
      group('Words on the site', ['text_lobby_intro', 'text_notice_intro', 'text_teller_intro', 'text_signin_hint'], 'Leave a line empty to keep the default wording.'),
      el('div', { class: 'row' }, [el('button', { type: 'submit', class: 'ui-btn is-primary', text: 'Save settings' })])
    ]);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      guard(async () => { await api('adminsettingssave', { values: formData(form) }); flash('Settings saved.'); await loadSettings(); }, event.submitter);
    });
    $('#settings-form').replaceChildren(form);
  }

  /* ---------- monthly run ---------- */
  async function loadMonthly() {
    const [issues, overview] = await Promise.all([api('adminissues'), api('adminoverview')]);
    state.issues = issues.issues; state.letters = issues.letters; state.counts = overview.counts; state.emailReady = overview.emailReady;
    const sel = $('#prepare-issue');
    const keep = sel.value;
    sel.replaceChildren(...options(state.issues.map((i) => [i.issue_id, i.issue_number + ' · ' + i.title + ' (' + i.status.toLowerCase() + ')']), keep, state.issues.length ? null : 'No issues yet'));
    sel.onchange = paintReadiness;
    paintReadiness();
    $('#send-queued').disabled = !overview.emailReady;
    $('#send-note').textContent = overview.emailReady ? 'Sends queued emails in batches of 25. Press again for the next batch.' : 'Email sending is OFF, so this step is disabled. Set up an email service first (README → Email sending). Preparing an issue still works.';
    const { outbox } = await api('adminoutbox');
    $('#retry-failed').hidden = !overview.emailReady || !outbox.some((o) => o.status === 'FAILED');
    $('#outbox-list').replaceChildren(table(['To', 'Subject', 'Status', 'Queued', 'Sent'], outbox.map((o) => [o.to_email, o.subject, el('span', {}, [seal(o.status), o.error ? ' ' + o.error : '']), short(o.created_at), short(o.sent_at)]), 'The outbox is empty.'));
  }
  function paintReadiness() {
    const issue = state.issues.find((i) => i.issue_id === $('#prepare-issue').value);
    const items = [];
    if (!issue) items.push([true, 'Create an issue first.']);
    else {
      const published = state.letters.filter((l) => l.issue_id === issue.issue_id && l.status === 'PUBLISHED').length;
      const drafts = state.letters.filter((l) => l.issue_id === issue.issue_id && l.status !== 'PUBLISHED').length;
      items.push([published > 0, published + ' published letter' + (published === 1 ? '' : 's') + ' will go out.' + (drafts ? ' ' + drafts + ' draft' + (drafts === 1 ? ' is' : 's are') + ' held back.' : '')]);
      items.push([issue.status === 'PUBLISHED', 'Issue status is ' + issue.status.toLowerCase() + '.' + (issue.status === 'PUBLISHED' ? '' : ' Set it to Published when it is ready.')]);
    }
    items.push([(state.counts || {}).activeSubscriptions > 0, ((state.counts || {}).activeSubscriptions || 0) + ' active subscriber' + (((state.counts || {}).activeSubscriptions) === 1 ? '' : 's') + ' will receive it.']);
    $('#readiness').replaceChildren(...items.map(([ok, text]) => el('li', { class: ok ? '' : 'is-bad', text })));
  }
  $('#prepare-run').addEventListener('click', async (event) => {
    const issue = state.issues.find((i) => i.issue_id === $('#prepare-issue').value);
    if (!issue) { flash('Choose an issue first.', true); return; }
    if (!(await confirmDialog('Prepare issue ' + issue.issue_number + '?', 'Readers paid up to this month get the letters, sealed in My Mail until the paper arrives, and paper dispatches are prepared. Nothing is emailed in this step.', 'Prepare issue'))) return;
    guard(async () => {
      const { summary } = await api('adminprepareissue', { issueId: issue.issue_id });
      $('#prepare-result').textContent = `Done for ${summary.subscribers} active subscriber(s): ${summary.mailItems} letter(s) in My Mail, ${summary.dispatches} paper dispatch(es), ${summary.emailsQueued} email(s) queued. ${summary.lastIssue ? summary.lastIssue + ' reader(s) get their last paid issue (their email says so).' : ''}`;
      flash('Issue prepared.');
      await loadMonthly();
    }, event.currentTarget);
  });
  $('#send-queued').addEventListener('click', async (event) => {
    if (!(await confirmDialog('Send the queued emails?', 'This emails real subscribers, up to 25 at a time.', 'Send now'))) return;
    guard(async () => { const r = await api('adminsendqueued', { limit: 25 }); flash(`Sent ${r.sent}, failed ${r.failed}. Press again for the next batch.`); await loadMonthly(); }, event.currentTarget);
  });

  $('#retry-failed').addEventListener('click', async (event) => {
    if (!(await confirmDialog('Retry the failed emails?', 'They go back in the queue and up to 25 are sent now.', 'Retry'))) return;
    guard(async () => { const r = await api('adminsendqueued', { limit: 25, retryFailed: true }); flash(`Sent ${r.sent}, failed ${r.failed}, ${r.remaining} still queued.`); await loadMonthly(); }, event.currentTarget);
  });

  /* ---------- paper dispatch ---------- */
  let dispatchFilter = 'ALL';
  async function loadDispatches() {
    const { dispatches } = await api('admindispatches');
    const statuses = ['ALL', 'PREPARING', 'PACKED', 'DISPATCHED', 'IN_TRANSIT', 'DELIVERED'];
    $('#dispatch-filter').replaceChildren(...statuses.map((s) => {
      const n = s === 'ALL' ? dispatches.length : dispatches.filter((d) => d.status === s).length;
      return el('button', { type: 'button', class: 'chip', 'aria-pressed': dispatchFilter === s ? 'true' : 'false', text: s.replace('_', ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()) + ' · ' + n, onclick: () => { dispatchFilter = s; loadDispatches().catch((e) => flash(e.message, true)); } });
    }));
    const shown = dispatches.filter((d) => dispatchFilter === 'ALL' || d.status === dispatchFilter);
    $('#dispatch-list').replaceChildren(...(shown.length ? shown.map((d) => {
      const status = select('status', statuses.slice(1).map((v) => [v, v.replace('_', ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase())]), d.status);
      const tracking = input('tracking_code', d.tracking_code, { placeholder: 'Tracking code', 'aria-label': 'Tracking code' });
      const save = el('button', { type: 'button', class: 'ui-btn is-small', text: 'Save', onclick: (e) => guard(async () => { await api('admindispatchupdate', { dispatch: { dispatch_id: d.dispatch_id, status: status.value, tracking_code: tracking.value } }); flash('Dispatch updated.'); await loadDispatches(); }, e.currentTarget) });
      // <Start> SHOPEE: the address lives on the Shopee order
      const envelope = [d.name + (d.username ? '  @' + d.username : ''), d.shopee_username ? 'Shopee: ' + d.shopee_username : 'Shopee username not given', d.email || ''].filter(Boolean).join('\n') + '\nShip to the address on their Shopee order.';
      // <Finish> SHOPEE
      return el('article', { class: 'parcel' }, [
        el('div', { class: 'parcel-top' }, [el('strong', { text: 'Issue ' + (d.issue_number || '—') }), seal(d.status)]),
        el('pre', { class: 'envelope', text: envelope }),
        el('div', { class: 'parcel-fields' }, [status, tracking]),
        el('div', {}, [save])
      ]);
    }) : [empty('No parcels here', dispatchFilter === 'ALL' ? 'Paper dispatches appear after you prepare an issue. Marking one Delivered opens the reader’s digital copy.' : 'Nothing has this status.')]));
  }

  /* ---------- start ---------- */
  if (sessionStorage.getItem(TOKEN_KEY) || readerToken()) guard(unlock);
})();
