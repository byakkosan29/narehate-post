/*
 * FILE NOTE
 * Careful: shows the reader's mail, subscription and dispatch. It relies on the session that app.js keeps in localStorage; do not change the storage key names.
 */
/* =========================================================
   NAREHATE POSTAL SERVICE
   rooms/teller/teller.js
   The Teller's Ledger: My Mail, Subscription, Dispatch.
   Uses the session that world.js keeps in localStorage.
   API actions: mymail, letterread, letterarrived, myletters,
   ordersubmit, mynudges, nudgehide, profileget/profilesave,
   emailchange, passwordchange, mydispatches.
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
    showNudges(); // <Start>/<Finish> CLERK NOTES: refresh after changes in the ledger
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
    const unread = (mailCache || []).filter(function (item) { return !item.read_at && item.unlocked_at; }).length; // sealed letters wait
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
          class: 'mail-item' + (item.read_at || !item.unlocked_at ? '' : ' is-unread') + (item.unlocked_at ? '' : ' is-sealed'),
          'aria-current': String(item.archive_id) === String(activeId) ? 'true' : null,
          onclick: function () { readLetter(item.archive_id); }
        }, [
          el('span', { class: 'when', text: 'Issue ' + (item.issue_number || '—') + ' · ' + (item.unlocked_at ? formatDate(item.date) : 'Sealed, on its way') }),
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
        // <Start> SEALED LETTERS: the copy opens once the paper letter has reached the reader
        if (letter.sealed) {
          const shipped = ['DISPATCHED', 'IN_TRANSIT', 'DELIVERED'].indexOf(entry && entry.parcel_status) >= 0;
          const arrived = el('button', { type: 'button', class: 'ui-btn is-primary', text: 'My letter arrived', onclick: async function () {
            arrived.setAttribute('aria-busy', 'true');
            try { await api('letterarrived', { issueId: letter.issue_id }); toast('Welcome home, letter. Your copy is open.'); mailCache = null; wantedLetter = id; showMail().catch(showError); }
            catch (error) { toast(error.message, true); arrived.removeAttribute('aria-busy'); }
          } });
          reader.className = 'mail-reader ui-sheet parchment is-sealed';
          reader.replaceChildren.apply(reader, [
            el('button', { type: 'button', class: 'ui-btn is-quiet is-small mail-back', text: '← All letters', onclick: function () { root.classList.remove('is-reading'); paintList(null); } }),
            el('p', { class: 'ui-label letter-issue', text: 'Issue ' + (letter.issue_number || '—') + (letter.issue_title ? ' · ' + letter.issue_title : '') }),
            el('h4', { class: 'letter-title', text: letter.title || 'A sealed letter' }),
            el('div', { class: 'wax', 'aria-hidden': 'true' }),
            el('p', { class: 'sealed-text', text: 'This letter is travelling to you by post. Its copy here stays sealed until the paper letter reaches your door, so you read it first in your hands.' }),
            el('p', { class: 'ui-muted', text: shipped
              ? 'It opens by itself a little while after it is shipped, or as soon as you tell us it has arrived.'
              : 'The parcel has not left the post office yet. Once it is shipped, you can tell us when it arrives.' }),
            shipped ? el('div', { class: 'letter-nav' }, [arrived]) : null
          ].filter(Boolean));
          return;
        }
        // <Finish> SEALED LETTERS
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
  // <Start> SHOPEE: buy on Shopee, then tell the clerk your order number

  let siteInfo = { settings: {}, nextIssueDate: '' };
  async function loadSite() {
    try {
      const r = await fetch('/api/sitesettings');
      const j = await r.json();
      if (j && j.success) siteInfo = j;
    } catch (error) { /* names simply stay default */ }
  }
  function monthLong(dateText) {
    if (!dateText) return '';
    const d = new Date(String(dateText).slice(0, 10) + 'T00:00:00');
    return isNaN(d) ? dateText : d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  }
  const ORDER_TEXT = { PENDING: 'With the clerk', CONFIRMED: 'Confirmed', REJECTED: 'Not matched' };

  async function showSubscription() {
    await loadSite();
    renderLetters(await api('myletters'));
  }

  function renderLetters(data) {
    // 1. where the reader stands
    const status = el('div', { class: 'plan-card' }, [
      el('p', { class: 'ui-label', text: 'Your letters' }),
      el('h4', { text: data.issuesLeft ? (data.issuesLeft === 1 ? 'One issue booked' : data.issuesLeft + ' issues booked') : 'No letters booked yet' }),
      el('p', { class: 'ui-muted', style: 'margin:0', text: data.issuesLeft
        ? 'Paid until ' + data.paidUntilLabel + '. The next issue goes out on ' + monthLong(data.nextIssueDate) + ' and travels to the address on your Shopee order.'
        : 'Buy an issue or a few months on Shopee, then give the clerk your order number below. The next issue goes out on ' + monthLong(data.nextIssueDate) + '.' })
    ]);

    // 2. what can be bought (Shopee links come from the Staff Room)
    const buyable = data.products.filter(function (p) { return p.link; });
    const shop = el('div', { class: 'shop' }, buyable.length ? buyable.map(function (p) {
      return el('a', { class: 'shop-item', href: p.link, target: '_blank', rel: 'noopener noreferrer' }, [
        el('span', { class: 'shop-name', text: p.label }),
        p.price ? el('span', { class: 'shop-price', text: p.price }) : null,
        el('span', { class: 'shop-go', text: 'Buy on Shopee ↗' })
      ]);
    }) : [el('p', { class: 'ui-muted', text: 'The Shopee shop opens soon. Check the Notice Board for news.' })]);

    // 3. tell the clerk the order number
    const msg = el('p', { class: 'ui-error', hidden: true, role: 'alert' });
    const orderInput = el('input', { class: 'ui-input', name: 'shopeeOrder', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'e.g. 241215ABCD1234', required: true });
    const productSel = el('select', { class: 'ui-select', name: 'product' }, [el('option', { value: '', text: 'I am not sure' })].concat(data.products.map(function (p) { return el('option', { value: p.key, text: p.label }); })));
    const form = el('form', { class: 'plan-form', novalidate: true }, [
      el('fieldset', {}, [
        el('legend', { class: 'ui-label', text: 'Already bought on Shopee?' }),
        el('p', { class: 'ui-muted', style: 'margin:0', text: 'Copy the order number from your Shopee order page. The clerk checks it and books your letters.' }),
        el('div', { class: 'plan-address' }, [
          el('label', { class: 'ui-field' }, [el('span', { text: 'Shopee order number' }), orderInput]),
          el('label', { class: 'ui-field' }, [el('span', { text: 'What did you buy?' }), productSel])
        ])
      ]),
      msg,
      el('div', { class: 'plan-actions' }, [el('button', { type: 'submit', class: 'ui-btn is-primary', text: 'Send to the clerk' })])
    ]);
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      msg.hidden = true;
      orderInput.removeAttribute('aria-invalid');
      if (!orderInput.value.trim()) { orderInput.setAttribute('aria-invalid', 'true'); orderInput.focus(); msg.textContent = 'Paste your Shopee order number first.'; msg.hidden = false; return; }
      const button = form.querySelector('button[type="submit"]');
      button.setAttribute('aria-busy', 'true');
      try {
        renderLetters(await api('ordersubmit', { shopeeOrder: orderInput.value, product: productSel.value }));
        toast('The clerk has your order number.');
      } catch (error) {
        orderInput.setAttribute('aria-invalid', 'true');
        msg.textContent = error.message; msg.hidden = false;
        button.removeAttribute('aria-busy');
      }
    });

    // 4. the reader's orders
    const orders = data.orders.length ? el('ul', { class: 'orders' }, data.orders.map(function (o) {
      const what = o.status === 'CONFIRMED' && o.from_month ? 'Booked ' + o.from_month + (o.to_month !== o.from_month ? ' to ' + o.to_month : '') : (o.status === 'REJECTED' && o.note ? o.note : formatDate(o.created_at));
      return el('li', {}, [
        el('code', { text: o.shopee_order }),
        el('span', { class: 'ui-seal is-' + (o.status === 'CONFIRMED' ? 'active' : o.status === 'REJECTED' ? 'cancelled' : 'pending'), text: ORDER_TEXT[o.status] || o.status }),
        el('span', { class: 'ui-muted', text: what })
      ]);
    })) : null;

    mount(el('div', { class: 'pane', tabindex: '-1' }, [el('div', { class: 'plan' }, [
      el('div', { class: 'plan-left' }, [status, el('p', { class: 'ui-label', style: 'margin:18px 0 8px', text: 'Buy on Shopee' }), shop]),
      el('div', {}, [form, orders ? el('p', { class: 'ui-label', style: 'margin:18px 0 8px', text: 'Your orders' }) : null, orders])
    ])]));
  }
  // <Finish> SHOPEE

  /* ---------- MY DETAILS ---------- */
  // <Start> READER DETAILS: only name and username are needed; the rest is optional

  async function showDetails() {
    const [result, extra] = await Promise.all([api('profileget'), api('mynudges').catch(function () { return {}; })]);
    renderDetails(result, extra.profile || null);
  }

  function renderDetails(result, meter) {
    const p = result.profile || {};
    const message = el('p', { class: 'ui-error', hidden: true, role: 'alert' });

    function textField(label, name, value, opts) {
      opts = opts || {};
      return el('label', { class: 'ui-field' + (opts.wide ? ' wide' : '') }, [
        el('span', { text: label }),
        el(opts.area ? 'textarea' : 'input', Object.assign({ class: opts.area ? 'ui-textarea' : 'ui-input', name: name, value: opts.area ? null : (value || ''), autocomplete: opts.ac || 'on', type: opts.type || 'text', placeholder: opts.ph || null }, opts.area ? { rows: 3 } : {}))
      ]);
    }
    const notes = textField('Notes for the office', 'notes', p.notes, { wide: true, area: true });
    notes.querySelector('textarea').value = p.notes || '';
    const gender = el('label', { class: 'ui-field' }, [el('span', { text: 'Gender' }), el('select', { class: 'ui-select', name: 'gender' },
      [['', 'Prefer not to say yet'], ['FEMALE', 'Female'], ['MALE', 'Male'], ['OTHER', 'Other'], ['PREFER_NOT_TO_SAY', 'Prefer not to say']].map(function (o) { return el('option', { value: o[0], text: o[1], selected: (p.gender || '') === o[0] }); }))]);

    const meterBox = meter ? el('div', { class: 'profile-meter' }, [
      el('span', { class: 'ui-label', text: 'Your details' }),
      el('span', { class: 'meter', role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': String(meter.total), 'aria-valuenow': String(meter.filled), 'aria-label': 'Details filled in' }, [el('span', { style: 'width:' + Math.round(100 * meter.filled / meter.total) + '%' })]),
      el('span', { class: 'ui-muted', text: meter.filled + ' of ' + meter.total + ' optional details. None are required.' })
    ]) : null;

    const me = el('form', { class: 'plan-form', novalidate: true }, [
      meterBox,
      el('fieldset', {}, [el('legend', { class: 'ui-label', text: 'About you' }), el('div', { class: 'plan-address' }, [
        textField('Name', 'name', p.name, { ac: 'name' }),
        textField('Username', 'username', p.username, { ac: 'username' }),
        textField('Birthday', 'birth_date', p.birth_date, { ac: 'bday', type: 'date' }),
        gender,
        textField('Phone', 'phone', p.phone, { ac: 'tel', type: 'tel', ph: 'optional' }),
        textField('Shopee username', 'shopee_username', p.shopee_username, { ac: 'off', ph: 'helps the clerk match your orders' }),
        textField('Hobbies', 'hobbies', p.hobbies, { ph: 'optional' }),
        textField('Occupation', 'occupation', p.occupation, { ph: 'optional' }),
        notes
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
        await api('profilesave', { profile: d });
        try { // keep the greeting in the lobby fresh
          const saved = JSON.parse(localStorage.getItem('NAREHATE_SESSION') || 'null');
          if (saved && saved.user) { saved.user.NAME = d.name; saved.user.USERNAME = String(d.username).toLowerCase(); localStorage.setItem('NAREHATE_SESSION', JSON.stringify(saved)); }
        } catch (error) { /* not important */ }
        toast('Your details are saved.');
        showDetails().catch(function () {});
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

    mount(el('div', { class: 'pane', tabindex: '-1' }, [el('div', { class: 'details' }, [me, el('div', { class: 'details-secure' }, [emailForm, passForm, yourData()])])]));
  }
  // The reader's own data: take a copy, or close the account for good.
  function yourData() {
    const msg = el('p', { class: 'ui-error', hidden: true, role: 'alert' });
    const password = el('input', { class: 'ui-input', type: 'password', name: 'currentPassword', autocomplete: 'current-password' });
    const word = el('input', { class: 'ui-input', name: 'confirm', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' });
    const form = el('form', { class: 'plan-form', novalidate: true }, [
      el('fieldset', {}, [el('legend', { class: 'ui-label', text: 'Close my account' }),
        el('p', { class: 'ui-muted', style: 'margin:0', text: 'This removes your details, letters and bookings. It cannot be undone, and booked months are not refunded here.' }),
        el('div', { class: 'plan-address' }, [
          el('label', { class: 'ui-field wide' }, [el('span', { text: 'Current password (leave empty if you use Google)' }), password]),
          el('label', { class: 'ui-field wide' }, [el('span', { text: 'Type DELETE to confirm' }), word])
        ])]),
      msg,
      el('div', { class: 'plan-actions' }, [el('button', { type: 'submit', class: 'ui-btn', text: 'Delete my account' })])
    ]);
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      msg.hidden = true;
      const button = form.querySelector('button[type="submit"]');
      button.setAttribute('aria-busy', 'true');
      try {
        await api('accountdelete', { currentPassword: password.value, confirm: word.value.trim().toUpperCase() });
        localStorage.removeItem('NAREHATE_SESSION');
        window.top.location.href = '/';
      } catch (error) { msg.textContent = error.message; msg.hidden = false; button.removeAttribute('aria-busy'); }
    });
    const copy = el('button', { type: 'button', class: 'ui-btn is-small', text: 'Download a copy of my data', onclick: async function () {
      try {
        const data = await api('mydata');
        const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
        const link = el('a', { href: url, download: 'narehate-my-data.json' });
        document.body.appendChild(link); link.click(); link.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      } catch (error) { toast(error.message, true); }
    } });
    return el('div', { class: 'your-data' }, [copy, form]);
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
          'Each issue you have booked is packed here, and you can follow it until it reaches your door.',
          el('button', { type: 'button', class: 'ui-btn is-small', text: 'Open Subscription', onclick: function () { open('subscription'); } }))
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

  /* <Start> CLERK NOTES: small, dismissible reminders at the counter */
  async function showNudges() {
    if (!sessionToken()) return;
    let data;
    try { data = await api('mynudges'); } catch (error) { return; }
    const old = document.getElementById('clerk-notes');
    if (old) old.remove();
    if (!data.nudges || !data.nudges.length) return;
    const clerk = (siteInfo.settings && siteInfo.settings.clerk_name) || 'The clerk';
    const LABEL = { subscription: 'Open Subscription', mail: 'Open My Mail', details: 'Open My details' };
    const box = el('aside', { id: 'clerk-notes', class: 'clerk-notes ui-glass', 'aria-label': 'Notes from the clerk' },
      data.nudges.slice(0, 3).map(function (n) {
        const row = el('div', { class: 'clerk-note' }, [
          el('p', {}, [el('strong', { text: clerk + ': ' }), document.createTextNode(n.text)]),
          el('div', { class: 'clerk-note-actions' }, [
            n.action ? el('button', { type: 'button', class: 'ui-btn is-small', text: LABEL[n.action] || 'Open', onclick: function () { open(n.action); } }) : null,
            el('button', { type: 'button', class: 'ui-btn is-quiet is-small', text: 'Dismiss', 'aria-label': 'Dismiss this note', onclick: function () {
              row.remove();
              if (!box.querySelector('.clerk-note')) box.remove();
              api('nudgehide', { key: n.key }).catch(function () { /* it may show again next visit */ });
            } })
          ])
        ]);
        return row;
      }));
    const intro = document.querySelector('.counter-introduction');
    if (intro) intro.after(box);
  }
  /* <Finish> CLERK NOTES */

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
    showNudges();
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
