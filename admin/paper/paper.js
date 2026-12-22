/* Narehate Gazette maker. Runs in the browser, no server.
   Input: one JSON issue (meta + items + optional filler + options).
   It flows the items into A5 pages, adds sheets when there is a lot, squeezes into one sheet when there is a little,
   and grows or shrinks the text so the pages are full. Then: A5 reading pages, or A4 sheets to print and fold.
   Window API: Paper.make(data) -> info, Paper.show(root, mode), Paper.print(mode). */
(function () {
  'use strict';
  var MASTHEAD = { title: 'The Narehate Gazette', tagline: 'Carried by the Narehate Postal Service' };
  var DEFAULTS = { minScale: 0.84, maxScale: 1.3, layouts: ['three', 'mainside', 'band', 'sidemain', 'tiles', 'two', 'footerband'], pages: 0, maxPages: 24 };
  var state = { pages: [], info: null, data: null };

  function stageEl() {
    var s = document.getElementById('stage');
    if (!s) { s = document.createElement('div'); s.id = 'stage'; document.body.appendChild(s); }
    return s;
  }
  function h(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  /* ---------- rich text: **bold** and *italic*, kept as words so text can be split anywhere ---------- */
  function parse(text) {
    var words = [], cur = [], bold = false, ital = false, buf = '';
    function pushSeg() { if (buf) { cur.push({ t: buf, b: bold, i: ital }); buf = ''; } }
    function pushWord() { pushSeg(); if (cur.length) { words.push(cur); cur = []; } }
    var s = String(text == null ? '' : text);
    for (var k = 0; k < s.length; k++) {
      var c = s[k];
      if (c === '*') {
        pushSeg();
        if (s[k + 1] === '*') { bold = !bold; k++; } else ital = !ital;
      } else if (c === '\n') { pushWord(); words.push('BR'); }
      else if (/\s/.test(c)) pushWord();
      else buf += c;
    }
    pushWord();
    return words;
  }
  function soft(t, lang) {
    return (lang === 'en' && window.NarehateHyphen && t.length >= 7) ? window.NarehateHyphen(t) : t;
  }
  function frag(words, lang) {
    var f = document.createDocumentFragment(), first = true;
    words.forEach(function (w) {
      if (w === 'BR') { f.appendChild(document.createElement('br')); first = true; return; }
      if (!first) f.appendChild(document.createTextNode(' '));
      first = false;
      w.forEach(function (seg) {
        var t = document.createTextNode(soft(seg.t, lang));
        if (seg.b || seg.i) {
          var n = document.createElement(seg.b ? 'b' : 'i');
          if (seg.b && seg.i) { var ii = document.createElement('i'); ii.appendChild(t); n.appendChild(ii); } else n.appendChild(t);
          f.appendChild(n);
        } else f.appendChild(t);
      });
    });
    return f;
  }
  function inl(text, lang) { var s = document.createElement('span'); s.appendChild(frag(parse(text), lang)); return s; }
  function inlInto(el, text, lang) { el.appendChild(frag(parse(text), lang)); return el; }

  /* ---------- items ---------- */
  var SPLIT = { story: 1, text: 1, serial: 1, letter: 1 };
  function norm(it, lang) {
    var o = {}; for (var k in it) o[k] = it[k];
    o.lang = it.lang || lang;
    if (it.body != null && (SPLIT[o.type] || o.type === 'brief' || o.type === 'lead')) {
      var arr = Array.isArray(it.body) ? it.body : String(it.body).split(/\n\s*\n/);
      o.paras = arr.map(parse).filter(function (p) { return p.length; });
      o.total = o.paras.reduce(function (a, p) { return a + p.length; }, 0);
    }
    return o;
  }
  function slice(o, s, e) {
    var out = [], off = 0;
    for (var i = 0; i < o.paras.length; i++) {
      var p = o.paras[i], a = Math.max(s - off, 0), b = Math.min(e - off, p.length);
      if (b > a) out.push({ w: p.slice(a, b), last: e < off + p.length || (e >= off + p.length && false) });
      off += p.length;
      if (off >= e) break;
    }
    return out;
  }
  function paras(o, s, e) {
    var tx = h('div', 'tx');
    var parts = slice(o, s, e);
    parts.forEach(function (p, idx) {
      var el = h('p'); el.appendChild(frag(p.w, o.lang));
      // a paragraph cut in the middle should not be stretched
      var cut = (idx === parts.length - 1) && e < o.total;
      if (cut) el.className = 'last';
      tx.appendChild(el);
    });
    return tx;
  }
  function wrap(o, el) { if (o.lang === 'id' || o.align === 'left') el.classList.add('left'); return el; }
  var CONT = { en: 'Continued', id: 'Sambungan' };

  function render(o, s, e) {
    s = s || 0; if (e == null) e = o.total;
    var t = o.type, el;
    if (t === 'story' || t === 'text') {
      el = h('div', 'story' + (o.dropcap && s === 0 ? ' dropcap' : ''));
      if (s === 0 && t === 'story') {
        if (o.kicker) inlInto(el.appendChild(h('div', 'kicker')), o.kicker, o.lang);
        if (o.title) inlInto(el.appendChild(h('h2', 'hed ' + (o.size || 'm'))), o.title, o.lang);
        if (o.deck) inlInto(el.appendChild(h('div', 'deck')), o.deck, o.lang);
        if (o.byline) inlInto(el.appendChild(h('div', 'by')), o.byline, o.lang);
      } else if (s > 0) {
        var c = el.appendChild(h('div', 'kicker cont'));
        c.textContent = (CONT[o.lang] || CONT.en) + (o.title ? ': ' + String(o.title).replace(/[*]/g, '') : '');
      }
      el.appendChild(paras(o, s, e));
      return wrap(o, el);
    }
    if (t === 'serial') {
      el = h('div', 'serial' + (s === 0 ? ' first' : ''));
      var sh = el.appendChild(h('div', 'sh')); inlInto(sh, o.title || '', o.lang);
      if (o.chapter) inlInto(el.appendChild(h('div', 'sc')), o.chapter, o.lang);
      el.appendChild(paras(o, s, e));
      if (e >= o.total && o.tbc !== false) inlInto(el.appendChild(h('div', 'tbc')), o.tbc || (o.lang === 'id' ? 'Bersambung' : 'To be continued'), o.lang);
      return wrap(o, el);
    }
    if (t === 'letter') {
      el = h('div', 'letter');
      if (s === 0) inlInto(el.appendChild(h('div', 'lh')), o.head || '', o.lang);
      el.appendChild(paras(o, s, e));
      if (e >= o.total && o.sig) inlInto(el.appendChild(h('div', 'sig')), o.sig, o.lang);
      return wrap(o, el);
    }
    if (t === 'brief') {
      el = h('div', 'brief'); var bh = el.appendChild(h('span', 'bh')); inlInto(bh, o.head || '', o.lang); bh.appendChild(document.createTextNode(' \u2014 '));
      (o.paras || []).forEach(function (p, i) { if (i) el.appendChild(document.createTextNode(' ')); el.appendChild(frag(p, o.lang)); });
      return wrap(o, el);
    }
    if (t === 'notice') {
      el = h('div', 'notice');
      inlInto(el.appendChild(h('div', 'nh')), (o.head || 'Notice') + (o.no ? ' No. ' + o.no : ''), o.lang);
      (Array.isArray(o.body) ? o.body : [o.body || '']).forEach(function (p) { inlInto(el.appendChild(h('p')), p, o.lang); });
      return el;
    }
    if (t === 'ad') {
      el = h('div', 'ad ' + (/^(double|dots|inverse|solid)$/.test(o.style) ? o.style : 'solid'));
      inlInto(el.appendChild(h('div', 'ah')), o.head || '', o.lang);
      inlInto(el.appendChild(h('div', 'ab')), o.body || '', o.lang);
      if (o.foot) inlInto(el.appendChild(h('div', 'af')), o.foot, o.lang);
      return el;
    }
    if (t === 'list') {
      el = h('div', 'list'); inlInto(el.appendChild(h('div', 'lt')), o.title || '', o.lang);
      (o.items || []).forEach(function (it) {
        if (Array.isArray(it)) {
          var r = el.appendChild(h('div', 'li'));
          inlInto(r.appendChild(h('span')), it[0], o.lang); r.appendChild(h('span', 'd')); inlInto(r.appendChild(h('span')), it[1], o.lang);
        } else inlInto(el.appendChild(h('div', 'li plain')), it, o.lang);
      });
      return el;
    }
    if (t === 'quote') {
      el = h('div', 'quote'); var q = el.appendChild(h('q')); inlInto(q, o.text || '', o.lang);
      if (o.by) inlInto(el.appendChild(h('div', 'qb')), o.by, o.lang);
      return el;
    }
    if (t === 'figure') {
      el = h('div', 'figure'); var fr = el.appendChild(h('div', 'fr')); fr.style.height = (+o.height || 34) + 'mm';
      if (o.svg) {
        var img = document.createElement('img'); img.alt = '';
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(String(o.svg)); fr.appendChild(img);
      } else if (o.image && /^(https:|data:image\/|\.{0,2}\/)/.test(o.image)) {
        var im = document.createElement('img'); im.alt = ''; im.src = o.image; fr.appendChild(im);
      } else fr.appendChild(h('span', 'ph', o.placeholder || 'Illustration'));
      if (o.caption) inlInto(el.appendChild(h('div', 'cap')), o.caption, o.lang);
      return el;
    }
    if (t === 'puzzle') {
      el = h('div', 'puzzle'); inlInto(el.appendChild(h('div', 'pt')), o.title || 'Puzzle', o.lang);
      inlInto(el.appendChild(h('div', 'px')), o.text || '', o.lang);
      if (o.answer) inlInto(el.appendChild(h('div', 'pa')), o.answer, o.lang);
      return el;
    }
    if (t === 'divider') { el = h('div', 'orn'); el.appendChild(document.createElement('i')); return el; }
    throw new Error('Unknown item type: ' + t);
  }

  /* ---------- page ---------- */
  function masthead(meta) {
    var m = h('header', 'masthead');
    var top = m.appendChild(h('div', 'mast-top'));
    top.appendChild(h('span', '', 'Vol. ' + (meta.volume || 'I') + ' \u00b7 No. ' + (meta.number || '1')));
    top.appendChild(h('span', '', meta.date || ''));
    top.appendChild(h('span', '', 'Dispatch ' + (meta.dispatch || meta.issue || '')));
    m.appendChild(h('h1', 'mast-title', MASTHEAD.title));
    m.appendChild(h('div', 'mast-sub', MASTHEAD.tagline));
    if (meta.weather) inlInto(m.appendChild(h('div', 'mast-weather')), meta.weather, meta.lang);
    return m;
  }
  /* Page layouts. Each row is a share of the page height; each cell is a column group (c = number of columns).
     Text and items flow cell by cell, row by row. */
  var LAYOUTS = {
    one:        [{ h: 1, cells: [{ c: 1 }] }],
    three:      [{ h: 1, cells: [{ c: 3 }] }],
    two:        [{ h: 1, cells: [{ c: 2 }] }],
    mainside:   [{ h: 1, cells: [{ w: '2fr', c: 1 }, { w: '1fr', c: 1 }] }],
    sidemain:   [{ h: 1, cells: [{ w: '1fr', c: 1 }, { w: '2fr', c: 1 }] }],
    band:       [{ h: 36, cells: [{ c: 2 }] }, { h: 64, cells: [{ c: 3 }] }],
    footerband: [{ h: 66, cells: [{ c: 3 }] }, { h: 34, cells: [{ c: 2 }] }],
    tiles:      [{ h: 50, cells: [{ w: '2fr', c: 1 }, { w: '1fr', c: 1 }] }, { h: 50, cells: [{ c: 2 }] }]
  };
  function newPage(i, layout, meta, leadHead) {
    var p = h('section', 'page');
    if (i === 0) { p.appendChild(masthead(meta)); if (leadHead) p.appendChild(leadHead); }
    else {
      var r = p.appendChild(h('header', 'runhead'));
      r.appendChild(h('span', 't', MASTHEAD.title)); r.appendChild(h('span', '', 'Dispatch ' + (meta.dispatch || meta.issue || '')));
    }
    var zones = p.appendChild(h('div', 'zones')), cells = [];
    (LAYOUTS[layout] || LAYOUTS.three).forEach(function (row) {
      var rEl = zones.appendChild(h('div', 'zrow'));
      rEl.style.flex = row.h + ' 1 0';
      rEl.style.gridTemplateColumns = row.cells.map(function (c) { return c.w || '1fr'; }).join(' ');
      row.cells.forEach(function (c) {
        var z = rEl.appendChild(h('div', 'zcell'));
        var flow = z.appendChild(h('div', 'flow c' + c.c));
        cells.push({ flow: flow });
      });
    });
    var f = p.appendChild(h('footer', 'folio'));
    f.appendChild(h('span', '', MASTHEAD.tagline)); f.appendChild(h('span', 'pn', ''));
    return { el: p, cells: cells, layout: layout };
  }
  function pageEmpty(pg) { return pg.cells.every(function (c) { return !c.flow.firstChild; }); }
  function overflows(flow) { return flow.scrollWidth > flow.clientWidth + 1; }

  /* try to put a part of a splittable item on the page: largest word count that still fits */
  function splitFit(o, start, flow) {
    var lo = 0, hi = o.total - start - 1, minW = (o.type === 'story' && start === 0) ? 14 : 8, best = 0;
    function fits(n) {
      var el = render(o, start, start + n); flow.appendChild(el);
      var ok = !overflows(flow); flow.removeChild(el); return ok;
    }
    if (hi < minW || !fits(minW)) return 0;
    lo = minW; best = minW;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (fits(mid)) { best = mid; lo = mid + 1; } else hi = mid - 1;
    }
    // do not leave a tiny tail alone on the next page
    var left = o.total - start - best;
    if (left > 0 && left < 8) best = Math.max(minW, best - (8 - left));
    return best;
  }

  /* one full layout at the current text scale. Returns {pages, warnings} */
  function layout(data, scale, stage, targetPages) {
    document.documentElement.style.fontSize = scale + 'pt';
    stage.innerHTML = '';
    var meta = data.meta, opt = data.opt, pages = [], warn = [];
    var queue = data.items.map(function (it) { return { o: it, s: 0 }; });
    var filler = data.filler.map(function (it) { return { o: it, s: 0 }; });
    var leadHead = null;
    if (queue.length && queue[0].o.type === 'lead') {
      var L = queue.shift().o;
      leadHead = h('div', 'leadhead' + (L.lang === 'id' || L.align === 'left' ? ' left' : ''));
      if (L.kicker) inlInto(leadHead.appendChild(h('div', 'kicker')), L.kicker, L.lang);
      inlInto(leadHead.appendChild(h('h2', 'hed xl')), L.title || '', L.lang);
      if (L.deck) inlInto(leadHead.appendChild(h('div', 'deck')), L.deck, L.lang);
      if (L.byline) inlInto(leadHead.appendChild(h('div', 'by')), L.byline, L.lang);
      queue.unshift({ o: { type: 'text', paras: L.paras || [], total: L.total || 0, lang: L.lang, align: L.align, dropcap: true, _lead: true }, s: 0 });
      if (!(L.total > 0)) queue.shift();
    }
    function place(cell, q) {          // try to add a whole atomic/remaining item; returns true if it fit
      var el = render(q.o, q.s, q.o.total); cell.flow.appendChild(el);
      if (!overflows(cell.flow)) return true;
      cell.flow.removeChild(el); return false;
    }
    function backfill(cell, list, from) {
      for (var j = from; j < list.length; j++) {
        if (SPLIT[list[j].o.type] || list[j].o.type === 'lead') continue;
        if (place(cell, list[j])) { list.splice(j, 1); j--; }
      }
      // still room: pull a later story forward and let it continue in the next cell or page
      for (var k = from; k < list.length; k++) {
        var q = list[k];
        if (q.o.type !== 'story' && q.o.type !== 'text') continue;
        var n = splitFit(q.o, q.s, cell.flow);
        if (n > 0) { cell.flow.appendChild(render(q.o, q.s, q.s + n)); q.s += n; break; }
      }
    }
    function fillCell(cell, list) {
      while (list.length) {
        var q = list[0];
        if (place(cell, q)) { list.shift(); continue; }
        if (SPLIT[q.o.type]) {
          var n = splitFit(q.o, q.s, cell.flow);
          if (n > 0) { cell.flow.appendChild(render(q.o, q.s, q.s + n)); q.s += n; }
        }
        backfill(cell, list, 1);
        return;
      }
    }
    function fillPage(pg, list) {
      for (var c = 0; c < pg.cells.length && list.length; c++) fillCell(pg.cells[c], list);
    }
    var guard = 0, i = 0;
    function layoutFor(n) { return opt.layouts[n % opt.layouts.length]; }
    while (queue.length && i < opt.maxPages && guard++ < 200) {
      var pg = newPage(i, layoutFor(i), meta, i === 0 ? leadHead : null);
      stage.appendChild(pg.el); pages.push(pg);
      var before = queue.length + '/' + queue[0].s;
      fillPage(pg, queue);
      if (pageEmpty(pg) && queue.length && (queue.length + '/' + queue[0].s) === before) {
        pg.cells[0].flow.appendChild(render(queue[0].o, 0)); queue.shift();
        warn.push('Satu blok terlalu besar untuk kolomnya.');
      }
      i++;
    }
    if (queue.length) warn.push('Halaman maksimum tercapai, sebagian isi tidak masuk.');
    pages.warn = warn; pages.contentPages = pages.length;
    // extra pages up to the sheet target: filler first, then a closing page
    if (targetPages) {
      // top up the last content page with filler
      if (pages.length) fillPage(pages[pages.length - 1], filler);
      while (pages.length < targetPages) {
        var n2 = pages.length, pg2 = newPage(n2, layoutFor(n2), meta, null);
        stage.appendChild(pg2.el); pages.push(pg2);
        if (filler.length) fillPage(pg2, filler);
        if (pageEmpty(pg2)) {
          stage.removeChild(pg2.el);
          pg2 = newPage(n2, 'one', meta, null); stage.appendChild(pg2.el); pages[n2] = pg2;
          var end = pg2.cells[0].flow.appendChild(h('div', 'endpage'));
          end.appendChild(h('div', 'orn')).appendChild(document.createElement('i'));
          end.appendChild(h('p', '', meta.lang === 'id' ? 'Halaman ini sengaja dikosongkan.' : 'This page is left open for the next post.'));
          warn.push('Halaman ' + pages.length + ' hampir kosong. Tambahkan isi atau "filler".');
        }
      }
    }
    pages.forEach(function (p, k) { p.el.querySelector('.pn').textContent = (k + 1) + ' / ' + pages.length; });
    return pages;
  }

  /* Any text field may be {"en": "...", "id": "..."}. The chosen language is picked here, before layout. */
  function resolve(v, lang) {
    if (Array.isArray(v)) return v.map(function (x) { return resolve(x, lang); });
    if (v && typeof v === 'object') {
      var ks = Object.keys(v);
      if (ks.length && ks.every(function (k) { return k === 'en' || k === 'id'; })) {
        var pick = v[lang] != null ? v[lang] : (v.en != null ? v.en : v.id);
        return resolve(pick, lang);
      }
      var o = {}; ks.forEach(function (k) { o[k] = resolve(v[k], lang); }); return o;
    }
    return v;
  }
  function make(input, langPick) {
    var data = typeof input === 'string' ? JSON.parse(input) : input;
    var want = langPick || (data && data.options && data.options.lang) || (data && data.meta && data.meta.lang) || 'en';
    data = resolve(data, want);
    data.meta = data.meta || {}; data.meta.lang = want;
    if (!data || !Array.isArray(data.items)) throw new Error('Isi harus punya "items" (daftar blok).');
    var opt = {}; for (var k in DEFAULTS) opt[k] = (data.options && data.options[k] != null) ? data.options[k] : DEFAULTS[k];
    var meta = data.meta || {}; meta.lang = meta.lang || 'en';
    var norm_ = { meta: meta, opt: opt, items: data.items.map(function (it) { return norm(it, meta.lang); }),
                  filler: (data.filler || []).map(function (it) { return norm(it, meta.lang); }) };
    var stage = stageEl();
    function count(s) { return layout(norm_, s, stage, 0).length; }
    var P = opt.pages ? Math.ceil(opt.pages / 4) * 4 : 0, scale = opt.minScale;
    if (!P) { for (P = 4; P <= opt.maxPages; P += 4) { if (count(opt.minScale) <= P) break; } }
    var lo = opt.minScale, hi = opt.maxScale, best = lo;
    if (count(hi) <= P) best = hi;
    else { for (var n = 0; n < 9; n++) { var mid = (lo + hi) / 2; if (count(mid) <= P) { best = mid; lo = mid; } else hi = mid; } }
    scale = best;
    var pages = layout(norm_, scale, stage, P);
    var fitsAtMin = true;
    state.pages = pages; state.data = data;
    // how full is the content on its last page
    var last = null, lastFlow = pages[Math.min(pages.contentPages, pages.length) - 1];
    var warnings = pages.warn.slice();
    if (opt.pages === 0 && pages.contentPages > P) warnings.push('Isi lebih banyak dari ' + P + ' halaman.');
    state.info = { pages: pages.length, sheets: pages.length / 4, contentPages: pages.contentPages, scale: Math.round(scale * 100) / 100, warnings: warnings };
    return state.info;
  }

  /* ---------- show and print ---------- */
  function clonePages() { return state.pages.map(function (p) { return p.el.cloneNode(true); }); }
  function sheetsFrom(pages) {
    var n = pages.length, out = [];
    function side(a, b, label) { var s = h('div', 'sheet'); s.appendChild(a); s.appendChild(b); s.dataset.label = label; out.push(s); }
    for (var k = 0; k < n / 4; k++) {
      side(pages[n - 2 * k - 1], pages[2 * k], 'Sheet ' + (k + 1) + ' front');
      side(pages[2 * k + 1], pages[n - 2 * k - 2], 'Sheet ' + (k + 1) + ' back');
    }
    return out;
  }
  function show(root, mode, tint) {
    root.innerHTML = '';
    var wrapEl = h('div', 'pages' + (tint ? ' tint' : ''));
    var pages = clonePages();
    if (mode === 'a4') sheetsFrom(pages).forEach(function (s) { var box = h('div'); box.appendChild(s); var l = h('div', 'sheet-label no-print', s.dataset.label); box.appendChild(l); wrapEl.appendChild(box); });
    else pages.forEach(function (p) { wrapEl.appendChild(p); });
    root.appendChild(wrapEl);
  }
  function setPageRule(mode) {
    var st = document.getElementById('pagerule');
    if (!st) { st = document.createElement('style'); st.id = 'pagerule'; document.head.appendChild(st); }
    st.textContent = '@page{size:' + (mode === 'a4' ? '297mm 210mm' : '148mm 210mm') + ';margin:0}';
  }
  function print(mode, tint) {
    if (!state.pages.length) return;
    setPageRule(mode);
    var pr = document.getElementById('printroot');
    if (!pr) { pr = h('div'); pr.id = 'printroot'; document.body.appendChild(pr); }
    show(pr, mode, tint); document.body.classList.add('printing');
    document.fonts.ready.then(function () { window.print(); });
  }
  window.addEventListener('afterprint', function () {
    document.body.classList.remove('printing');
    var pr = document.getElementById('printroot'); if (pr) pr.innerHTML = '';
  });

  window.Paper = { make: make, show: show, print: print, info: function () { return state.info; }, ready: function () { return document.fonts.ready; } };
})();
