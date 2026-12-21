/*
 * FILE NOTE
 * Careful: shows the reader's mail, subscription and dispatch. It relies on the session that app.js keeps in localStorage; do not change the storage key names.
 */
/* =========================================================
   NAREHATE POSTAL SERVICE
   rooms/teller/teller.js
   Teller services: My Mail, Subscription, Dispatch.
   Uses the session that app.js keeps in localStorage.
   ========================================================= */

(function () {

  const panel = document.getElementById('teller-panel');
  const panelTitle = document.getElementById('teller-panel-title');
  const panelBody = document.getElementById('teller-panel-body');
  const panelClose = document.getElementById('teller-panel-close');

  /* ---------- helpers ---------- */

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
      throw new Error(result && result.error ? result.error : 'The postal service did not answer.');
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
    (children || []).forEach(function (child) { if (child) node.appendChild(child); });
    return node;
  }

  function formatDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    return isNaN(date) ? value : date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  }

  function open(title) {
    panelTitle.textContent = title;
    panelBody.replaceChildren(el('p', { class: 'teller-panel-note', text: 'One moment, the clerk is checking the registry…' }));
    panel.hidden = false;
  }

  function show(nodes) {
    panelBody.replaceChildren.apply(panelBody, nodes);
  }

  function showError(error) {
    const signedOut = !sessionToken() || /sign in|session/i.test(error.message);
    show([
      el('p', { class: 'teller-panel-error', text: signedOut
        ? 'The teller cannot find your registry. Please enter the office again and sign in.'
        : error.message })
    ]);
  }

  panelClose.addEventListener('click', function () { panel.hidden = true; });
  panel.addEventListener('click', function (event) { if (event.target === panel) panel.hidden = true; });
  document.addEventListener('keydown', function (event) { if (event.key === 'Escape') panel.hidden = true; });

  /* ---------- SERVICE 01 — MY MAIL ---------- */

  async function showMail() {
    open('My Mail');
    try {
      const result = await api('mymail');
      if (!result.mail.length) {
        show([el('p', { class: 'teller-panel-note', text: 'No correspondence has arrived for you yet. Letters reach subscribers once a month.' })]);
        return;
      }
      show([
        el('ul', { class: 'teller-list' }, result.mail.map(function (item) {
          return el('li', {}, [
            el('button', { type: 'button', class: 'teller-list-item' + (item.read_at ? '' : ' is-unread'), onclick: function () { showLetter(item.archive_id); } }, [
              el('span', { class: 'teller-list-meta', text: 'Issue ' + (item.issue_number || '—') + ' · ' + formatDate(item.date) }),
              el('span', { class: 'teller-list-title', text: item.title || 'Untitled letter' })
            ])
          ]);
        }))
      ]);
    } catch (error) { showError(error); }
  }

  async function showLetter(archiveId) {
    open('Letter');
    try {
      const { letter } = await api('letterread', { archiveId: archiveId });
      const from = [letter.character_name, letter.character_role].filter(Boolean).join(', ');
      show([
        el('p', { class: 'teller-list-meta', text: 'Issue ' + (letter.issue_number || '—') + (letter.issue_title ? ' · ' + letter.issue_title : '') }),
        el('h4', { class: 'teller-letter-title', text: letter.title }),
        from || letter.location_name
          ? el('p', { class: 'teller-letter-from', text: [from && ('From ' + from), letter.location_name].filter(Boolean).join(' · ') })
          : null,
        el('div', { class: 'teller-letter-body', text: letter.body || '(This letter has no text yet.)' }),
        el('button', { type: 'button', class: 'teller-panel-button', text: '← Back to My Mail', onclick: showMail })
      ]);
    } catch (error) { showError(error); }
  }

  /* ---------- SERVICE 02 — SUBSCRIPTION ---------- */

  const STATUS_TEXT = {
    PENDING: 'Received. It starts once your Shopee order is linked. Choose a plan below.',
    ACTIVE: 'Active. A new letter arrives every month.',
    INACTIVE: 'Paused by the office.',
    EXPIRED: 'Your paid months have ended. Choose a new plan to keep your letters coming.'
  };

  /* Opens the plan picker (subscribe.html) in the whole window, not inside this room's frame. */
  function shopLink(label) {
    return el('a', { class: 'teller-panel-button', href: '/subscribe.html', target: '_top', text: label });
  }

  async function showSubscription() {
    open('Subscription');
    try {
      renderSubscription(await api('subscriptionget'));
    } catch (error) { showError(error); }
  }

  function field(label, name, value, required) {
    return el('label', { class: 'teller-field' }, [
      el('span', { text: label }),
      el('input', { name: name, value: value || '', required: required ? 'required' : null, autocomplete: 'on' })
    ]);
  }

  function renderSubscription(result) {
    const sub = result.subscription;
    const address = result.address || {};
    const status = sub
      ? el('p', { class: 'teller-panel-note' }, [
          el('strong', { text: 'Status: ' + sub.status }),
          document.createTextNode(' — ' + (STATUS_TEXT[sub.status] || '') + ' Delivery: ' + sub.delivery + '.' +
            (sub.renewal_at ? ' Paid until: ' + formatDate(sub.renewal_at) + '.' : '') +
            (sub.current_issue ? ' Latest issue: ' + sub.current_issue + '.' : ''))
        ])
      : el('p', { class: 'teller-panel-note', text: 'You have no subscription yet. Choose how the monthly letter should reach you.' });

    const delivery = el('select', { name: 'delivery' }, ['EMAIL', 'POST', 'BOTH'].map(function (value) {
      const labels = { EMAIL: 'By email', POST: 'By post (paper letter)', BOTH: 'Email and post' };
      return el('option', { value: value, selected: sub && sub.delivery === value ? 'selected' : null, text: labels[value] });
    }));

    const addressBox = el('fieldset', { class: 'teller-fieldset' }, [
      el('legend', { text: 'Postal address (for paper letters)' }),
      field('Name on the envelope', 'postal_name', address.postal_name),
      field('Street address', 'address', address.address),
      field('City', 'city', address.city),
      field('Province', 'province', address.province),
      field('Postal code', 'postal_code', address.postal_code),
      field('Country', 'country', address.country || 'Indonesia')
    ]);

    const message = el('p', { class: 'teller-panel-error', hidden: 'hidden' });

    const form = el('form', { class: 'teller-form' }, [
      el('label', { class: 'teller-field' }, [el('span', { text: 'Delivery' }), delivery]),
      addressBox,
      message,
      el('button', { type: 'submit', class: 'teller-panel-button', text: sub ? 'Save changes' : 'Subscribe' })
    ]);

    function toggleAddress() { addressBox.hidden = delivery.value === 'EMAIL'; }
    delivery.addEventListener('change', toggleAddress);
    toggleAddress();

    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      message.hidden = true;
      const data = Object.fromEntries(new FormData(form).entries());
      const payload = { delivery: data.delivery };
      if (data.delivery !== 'EMAIL') {
        payload.address = {
          postal_name: data.postal_name, address: data.address, city: data.city,
          province: data.province, postal_code: data.postal_code, country: data.country
        };
      }
      try {
        renderSubscription(await api('subscriptionstart', payload));
      } catch (error) {
        message.textContent = error.message;
        message.hidden = false;
      }
    });

    const nodes = [status];
    if (sub && (sub.status === 'PENDING' || sub.status === 'EXPIRED')) {
      nodes.push(shopLink(sub.status === 'EXPIRED' ? 'Renew: choose a plan' : 'Pay: choose a plan'));
    }
    nodes.push(form);
    if (sub) {
      nodes.push(el('button', {
        type: 'button', class: 'teller-panel-button is-quiet', text: 'Cancel my subscription',
        onclick: async function () {
          if (!window.confirm('Cancel your monthly letter?')) return;
          try { renderSubscription(await api('subscriptioncancel')); } catch (error) { showError(error); }
        }
      }));
    }
    nodes.push(el('button', {
      type: 'button', class: 'teller-panel-button is-quiet', text: 'My details and password →',
      onclick: function () {
        if (window.parent && window.parent !== window && typeof window.parent.openRoom === 'function') window.parent.openRoom('portal');
      }
    }));
    show(nodes.filter(Boolean));
  }

  /* ---------- SERVICE 03 — DISPATCH ---------- */

  async function showDispatch() {
    open('Dispatch');
    try {
      const result = await api('mydispatches');
      if (!result.dispatches.length) {
        show([el('p', { class: 'teller-panel-note', text: 'No paper letters are on their way to you. Posted letters appear here once they are prepared.' })]);
        return;
      }
      show([
        el('ul', { class: 'teller-list' }, result.dispatches.map(function (item) {
          return el('li', { class: 'teller-list-item is-static' }, [
            el('span', { class: 'teller-list-meta', text: 'Issue ' + (item.issue_number || '—') + ' · prepared ' + formatDate(item.prepared_at) }),
            el('span', { class: 'teller-list-title', text: item.status.replace('_', ' ') + (item.tracking_code ? ' · tracking ' + item.tracking_code : '') })
          ]);
        }))
      ]);
    } catch (error) { showError(error); }
  }

  /* ---------- wire the counter buttons ---------- */

  const SERVICES = { mail: showMail, subscription: showSubscription, dispatch: showDispatch };

  document.querySelectorAll('[data-service]').forEach(function (button) {
    button.addEventListener('click', function () {
      const handler = SERVICES[button.dataset.service];
      if (handler) handler();
    });
  });

  const notice = document.querySelector('.teller-notice');
  if (notice) notice.textContent = 'Your monthly letters, subscription and posted mail are kept here.';

})();
