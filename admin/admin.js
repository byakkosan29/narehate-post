/*
 * FILE NOTE
 * What: The admin desk logic. Calls /api with the X-Admin-Token header; the token lives only in sessionStorage for the open tab.
 * Careful: never save the token anywhere else. All admin actions are listed in the ADMIN group of functions/api/[[path]].js.
 */
/* =========================================================
   NAREHATE POSTAL SERVICE — ADMIN DESK
   ========================================================= */
(function () {
  const TOKEN_KEY = 'NAREHATE_ADMIN_TOKEN';
  const $ = (selector) => document.querySelector(selector);
  let issues = [];
  let letters = [];

  /* ---------- helpers ---------- */
  async function api(action, data) {
    const response = await fetch('/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Token': sessionStorage.getItem(TOKEN_KEY) || '' },
      body: JSON.stringify(Object.assign({ action }, data || {}))
    });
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
      else if (value !== null && value !== undefined && value !== false) node.setAttribute(key, value);
    });
    (children || []).forEach((child) => child && node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child));
    return node;
  }

  function table(headers, rows) {
    if (!rows.length) return el('p', { class: 'muted', text: 'Nothing here yet.' });
    return el('div', { class: 'table-wrap' }, [
      el('table', {}, [
        el('thead', {}, [el('tr', {}, headers.map((h) => el('th', { text: h })))]),
        el('tbody', {}, rows.map((cells) => el('tr', {}, cells.map((c) => el('td', {}, [c instanceof Node ? c : document.createTextNode(c ?? '')])))))
      ])
    ]);
  }

  function flash(message, isError) {
    const box = $('#flash');
    box.textContent = message;
    box.className = 'flash' + (isError ? ' is-error' : '');
    box.hidden = false;
    clearTimeout(flash.timer);
    flash.timer = setTimeout(() => { box.hidden = true; }, 6000);
  }

  function formData(form) {
    return Object.fromEntries(new FormData(form).entries());
  }

  function fillForm(form, record) {
    [...form.elements].forEach((input) => {
      if (input.name && record[input.name] !== undefined) input.value = record[input.name] ?? '';
    });
  }

  const short = (value) => (value ? String(value).slice(0, 10) : '—');

  async function guard(task) {
    try { await task(); } catch (error) {
      if (error.status === 401) { lock(); $('#unlock-error').textContent = error.message; $('#unlock-error').hidden = false; return; }
      flash(error.message, true);
    }
  }

  /* ---------- unlock ---------- */
  function lock() {
    sessionStorage.removeItem(TOKEN_KEY);
    $('#desk').hidden = true;
    $('#lock').hidden = true;
    $('#unlock').hidden = false;
  }

  async function unlock() {
    await api('adminoverview');
    $('#unlock').hidden = true;
    $('#unlock-error').hidden = true;
    $('#desk').hidden = false;
    $('#lock').hidden = false;
    await loadOverview();
    await loadIssues();
  }

  $('#unlock-form').addEventListener('submit', (event) => {
    event.preventDefault();
    sessionStorage.setItem(TOKEN_KEY, $('#token').value.trim());
    $('#token').value = '';
    guard(unlock);
  });
  $('#lock').addEventListener('click', lock);

  /* ---------- tabs ---------- */
  const loaders = {
    overview: () => loadOverview(),
    issues: () => loadIssues(),
    subscribers: () => loadSubscribers(),
    monthly: () => loadIssues().then(loadOutbox),
    dispatch: () => loadDispatches(),
    notices: () => loadNotices(),
    shopee: () => loadShopee(),
    town: () => loadTown(),
    health: () => loadHealth()
  };
  document.querySelectorAll('[data-tab]').forEach((button) => {
    button.addEventListener('click', () => {
      document.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('is-active', b === button));
      document.querySelectorAll('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== button.dataset.tab; });
      guard(loaders[button.dataset.tab]);
    });
  });

  /* ---------- overview ---------- */
  async function loadOverview() {
    const { counts, emailReady } = await api('adminoverview');
    const labels = {
      correspondents: 'Correspondents', activeSubscriptions: 'Active subscriptions',
      pendingSubscriptions: 'Waiting for you', issues: 'Issues', letters: 'Letters', queuedEmails: 'Emails queued',
      endingSoon: 'Ending in 14 days', noEndDate: 'Active, no end date', unmatchedShopee: 'Shopee orders to link',
      errorsThisWeek: 'Errors this week'
    };
    $('#counts').replaceChildren(...Object.keys(labels).map((key) =>
      el('div', { class: 'stat' }, [el('div', { class: 'stat-number', text: String(counts[key]) }), el('div', { class: 'muted', text: labels[key] })])
    ));
    $('#email-state').textContent = emailReady
      ? 'Email sending is ON.'
      : 'Email sending is OFF. Emails are queued but nothing is sent until an email service is set up (README → Email sending).';
  }

  /* ---------- issues & letters ---------- */
  async function loadIssues() {
    ({ issues, letters } = await api('adminissues'));
    const options = issues.map((i) => el('option', { value: i.issue_id, text: i.issue_number + ' · ' + i.title }));
    $('#letter-form [name=issue_id]').replaceChildren(...options.map((o) => o.cloneNode(true)));
    $('#prepare-issue').replaceChildren(...options);

    $('#issue-list').replaceChildren(...issues.map((issue) => {
      const own = letters.filter((l) => l.issue_id === issue.issue_id);
      return el('div', { class: 'issue' }, [
        el('div', { class: 'row spread' }, [
          el('strong', { text: issue.issue_number + ' · ' + issue.title }),
          el('span', { class: 'pill', text: issue.status }),
          el('button', { class: 'quiet', text: 'Edit issue', onclick: () => {
            fillForm($('#issue-form'), issue);
            $('#issue-form-title').textContent = 'Edit issue ' + issue.issue_number;
            $('#issue-form').scrollIntoView({ behavior: 'smooth' });
          } })
        ]),
        own.length
          ? el('ul', {}, own.map((letter) => el('li', {}, [
              letter.title + ' ',
              el('span', { class: 'pill', text: letter.status }),
              ' ',
              el('button', { class: 'link', text: 'edit', onclick: () => {
                fillForm($('#letter-form'), letter);
                $('#letter-form-title').textContent = 'Edit letter';
                $('#letter-form').scrollIntoView({ behavior: 'smooth' });
              } })
            ])))
          : el('p', { class: 'muted', text: 'No letters yet.' })
      ]);
    }));
    if (!issues.length) $('#issue-list').replaceChildren(el('p', { class: 'muted', text: 'No issues yet. Create issue 001 below.' }));
  }

  $('#issue-form').addEventListener('submit', (event) => {
    event.preventDefault();
    guard(async () => {
      await api('adminissuesave', { issue: formData(event.target) });
      event.target.reset();
      $('#issue-form-title').textContent = 'New issue';
      flash('Issue saved.');
      await loadIssues();
    });
  });
  $('#issue-form').addEventListener('reset', () => { $('#issue-form-title').textContent = 'New issue'; });

  $('#letter-form').addEventListener('submit', (event) => {
    event.preventDefault();
    guard(async () => {
      await api('adminlettersave', { letter: formData(event.target) });
      event.target.reset();
      $('#letter-form-title').textContent = 'New letter';
      flash('Letter saved.');
      await loadIssues();
    });
  });
  $('#letter-form').addEventListener('reset', () => { $('#letter-form-title').textContent = 'New letter'; });

  /* ---------- subscribers ---------- */
  async function loadSubscribers() {
    const { subscriptions } = await api('adminsubscriptions');
    $('#subscriber-list').replaceChildren(table(
      ['Correspondent', 'Email', 'Delivery', 'City', 'Status', 'Paid until', 'Add months', 'Password'],
      subscriptions.map((s) => {
        const select = el('select', { 'aria-label': 'Status for ' + s.name }, ['PENDING', 'ACTIVE', 'INACTIVE', 'EXPIRED', 'CANCELLED'].map((v) =>
          el('option', { value: v, selected: v === s.status ? 'selected' : null, text: v })));
        select.addEventListener('change', () => guard(async () => {
          await api('adminsubscriptionstatus', { subscriptionId: s.subscription_id, status: select.value });
          flash(s.name + ' is now ' + select.value + '.');
          await loadSubscribers();
        }));
        const months = el('select', { 'aria-label': 'Months for ' + s.name }, ['1', '3', '6', '12'].map((v) => el('option', { value: v, text: '+' + v })));
        const add = el('button', { class: 'quiet', text: 'Add', onclick: () => guard(async () => {
          if (!confirm('Add ' + months.value + ' month(s) for ' + s.name + '?')) return;
          const r = await api('adminsubscriptionextend', { subscriptionId: s.subscription_id, months: Number(months.value) });
          flash(s.name + ' is paid until ' + short(r.extended.renewal_at) + '.');
          await loadSubscribers();
        }) });
        const paid = el('input', { type: 'date', value: s.renewal_at ? s.renewal_at.slice(0, 10) : '', 'aria-label': 'Paid until for ' + s.name });
        paid.addEventListener('change', () => guard(async () => {
          await api('adminsubscriptionpaiduntil', { subscriptionId: s.subscription_id, date: paid.value });
          flash('Paid-until date saved for ' + s.name + '.');
          await loadSubscribers();
        }));
        const reset = el('button', { class: 'link', text: 'reset link', onclick: () => guard(async () => {
          const r = await api('adminresetlink', { correspondentId: s.correspondent_id });
          const box = $('#reset-link-box');
          box.replaceChildren(r.note + ' ', el('code', { text: r.link }));
          box.className = 'flash';
          box.hidden = false;
        }) });
        const email = s.email ? s.email + (s.email_verified_at ? ' ✓' : ' (not confirmed)') : '—';
        return [s.name + ' (' + s.correspondent_id + ')' + (s.source ? ' · ' + s.source : ''), email, s.delivery, s.city || '—', select,
          paid, el('span', { class: 'row' }, [months, add]), reset];
      })
    ));
  }

  /* ---------- monthly run ---------- */
  $('#prepare-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const issueId = $('#prepare-issue').value;
    const issue = issues.find((i) => i.issue_id === issueId);
    if (!issue || !confirm('Prepare issue ' + issue.issue_number + ' for every active subscriber? Nothing is emailed in this step.')) return;
    guard(async () => {
      const { summary } = await api('adminprepareissue', { issueId });
      $('#prepare-result').textContent =
        `Done for ${summary.subscribers} active subscriber(s): letters in My Mail, ${summary.dispatches} paper dispatch(es), ` +
        `${summary.emailsQueued} email(s) queued. Missing address: ${summary.missingAddress}. Missing email: ${summary.missingEmail}. ` +
        'Running it again skips what is already there.';
      await loadOutbox();
    });
  });

  $('#send-queued').addEventListener('click', () => {
    if (!confirm('Send the queued emails now? This emails real subscribers.')) return;
    guard(async () => {
      const result = await api('adminsendqueued', { limit: 25 });
      flash(`Sent ${result.sent}, failed ${result.failed}, still waiting ${result.remaining}. Failed emails are tried again (3 tries in all).`);
      await loadOutbox();
    });
  });

  async function loadOutbox() {
    const { outbox, emailReady } = await api('adminoutbox');
    $('#send-queued').disabled = !emailReady;
    $('#send-queued').title = emailReady ? '' : 'Email sending is off (see README).';
    $('#outbox-list').replaceChildren(table(
      ['To', 'Subject', 'Status', 'Tries', 'Queued', 'Sent'],
      outbox.map((o) => [o.to_email, o.subject, o.status + (o.error ? ' · ' + o.error : ''), String(o.attempts || 0), short(o.created_at), short(o.sent_at)])
    ));
  }

  /* ---------- dispatch ---------- */
  async function loadDispatches() {
    const { dispatches } = await api('admindispatches');
    $('#dispatch-list').replaceChildren(table(
      ['Issue', 'Envelope', 'Status', 'Tracking', ''],
      dispatches.map((d) => {
        const status = el('select', {}, ['PREPARING', 'PACKED', 'DISPATCHED', 'IN_TRANSIT', 'DELIVERED'].map((v) =>
          el('option', { value: v, selected: v === d.status ? 'selected' : null, text: v.replace('_', ' ') })));
        const tracking = el('input', { value: d.tracking_code || '', placeholder: 'Tracking code', size: '12' });
        const save = el('button', { class: 'quiet', text: 'Save', onclick: () => guard(async () => {
          await api('admindispatchupdate', { dispatch: { dispatch_id: d.dispatch_id, status: status.value, tracking_code: tracking.value } });
          flash('Dispatch updated.');
          await loadDispatches();
        }) });
        const envelope = [d.postal_name, d.address, [d.city, d.province, d.postal_code].filter(Boolean).join(' '), d.country].filter(Boolean).join('\n');
        return [d.issue_number || '—', el('pre', { class: 'envelope', text: envelope }), status, tracking, save];
      })
    ));
  }

  /* ---------- notices ---------- */
  async function loadNotices() {
    const { notices } = await api('adminnotices');
    $('#notice-list').replaceChildren(table(
      ['Title', 'Category', 'Status', 'Published', 'Expires', ''],
      notices.map((n) => [n.title, n.category || '—', n.status, short(n.published_at), short(n.expires_at),
        el('button', { class: 'link', text: 'edit', onclick: () => {
          fillForm($('#notice-form'), { ...n, expires_at: n.expires_at ? n.expires_at.slice(0, 10) : '' });
          $('#notice-form-title').textContent = 'Edit notice';
          $('#notice-form').scrollIntoView({ behavior: 'smooth' });
        } })])
    ));
  }

  $('#notice-form').addEventListener('submit', (event) => {
    event.preventDefault();
    guard(async () => {
      await api('adminnoticesave', { notice: formData(event.target) });
      event.target.reset();
      flash('Notice saved.');
      await loadNotices();
    });
  });
  $('#notice-form').addEventListener('reset', () => { $('#notice-form-title').textContent = 'New notice'; });

  /* ---------- shopee ---------- */
  async function loadShopee() {
    const data = await api('adminshopeeorders');
    $('#shopee-status').textContent = !data.keysSet
      ? 'Not connected: add SHOPEE_PARTNER_ID, SHOPEE_PARTNER_KEY and SHOPEE_ENV in Cloudflare (README → Shopee). Linking by hand works without them.'
      : data.shop
        ? `Connected to shop ${data.shop.shop_id} (${data.environment}). Push URL for the Shopee console: ${data.pushUrl}`
        : `Keys are set (${data.environment}). Press "Connect shop" and sign in as the shop owner. Push URL for the Shopee console: ${data.pushUrl}`;
    $('#shopee-connect').disabled = !data.keysSet;
    $('#shopee-sync').disabled = !data.shop;
    $('#shopee-list').replaceChildren(table(
      ['Order', 'Status', 'Months', 'Reader', 'Buyer note', 'Link', ''],
      data.orders.map((o) => [
        o.order_sn, o.order_status || '—', o.months ? String(o.months) : '—',
        o.correspondent_id ? (o.name || '') + ' (' + o.correspondent_id + ')' : '—',
        o.buyer_note || '—',
        o.link_status + (o.note ? ' · ' + o.note : ''),
        o.link_status === 'UNMATCHED'
          ? el('span', { class: 'row' }, [
              el('button', { class: 'link', text: 'link…', onclick: () => {
                fillForm($('#shopee-link-form'), { order_sn: o.order_sn, months: String(o.months || 1), delivery: o.delivery || '' });
                $('#shopee-link-form [name=identifier]').focus();
              } }),
              el('button', { class: 'link', text: 'ignore', onclick: () => guard(async () => {
                if (!confirm('Ignore order ' + o.order_sn + '? It will not be linked.')) return;
                await api('adminshopeeignore', { orderSn: o.order_sn });
                await loadShopee();
              }) })
            ])
          : ''
      ])
    ));
  }

  $('#shopee-link-form').addEventListener('submit', (event) => {
    event.preventDefault();
    guard(async () => {
      const order = formData(event.target);
      order.months = Number(order.months);
      const { linked } = await api('adminshopeelink', { order });
      event.target.reset();
      flash(`Order ${linked.order_sn} linked to ${linked.name}. Paid until ${short(linked.paid_until)}.`);
      await loadShopee();
    });
  });

  $('#shopee-connect').addEventListener('click', () => guard(async () => {
    const { link } = await api('adminshopeeauthlink');
    window.open(link, '_blank', 'noopener');
  }));

  $('#shopee-sync').addEventListener('click', () => guard(async () => {
    $('#shopee-sync').disabled = true;
    try {
      const r = await api('adminshopeesync', { days: 7 });
      flash(`Checked ${r.checked} order(s): ${r.linked} linked, ${r.needYou} need you.`);
    } finally {
      $('#shopee-sync').disabled = false;
    }
    await loadShopee();
  }));

  /* ---------- town ---------- */
  async function loadTown() {
    const { characters, locations } = await api('admintown');
    const editButton = (formId, titleId, title, record) => el('button', { class: 'link', text: 'edit', onclick: () => {
      fillForm($(formId), record);
      $(titleId).textContent = title;
      $(formId).scrollIntoView({ behavior: 'smooth' });
    } });
    $('#town-list').replaceChildren(
      el('h3', { text: 'Characters' }),
      table(['ID', 'Name', 'Role', 'Status', ''], characters.map((c) => [c.character_id, c.name, c.role || '—', c.status,
        editButton('#character-form', '#character-form-title', 'Edit character', c)])),
      el('h3', { text: 'Places' }),
      table(['ID', 'Name', 'Type', 'Status', ''], locations.map((l) => [l.location_id, l.name, l.type || '—', l.status,
        editButton('#location-form', '#location-form-title', 'Edit place', l)]))
    );
  }

  [['#character-form', 'admincharactersave', 'character', '#character-form-title', 'New character'],
   ['#location-form', 'adminlocationsave', 'location', '#location-form-title', 'New place']].forEach(([formId, action, key, titleId, title]) => {
    $(formId).addEventListener('submit', (event) => {
      event.preventDefault();
      guard(async () => {
        await api(action, { [key]: formData(event.target) });
        event.target.reset();
        flash('Saved.');
        await loadTown();
      });
    });
    $(formId).addEventListener('reset', () => { $(titleId).textContent = title; });
  });

  /* ---------- health ---------- */
  async function loadHealth() {
    const { settings, errors, version } = await api('adminhealth');
    $('#health-settings').replaceChildren(table(
      ['Setting', 'State', 'What it is for'],
      settings.map((s) => [s.name, s.ok ? 'ON' : 'not set', s.why]).concat([['Code version', version, '']])
    ));
    $('#error-list').replaceChildren(table(
      ['When', 'Where', 'Message'],
      errors.map((e) => [e.at.replace('T', ' ').slice(0, 16), e.action || '—', el('pre', { class: 'envelope', text: e.message })])
    ));
  }

  $('#download-backup').addEventListener('click', () => guard(async () => {
    const backup = await api('adminexport');
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const link = el('a', { href: URL.createObjectURL(blob), download: 'narehate-backup-' + backup.exportedAt.slice(0, 10) + '.json' });
    document.body.appendChild(link);
    link.click();
    link.remove();
    flash('Backup downloaded. Keep the file private.');
  }));

  /* ---------- start ---------- */
  if (sessionStorage.getItem(TOKEN_KEY)) guard(unlock);
})();
