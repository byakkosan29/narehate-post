/* =========================================================
   NAREHATE POSTAL SERVICE
   rooms/teller/teller.js
   The Teller's Ledger: My Mail, Subscription, Dispatch.
   Uses the session that world.js keeps in localStorage.
   Same API actions as before (mymail, letterread,
   subscriptionget/start/cancel, mydispatches).
   ========================================================= */

(function () {
  'use strict';

  const panel = document.getElementById('teller-panel');
  const body = document.getElementById('ledger-body');
  const closeButton = document.getElementById('ledger-close');
  const tabs = Array.prototype.slice.call(document.querySelectorAll('.ledger-tab'));
  // Mount on <body>: an animated ancestor would otherwise trap position:fixed in a small box.
  document.body.appendChild(panel);
  let opener = null;
  let current = null;           // 'mail' | 'subscription' | 'dispatch'
  let wantedLetter = new URLSearchParams(location.search).get('letter');
  let mailCache = null;         // list of letters, kept so the inbox does not reload
  let toastTimer = null;

  /* ---------- helpers ---------- */

  function sessionToken() {
    try {
      const saved = JSON.parse(localStorage.getItem('NAREHATE_SESSION') || 'null');
      return saved && saved.sessionToken ? saved.sessionToken : null;
    } catch (error) { return null; }
  }

  async function api(action, data) {
    let response;
    try {
      response = await fetch('/api', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(Object.assign({ action: action, sessionToken: sessionToken() }, data || {}))
      });
    } catch (error) {
      throw new Error('The post office could not be reached. Check your connection and try again.');
    }
    let result = null;
    try { result = await response.json(); } catch (error) { /* below */ }
    if (!response.ok || !result || result.success !== true) {
      throw new Error(result && result.error ? result.error : 'The postal service did not answer.');
    }
    return result;
  }

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    Object.entries(attrs || {}).forEach(function (pair) {
      const key = pair[0], value = pair[1];
      if (key === 'text') node.textContent = value;
      else if (key === 'onclick') node.addEventListener('click', value);
      else if (value !== null && value !== undefined && value !== false) node.setAttribute(key, value === true ? '' : value);
    });
    (children || []).forEach(function (child) { if (child) node.appendChild(child); });
    return node;
  }

  const ICONS = {
    mail: '<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="6" y="11" width="36" height="26" rx="2"/><path d="m7 13 17 13 17-13"/></svg>',
    seal: '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="14"/><circle cx="24" cy="24" r="9"/><path d="M24 15v18M15 24h18"/></svg>',
    parcel: '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M8 16 24 8l16 8v18l-16 8-16-8z"/><path d="m8 16 16 8 16-8M24 24v18"/></svg>'
  };

  function empty(icon, title, text, action) {
    const box = el('div', { class: 'ui-empty' });
    box.innerHTML = ICONS[icon];
    box.appendChild(el('h4', { text: title }));
    box.appendChild(el('p', { text: text }));
    if (action) box.appendChild(action);
    return box;
  }

  function formatDate(value, long) {
    if (!value) return '—';
    const date = new Date(value);
    if (isNaN(date)) return String(value);
    return date.toLocaleDateString(undefined, { day: 'numeric', month: long ? 'long' : 'short', year: 'numeric' });
  }

  function toast(text, isError) {
    let node = document.getElementById('ledger-toast');
    if (!node) {
      node = el('div', { id: 'ledger-toast', class: 'ui ui-toast', role: 'status', 'aria-live': 'polite' });
      document.body.appendChild(node);
    }
    node.textContent = text;
    node.classList.toggle('is-error', !!isError);
    void node.offsetWidth;
    node.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { node.classList.remove('is-on'); }, 3200);
  }

  function skeleton() {
    return el('div', { class: 'pane', tabindex: '-1', 'aria-busy': 'true' }, [
      el('div', { class: 'sk-rows' }, [1, 2, 3, 4].map(function () { return el('div', { class: 'ui-skel' }); }))
    ]);
  }

  function mount(node) {
    body.replaceChildren(node);
  }

  function showError(error) {
    const signedOut = !sessionToken() || /sign in|session|log in/i.test(error.message);
    mount(el('div', { class: 'pane', tabindex: '-1' }, [
      empty('seal',
        signedOut ? 'Your registry card is missing' : 'The clerk could not complete that',
        signedOut ? 'Please leave the counter, enter the office again and sign in.' : error.message,
        signedOut ? null : el('button', { type: 'button', class: 'ui-btn is-small', text: 'Try again', onclick: function () { open(current, true); } }))
    ]));
  }

  /* ---------- the ledger shell ---------- */

  function setTab(name) {
    current = name;
    tabs.forEach(function (tab) {
      const on = tab.dataset.tab === name;
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
      tab.tabIndex = on ? 0 : -1;
    });
  }

  function open(name, force) {
    if (panel.hidden) {
      opener = document.activeElement;
      panel.hidden = false;
      document.body.classList.add('ledger-open'); // <Start>/<Finish> IN-SCENE: the counter steps back
    }
    if (name === current && !force && body.firstChild && !body.querySelector('[aria-busy="true"]')) return;
    setTab(name);
    mount(skeleton());
    const render = { mail: showMail, subscription: showSubscription, dispatch: showDispatch, details: showDetails }[name];
    render().catch(showError);
    if (!body.querySelector('.mail')) { /* focus moves into the pane once it has content */ }
  }

  function close() {
    panel.hidden = true;
    document.body.classList.remove('ledger-open');
    current = null;
    if (opener && opener.focus) opener.focus();
  }

  closeButton.addEventListener('click', close);
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !panel.hidden) close();
  });
  tabs.forEach(function (tab, index) {
    tab.addEventListener('click', function () { open(tab.dataset.tab); });
    tab.addEventListener('keydown', function (event) {
      let next = null;
      if (event.key === 'ArrowRight') next = tabs[(index + 1) % tabs.length];
      if (event.key === 'ArrowLeft') next = tabs[(index + tabs.length - 1) % tabs.length];
      if (next) { event.preventDefault(); next.focus(); open(next.dataset.tab); }
    });
  });

  /* ---------- MY MAIL ---------- */

  function updateBadge() {
    const unread = (mailCache || []).filter(function (item) { return !item.read_at; }).length;
    let badge = document.querySelector('.service-badge');
    const name = document.querySelector('[data-service="mail"] .service-name');
    const count = tabs.filter(function (t) { return t.dataset.tab === 'mail'; })[0].querySelector('.count');
    if (unread) {
      if (!badge && name) badge = name.appendChild(el('span', { class: 'service-badge' }));
      if (badge) { badge.textContent = unread; badge.setAttribute('aria-label', unread + ' unread'); }
      count.textContent = unread; count.hidden = false;
    } else {
      if (badge) badge.remove();
      count.hidden = true;
    }
  }

  async function loadMail(force) {
    if (!mailCache || force) mailCache = (await api('mymail')).mail || [];
    updateBadge();
    return mailCache;
  }

  async function showMail() {
    const mail = await loadMail(true);
    if (!mail.length) {
      mount(el('div', { class: 'pane', tabindex: '-1' }, [
        empty('mail', 'No letters have arrived yet',
          'Letters reach subscribers once a month. Once your subscription is confirmed, each new issue will be placed here.',
          el('button', { type: 'button', class: 'ui-btn is-primary is-small', text: 'Open Subscription', onclick: function () { open('subscription'); } }))
      ]));
      return;
    }
    const root = el('div', { class: 'mail' });
    const list = el('div', { class: 'mail-list', role: 'list', 'aria-label': 'Your letters' });
    const reader = el('div', { class: 'mail-reader ui-sheet parchment is-placeholder', 'aria-live': 'polite' });
    root.appendChild(list);
    root.appendChild(reader);

    function paintList(activeId) {
      list.replaceChildren.apply(list, mail.map(function (item) {
        return el('button', {
          type: 'button', role: 'listitem', 'data-id': item.archive_id,
          class: 'mail-item' + (item.read_at ? '' : ' is-unread'),
          'aria-current': String(item.archive_id) === String(activeId) ? 'true' : null,
          onclick: function () { readLetter(item.archive_id); }
        }, [
          el('span', { class: 'when', text: 'Issue ' + (item.issue_number || '—') + ' · ' + formatDate(item.date) }),
          el('span', { class: 'what' }, [document.createTextNode(item.title || 'Untitled letter'), item.read_at ? null : el('span', { class: 'ui-sr', text: ' (unread)' })])
        ]);
      }));
    }

    async function readLetter(id) {
      paintList(id);
      root.classList.add('is-reading');
      reader.className = 'mail-reader ui-sheet parchment';
      reader.replaceChildren(el('div', { class: 'ui-skel', style: 'height:34px;width:60%' }), el('div', { class: 'ui-skel', style: 'height:180px' }));
      try {
        const letter = (await api('letterread', { archiveId: id })).letter;
        const entry = mail.filter(function (m) { return String(m.archive_id) === String(id); })[0];
        if (entry && !entry.read_at) { entry.read_at = new Date().toISOString(); updateBadge(); paintList(id); }
        const at = mail.indexOf(entry);
        const cover = /^\/api\/image\?id=IMG-[A-Z0-9]+$/.test(letter.issue_cover || '') || /^\/assets\/[\w\-./]+$/.test(letter.issue_cover || '') ? letter.issue_cover : '';
        const from = [letter.character_name, letter.character_role].filter(Boolean).join(', ');
        const place = [from && ('From ' + from), letter.location_name].filter(Boolean).join(' · ');
        reader.replaceChildren.apply(reader, [
          el('button', { type: 'button', class: 'ui-btn is-quiet is-small mail-back', text: '← All letters', onclick: function () { root.classList.remove('is-reading'); paintList(null); } }),
          cover ? el('img', { class: 'letter-cover', src: cover, alt: '', loading: 'lazy' }) : null,
          el('p', { class: 'ui-label letter-issue', text: 'Issue ' + (letter.issue_number || '—') + (letter.issue_title ? ' · ' + letter.issue_title : '') }),
          el('h4', { class: 'letter-title', text: letter.title || 'Untitled letter' }),
          place ? el('p', { class: 'letter-from', text: place }) : null,
          el('hr', { class: 'ui-rule is-ornate' }),
          el('div', { class: 'letter-body', text: letter.body || '(This letter has no text yet.)' }),
          el('div', { class: 'letter-nav' }, [
            el('button', { type: 'button', class: 'ui-btn is-small', text: '← Newer', disabled: at <= 0, onclick: function () { readLetter(mail[at - 1].archive_id); } }),
            el('button', { type: 'button', class: 'ui-btn is-small', text: 'Older →', disabled: at < 0 || at >= mail.length - 1, onclick: function () { readLetter(mail[at + 1].archive_id); } })
          ])
        ].filter(Boolean));
        reader.scrollTop = 0;
      } catch (error) {
        reader.replaceChildren(el('p', { class: 'pane-error', text: error.message }));
      }
    }

    paintList(null);
    reader.appendChild(empty('mail', 'Choose a letter', 'Select a letter from the list to read it here.'));
    mount(root);
    // opened from the Archives: go straight to that letter; otherwise wide screens open the newest
    const target = wantedLetter && mail.some((m) => String(m.archive_id) === String(wantedLetter)) ? wantedLetter : null;
    wantedLetter = null;
    if (target) readLetter(target);
    else if (window.matchMedia('(min-width: 761px)').matches) readLetter(mail[0].archive_id);
  }

  /* ---------- SUBSCRIPTION ---------- */

  const STATUS_TEXT = {
    PENDING: 'Awaiting payment. Transfer the amount with your reference code, and the office will confirm it.',
    ACTIVE: 'Active. A new letter is prepared for you every month.',
    INACTIVE: 'Paused by the office. Write to the office if this looks wrong.'
  };
  const DELIVERY_TEXT = { EMAIL: 'By email', POST: 'By post', BOTH: 'Email and post' };

  // <Start> PAYMENTS: prices and the next issue date come from the Staff Room settings
  let siteInfo = { settings: {}, nextIssueDate: '' };
  async function loadSite() {
    try {
      const r = await fetch('/api/sitesettings');
      const j = await r.json();
      if (j && j.success) siteInfo = j;
    } catch (error) { /* prices simply stay hidden */ }
  }
  async function showSubscription() {
    await loadSite();
    renderSubscription(await api('subscriptionget'));
  }
  // <Finish> PAYMENTS

  function field(label, name, value, wide, autocomplete) {
    return el('label', { class: 'ui-field' + (wide ? ' wide' : '') }, [
      el('span', { text: label }),
      el('input', { class: 'ui-input', name: name, value: value || '', autocomplete: autocomplete || 'on', 'data-label': label })
    ]);
  }

  function renderSubscription(result) {
    const sub = result.subscription;
    const address = result.address || {};
    const status = sub ? String(sub.status).toUpperCase() : null;

    const facts = el('dl', { class: 'plan-facts' });
    function fact(k, v) { facts.appendChild(el('div', {}, [el('dt', { text: k }), el('dd', { text: v })])); }
    if (sub) {
      fact('Delivery', DELIVERY_TEXT[sub.delivery] || sub.delivery);
      fact('Latest issue', sub.current_issue ? String(sub.current_issue) : 'Not yet delivered');
      if (sub.started_at || sub.created_at) fact('Since', formatDate(sub.started_at || sub.created_at, true));
    }

    const card = el('div', { class: 'plan-card' }, sub ? [
      el('h4', { text: sub.plan === 'SINGLE_ISSUE' ? 'Single issue' : 'Monthly letter' }),
      el('div', {}, [el('span', { class: 'ui-seal is-' + status.toLowerCase(), text: status.charAt(0) + status.slice(1).toLowerCase() })]),
      el('p', { class: 'ui-muted', style: 'margin:0', text: STATUS_TEXT[status] || '' }),
      facts
    ] : [
      el('h4', { text: 'No subscription yet' }),
      el('p', { class: 'ui-muted', style: 'margin:0', text: 'Choose how the monthly letter should reach you. The office confirms new subscriptions by hand, so it begins as pending.' })
    ]);

    // <Start> PAYMENTS: bank-transfer instructions while the subscription is pending
    const nextDate = siteInfo.nextIssueDate ? formatDate(siteInfo.nextIssueDate, true) : '';
    let payCard = null;
    if (sub && status === 'PENDING' && result.payment) {
      const pay = result.payment;
      const rows = el('dl', { class: 'plan-facts' });
      [['Amount', pay.amount || 'Ask the office'], ['Bank', pay.bank_name], ['Account', pay.bank_account], ['Account holder', pay.bank_holder]]
        .forEach(function (p) { if (p[1]) rows.appendChild(el('div', {}, [el('dt', { text: p[0] }), el('dd', { text: p[1] })])); });
      const code = el('button', { type: 'button', class: 'pay-code', title: 'Copy the reference code', text: pay.reference });
      code.addEventListener('click', function () {
        (navigator.clipboard ? navigator.clipboard.writeText(pay.reference) : Promise.reject())
          .then(function () { toast('Reference code copied.'); })
          .catch(function () { toast('Press and hold the code to copy it.', true); });
      });
      const claimed = !!sub.paid_claimed_at;
      const paidButton = el('button', { type: 'button', class: 'ui-btn is-small', text: claimed ? 'Payment noted. Thank you.' : 'I have paid', disabled: claimed });
      paidButton.addEventListener('click', async function () {
        paidButton.setAttribute('aria-busy', 'true');
        try { await api('paymentclaim'); toast('The office has been told. It will confirm soon.'); renderSubscription(await api('subscriptionget')); }
        catch (error) { paidButton.removeAttribute('aria-busy'); toast(error.message, true); }
      });
      payCard = el('div', { class: 'plan-card pay-card' }, [
        el('h4', { text: 'Pay by bank transfer' }),
        el('p', { class: 'ui-muted', style: 'margin:0', text: pay.note }),
        el('div', { class: 'pay-ref' }, [el('span', { class: 'ui-label', text: 'Your reference code' }), code]),
        rows,
        paidButton
      ]);
    }
    const nextLine = nextDate ? el('p', { class: 'ui-muted', style: 'margin:0', text: 'Next issue: ' + nextDate + '.' }) : null;
    // <Finish> PAYMENTS

    // plan choice: monthly or one single issue
    const planSeg = el('div', { class: 'ui-seg', role: 'radiogroup', 'aria-label': 'Plan' }, [
      ['MONTHLY_LETTER', 'Every month', siteInfo.settings.price_monthly],
      ['SINGLE_ISSUE', 'One issue', siteInfo.settings.price_single]
    ].map(function (p) {
      const input = el('input', { type: 'radio', name: 'plan', value: p[0], checked: (sub ? sub.plan : 'MONTHLY_LETTER') === p[0] });
      return el('label', {}, [input, el('span', { text: p[1] + (p[2] ? ' · ' + p[2] : '') })]);
    }));

    // delivery: a three-way choice
    const radios = ['EMAIL', 'POST', 'BOTH'].map(function (value) {
      const input = el('input', { type: 'radio', name: 'delivery', value: value, checked: (sub ? sub.delivery : 'EMAIL') === value });
      return el('label', {}, [input, el('span', { text: { EMAIL: 'Email', POST: 'Post', BOTH: 'Both' }[value] })]);
    });
    const seg = el('div', { class: 'ui-seg', role: 'radiogroup', 'aria-label': 'Delivery' }, radios);

    const addressBox = el('div', { class: 'plan-address' }, [
      field('Name on the envelope', 'postal_name', address.postal_name, true, 'name'),
      field('Street address', 'address', address.address, true, 'street-address'),
      field('City', 'city', address.city, false, 'address-level2'),
      field('Province', 'province', address.province, false, 'address-level1'),
      field('Postal code', 'postal_code', address.postal_code, false, 'postal-code'),
      field('Country', 'country', address.country || 'Indonesia', false, 'country-name')
    ]);
    const message = el('p', { class: 'ui-error', hidden: true, role: 'alert' });
    const submit = el('button', { type: 'submit', class: 'ui-btn is-primary', text: sub ? 'Save changes' : 'Subscribe' });

    const form = el('form', { class: 'plan-form', novalidate: true }, [
      el('fieldset', {}, [el('legend', { class: 'ui-label', text: 'What would you like?' }), planSeg]),
      el('fieldset', {}, [el('legend', { class: 'ui-label', text: 'How should the letter reach you?' }), seg]),
      addressBox,
      message,
      el('div', { class: 'plan-actions' }, [submit])
    ]);

    function selected() { return form.querySelector('input[name="delivery"]:checked').value; }
    function toggleAddress() { addressBox.hidden = selected() === 'EMAIL'; }
    seg.addEventListener('change', toggleAddress);
    toggleAddress();

    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      message.hidden = true;
      form.querySelectorAll('[aria-invalid]').forEach(function (n) { n.removeAttribute('aria-invalid'); });
      const delivery = selected();
      const data = Object.fromEntries(new FormData(form).entries());
      const payload = { delivery: delivery, plan: form.querySelector('input[name="plan"]:checked').value };
      if (delivery !== 'EMAIL') {
        const missing = [['postal_name', 'the name on the envelope'], ['address', 'a street address'], ['city', 'a city'], ['postal_code', 'a postal code'], ['country', 'a country']]
          .filter(function (pair) { return !String(data[pair[0]] || '').trim(); })[0];
        if (missing) {
          const input = form.querySelector('[name="' + missing[0] + '"]');
          input.setAttribute('aria-invalid', 'true');
          message.textContent = 'Paper letters need ' + missing[1] + '.';
          message.hidden = false;
          input.focus();
          return;
        }
        payload.address = {
          postal_name: data.postal_name, address: data.address, city: data.city,
          province: data.province, postal_code: data.postal_code, country: data.country
        };
      }
      submit.setAttribute('aria-busy', 'true');
      try {
        const result = await api('subscriptionstart', payload);
        renderSubscription(result);
        toast(sub ? 'Your changes are saved.' : 'Subscribed. Now pay by bank transfer to begin.');
      } catch (error) {
        submit.removeAttribute('aria-busy');
        message.textContent = error.message;
        message.hidden = false;
      }
    });

    const left = el('div', { style: 'display:grid;gap:16px' }, [card, payCard, nextLine].filter(Boolean));
    if (sub) {
      const cancelBox = el('div', {});
      const askButton = el('button', { type: 'button', class: 'ui-btn is-danger is-small', text: 'Cancel subscription' });
      askButton.addEventListener('click', function () {
        askButton.hidden = true;
        const confirmBox = el('div', { class: 'plan-confirm', role: 'alertdialog', 'aria-label': 'Confirm cancellation' }, [
          el('p', { text: 'Cancel your monthly letter? Letters already in My Mail stay yours.' }),
          el('button', { type: 'button', class: 'ui-btn is-danger is-small', text: 'Yes, cancel it', onclick: async function (e) {
            e.currentTarget.setAttribute('aria-busy', 'true');
            try { renderSubscription(await api('subscriptioncancel')); toast('Your subscription is cancelled.'); }
            catch (error) { showError(error); }
          } }),
          el('button', { type: 'button', class: 'ui-btn is-quiet is-small', text: 'Keep it', onclick: function () { confirmBox.remove(); askButton.hidden = false; askButton.focus(); } })
        ]);
        cancelBox.appendChild(confirmBox);
        confirmBox.querySelector('button').focus();
      });
      cancelBox.appendChild(askButton);
      left.appendChild(cancelBox);
    }

    mount(el('div', { class: 'pane', tabindex: '-1' }, [el('div', { class: 'plan' }, [left, form])]));
  }

  /* ---------- MY DETAILS ---------- */
  // <Start> READER DETAILS: profile, address, email and password in one place

  async function showDetails() {
    const result = await api('profileget');
    const sub = await api('subscriptionget');
    renderDetails(result, sub.address || result.address || {});
  }

  function renderDetails(result, address) {
    const p = result.profile || {};
    const message = el('p', { class: 'ui-error', hidden: true, role: 'alert' });

    function textField(label, name, value, opts) {
      opts = opts || {};
      return el('label', { class: 'ui-field' + (opts.wide ? ' wide' : '') }, [
        el('span', { text: label }),
        el(opts.area ? 'textarea' : 'input', Object.assign({ class: opts.area ? 'ui-textarea' : 'ui-input', name: name, value: opts.area ? null : (value || ''), autocomplete: opts.ac || 'on', type: opts.type || 'text' }, opts.area ? { rows: 3 } : {}))
      ]);
    }
    const notes = textField('Notes for the office (optional)', 'notes', p.notes, { wide: true, area: true });
    notes.querySelector('textarea').value = p.notes || '';

    const me = el('form', { class: 'plan-form', novalidate: true }, [
      el('fieldset', {}, [el('legend', { class: 'ui-label', text: 'About you' }), el('div', { class: 'plan-address' }, [
        textField('Name', 'name', p.name, { ac: 'name' }),
        textField('Display handle', 'username', p.username, { ac: 'username' }),
        textField('Phone', 'phone', p.phone, { ac: 'tel', type: 'tel' }),
        el('div', { class: 'ui-field' }, [el('span', { text: 'Reference code' }), el('div', { class: 'ui-input is-static', text: result.reference || '' })]),
        notes
      ])]),
      el('fieldset', {}, [el('legend', { class: 'ui-label', text: 'Postal address' }), el('div', { class: 'plan-address' }, [
        field('Name on the envelope', 'postal_name', address.postal_name, true, 'name'),
        field('Street address', 'address', address.address, true, 'street-address'),
        field('City', 'city', address.city, false, 'address-level2'),
        field('Province', 'province', address.province, false, 'address-level1'),
        field('Postal code', 'postal_code', address.postal_code, false, 'postal-code'),
        field('Country', 'country', address.country || 'Indonesia', false, 'country-name')
      ])]),
      message,
      el('div', { class: 'plan-actions' }, [el('button', { type: 'submit', class: 'ui-btn is-primary', text: 'Save details' })])
    ]);

    me.addEventListener('submit', async function (event) {
      event.preventDefault();
      message.hidden = true;
      const d = Object.fromEntries(new FormData(me).entries());
      const button = me.querySelector('button[type="submit"]');
      button.setAttribute('aria-busy', 'true');
      try {
        await api('profilesave', { profile: { name: d.name, username: d.username, phone: d.phone, notes: d.notes } });
        if ([d.address, d.city, d.postal_name].some(function (v) { return String(v || '').trim(); })) {
          await api('addresssave', { address: { postal_name: d.postal_name, address: d.address, city: d.city, province: d.province, postal_code: d.postal_code, country: d.country } });
        }
        try { // keep the greeting in the lobby fresh
          const saved = JSON.parse(localStorage.getItem('NAREHATE_SESSION') || 'null');
          if (saved && saved.user) { saved.user.NAME = d.name; saved.user.USERNAME = String(d.username).toLowerCase(); localStorage.setItem('NAREHATE_SESSION', JSON.stringify(saved)); }
        } catch (error) { /* not important */ }
        toast('Your details are saved.');
      } catch (error) {
        message.textContent = error.message;
        message.hidden = false;
      }
      button.removeAttribute('aria-busy');
    });

    // sign-in details: each in its own small form with the current password
    function secure(title, hint, fields, action, build, done) {
      const msg = el('p', { class: 'ui-error', hidden: true, role: 'alert' });
      const form = el('form', { class: 'plan-form', novalidate: true }, [
        el('fieldset', {}, [el('legend', { class: 'ui-label', text: title }), el('p', { class: 'ui-muted', style: 'margin:0', text: hint }),
          el('div', { class: 'plan-address' }, fields)]),
        msg,
        el('div', { class: 'plan-actions' }, [el('button', { type: 'submit', class: 'ui-btn', text: title })])
      ]);
      form.addEventListener('submit', async function (event) {
        event.preventDefault();
        msg.hidden = true;
        const button = form.querySelector('button[type="submit"]');
        button.setAttribute('aria-busy', 'true');
        try {
          await api(action, build(Object.fromEntries(new FormData(form).entries())));
          form.reset();
          toast(done);
        } catch (error) { msg.textContent = error.message; msg.hidden = false; }
        button.removeAttribute('aria-busy');
      });
      return form;
    }
    const emailForm = secure('Change email', 'Current email: ' + (p.email || 'none') + '. Confirm with your password.', [
      textField('New email', 'email', '', { wide: true, ac: 'email', type: 'email' }),
      textField('Current password', 'currentPassword', '', { wide: true, ac: 'current-password', type: 'password' })
    ], 'emailchange', function (d) { return { email: d.email, currentPassword: d.currentPassword }; }, 'Your email is changed.');
    const passForm = secure('Change password', 'Use at least 8 characters.', [
      textField('Current password', 'currentPassword', '', { wide: true, ac: 'current-password', type: 'password' }),
      textField('New password', 'newPassword', '', { wide: true, ac: 'new-password', type: 'password' })
    ], 'passwordchange', function (d) { return { currentPassword: d.currentPassword, newPassword: d.newPassword }; }, 'Your password is changed.');

    mount(el('div', { class: 'pane', tabindex: '-1' }, [el('div', { class: 'details' }, [me, el('div', { class: 'details-secure' }, [emailForm, passForm])])]));
  }
  // <Finish> READER DETAILS

  /* ---------- DISPATCH ---------- */

  const STEPS = [['PREPARING', 'Preparing'], ['PACKED', 'Packed'], ['DISPATCHED', 'On its way'], ['DELIVERED', 'Delivered']];

  function stepIndex(status) {
    const s = String(status || '').toUpperCase();
    if (s === 'IN_TRANSIT') return 2;
    const i = STEPS.map(function (p) { return p[0]; }).indexOf(s);
    return i < 0 ? 0 : i;
  }

  async function showDispatch() {
    const result = await api('mydispatches');
    if (!result.dispatches.length) {
      mount(el('div', { class: 'pane', tabindex: '-1' }, [
        empty('parcel', 'No paper letters on their way',
          'If you choose delivery by post, each issue is packed here and you can follow it until it reaches your door.',
          el('button', { type: 'button', class: 'ui-btn is-small', text: 'Choose delivery', onclick: function () { open('subscription'); } }))
      ]));
      return;
    }
    mount(el('div', { class: 'pane', tabindex: '-1' }, [
      el('div', { class: 'parcels' }, result.dispatches.map(function (item) {
        const now = stepIndex(item.status);
        const status = String(item.status || 'PREPARING').toUpperCase();
        const track = el('ol', { class: 'track', 'aria-label': 'Progress' }, STEPS.map(function (step, i) {
          return el('li', { class: i < now ? 'is-done' : (i === now ? (now === 3 ? 'is-done' : 'is-now') : ''), 'aria-current': i === now ? 'step' : null, text: step[1] });
        }));
        const code = item.tracking_code ? el('div', { class: 'tracking-code' }, [
          el('span', { class: 'ui-label', text: 'Tracking code' }),
          el('code', { text: item.tracking_code }),
          el('button', { type: 'button', class: 'ui-btn is-quiet is-small', text: 'Copy', onclick: function (e) {
            const b = e.currentTarget;
            (navigator.clipboard ? navigator.clipboard.writeText(item.tracking_code) : Promise.reject()).then(function () { toast('Tracking code copied.'); }).catch(function () { toast('Press and hold the code to copy it.', true); });
          } })
        ]) : null;
        return el('article', { class: 'parcel' }, [
          el('div', { class: 'parcel-head' }, [
            el('div', {}, [
              el('h4', { text: 'Issue ' + (item.issue_number || '—') }),
              el('p', { text: 'Prepared ' + formatDate(item.prepared_at, true) + (item.delivered_at ? ' · Delivered ' + formatDate(item.delivered_at, true) : '') })
            ]),
            el('span', { class: 'ui-seal is-' + status.toLowerCase(), text: status.replace('_', ' ').toLowerCase().replace(/^./, function (c) { return c.toUpperCase(); }) })
          ]),
          track,
          code
        ]);
      }))
    ]));
  }

  /* ---------- wire the counter buttons ---------- */

  document.querySelectorAll('[data-service]').forEach(function (button) {
    button.addEventListener('click', function () { open(button.dataset.service); });
  });

  const notice = document.querySelector('.teller-notice');
  if (notice) notice.textContent = 'Your monthly letters, subscription and posted mail are kept here.';
  // <Start> SITE TEXT: the Staff Room can change this line
  loadSite().then(function () {
    const line = siteInfo.settings && siteInfo.settings.text_teller_intro;
    if (notice && line) notice.textContent = line;
  });
  // <Finish> SITE TEXT

  // the lobby's account menu can ask for a tab: /rooms/teller/teller.html?tab=mail
  const wanted = new URLSearchParams(location.search).get('tab');
  if (wanted && ['mail', 'subscription', 'dispatch', 'details'].indexOf(wanted) >= 0) setTimeout(function () { open(wanted); }, 450);

  // unread count on the counter card, without opening anything
  if (sessionToken()) loadMail(true).catch(function () { /* the badge is a nicety */ });

})();

/* <Start> FOOTER ROOM LINKS */
(function () {
  var rooms = [['map', 'Map Room'], ['teller', 'Teller'], ['archives', 'Archives'], ['notices', 'Notice Board'], ['museum', 'Museum'], ['dispatch', 'Central Dispatch']];
  var nav = document.getElementById('room-links');
  if (!nav) return;
  rooms.forEach(function (r, i) {
    if (i) { var dot = document.createElement('span'); dot.className = 'room-links-dot'; dot.setAttribute('aria-hidden', 'true'); dot.textContent = '\u00b7'; nav.appendChild(dot); }
    if (r[0] === 'teller') { var cur = document.createElement('span'); cur.className = 'room-link is-current'; cur.setAttribute('aria-current', 'page'); cur.textContent = r[1]; nav.appendChild(cur); return; }
    var a = document.createElement('a');
    a.className = 'room-link'; a.href = '#room=' + r[0]; a.textContent = r[1];
    a.addEventListener('click', function (e) { e.preventDefault(); if (window.parent !== window) window.parent.postMessage({ room: r[0] }, location.origin); });
    nav.appendChild(a);
  });
})();
/* <Finish> FOOTER ROOM LINKS */
