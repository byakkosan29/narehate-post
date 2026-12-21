/*
 * FILE NOTE
 * What: the logic of subscribe.html. Reads the plans from GET /api/config ({ plans: [{ months, url, price }] }), draws
 * the four plan cards, and points the big button at the picked plan's Shopee link. Also the ID/EN language switch
 * (saved in localStorage under NAREHATE_LANG). ?plan=3 in the address picks the 3 month plan.
 * Careful: links from the API are used only if they start with https://. Text is set with textContent, never HTML.
 */
(function () {
  const FALLBACK = [1, 3, 6, 12].map(function (months) { return { months: months, url: null, price: null }; });
  const grid = document.getElementById('plan-grid');
  const buy = document.getElementById('plan-buy');
  const soon = document.getElementById('plan-soon');
  let plans = FALLBACK;
  let picked = 1;
  let lang = 'id';

  /* ---------- language ---------- */
  function setLang(next) {
    lang = next === 'en' ? 'en' : 'id';
    document.body.classList.toggle('show-en', lang === 'en');
    document.body.classList.toggle('show-id', lang !== 'en');
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-set-lang]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.setLang === lang));
    });
    try { localStorage.setItem('NAREHATE_LANG', lang); } catch (e) { /* private mode */ }
    draw();
  }

  function t(id, en) { return lang === 'en' ? en : id; }

  function monthsLabel(n) {
    return lang === 'en' ? n + (n === 1 ? ' month' : ' months') : n + ' bulan';
  }

  /* ---------- plans ---------- */
  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function draw() {
    grid.replaceChildren.apply(grid, plans.map(function (plan) {
      const card = el('button', 'plan-card');
      card.type = 'button';
      card.setAttribute('role', 'radio');
      card.setAttribute('aria-checked', String(plan.months === picked));
      card.appendChild(el('span', 'plan-months', monthsLabel(plan.months)));
      card.appendChild(el('span', 'plan-letters', t(plan.months + ' surat', plan.months + (plan.months === 1 ? ' letter' : ' letters'))));
      card.appendChild(el('span', 'plan-price', plan.price || t('Harga di Shopee', 'Price on Shopee')));
      card.addEventListener('click', function () { picked = plan.months; draw(); });
      return card;
    }));

    const plan = plans.find(function (p) { return p.months === picked; }) || plans[0];
    const url = plan.url && /^https:\/\//.test(plan.url) ? plan.url : null;
    if (url) {
      buy.href = url;
      buy.textContent = t('Beli paket ' + monthsLabel(plan.months) + ' di Shopee ↗', 'Buy the ' + monthsLabel(plan.months) + ' plan on Shopee ↗');
      buy.hidden = false;
      soon.hidden = true;
    } else {
      buy.hidden = true;
      buy.removeAttribute('href');
      soon.hidden = false;
    }
  }

  /* arrow keys move between plan cards, like a radio group */
  grid.addEventListener('keydown', function (event) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const i = plans.findIndex(function (p) { return p.months === picked; });
    picked = plans[(i + step + plans.length) % plans.length].months;
    draw();
    grid.querySelector('[aria-checked="true"]').focus();
  });

  document.querySelectorAll('[data-set-lang]').forEach(function (b) {
    b.addEventListener('click', function () { setLang(b.dataset.setLang); });
  });

  const asked = Number(new URLSearchParams(location.search).get('plan'));
  if ([1, 3, 6, 12].indexOf(asked) !== -1) picked = asked;

  let savedLang = null;
  try { savedLang = localStorage.getItem('NAREHATE_LANG'); } catch (e) { /* private mode */ }
  setLang(savedLang || 'id');

  fetch('/api/config', { headers: { Accept: 'application/json' } })
    .then(function (r) { return r.json(); })
    .then(function (config) {
      if (config && Array.isArray(config.plans) && config.plans.length) {
        plans = config.plans.map(function (p) {
          return { months: Number(p.months), url: typeof p.url === 'string' ? p.url : null, price: typeof p.price === 'string' ? p.price : null };
        });
        draw();
      }
    })
    .catch(function () { /* keep the "coming soon" cards */ });
})();
