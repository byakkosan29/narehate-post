/* Handwritten letter maker. Browser only: nothing is sent anywhere.
   Hand.render(text, {style, seed, split}) -> pages. Hand.show(root). Hand.print().
   Look = a handwriting font + small random changes in every letter and word (tilt, height, spacing, ink strength),
   paper texture and ruling. The same seed always gives the same letter. ~~text~~ draws a crossed-out word. */
(function () {
  'use strict';
  /* One entry per character. size = font size in px at 96dpi, lh = line height px.
     rot/dy/fs/ls = how much each word moves (deg, px, fraction, em). lr = extra per-letter wobble.
     drift = slow baseline wave (px). press = how much the ink strength changes. */
  var STYLES = {
    laika:  { label: 'Laika Amberwood', font: 'HMynerve', size: 21, lh: 31, ink: '#1c2a4d', paper: '#f6f1e4', ruled: '#b6c6d8', ruleOff: 28, ruleShift: 5, m: [20, 15, 16, 19],
              rot: 2.0, dy: 1.2, fs: .07, ls: .02, lr: 1.3, drift: 1.2, press: .22, indent: 9, strikes: true, fold: true },
    anna:   { label: 'Anna', font: 'HDawning', size: 25, lh: 34, ink: '#2b2520', paper: '#f7f2e6', ruled: null, m: [22, 17, 18, 19],
              rot: .7, dy: .7, fs: .025, ls: .008, lr: .5, drift: 1.2, press: .1, indent: 16, strikes: false, fold: true },
    pell:   { label: 'Mrs. Pell (Bu Pell)', font: 'HZeyada', size: 25, lh: 34, ink: '#3b2d62', paper: '#f1e6c9', ruled: null, m: [22, 16, 18, 20],
              rot: 2.6, dy: 2.4, fs: .06, ls: .03, lr: 1.6, drift: 3.4, press: .3, indent: 20, strikes: true, fold: true },
    clerk:  { label: 'Postal clerk (petugas pos)', font: 'HEduSA', size: 19, lh: 29, ink: '#213c8f', paper: '#eceee9', ruled: '#c5cbd6', ruleOff: 22, ruleShift: 6, m: [20, 14, 14, 18],
              rot: 1.0, dy: 1.0, fs: .04, ls: .012, lr: .8, drift: 1.4, press: .16, indent: 0, strikes: true, fold: false },
    tomas:  { label: 'Tomas (pencil)', font: 'HJustMe', size: 22, lh: 28, ink: '#4a4a4d', paper: '#f5f0e4', ruled: null, m: [18, 14, 14, 16],
              rot: 2.2, dy: 1.8, fs: .09, ls: .03, lr: 1.2, drift: 2.0, press: .35, indent: 10, strikes: true, fold: false },
    quick:  { label: 'Quick hand (marker)', font: 'HCaveat', size: 24, lh: 30, ink: '#161616', paper: '#f4f1ea', ruled: null, m: [18, 14, 14, 16],
              rot: 1.6, dy: 1.4, fs: .06, ls: .02, lr: 1.0, drift: 2.0, press: .2, indent: 10, strikes: true, fold: false },
    nps:    { label: 'NPS (typed)', font: 'HElite', size: 14.5, lh: 22, ink: '#232120', paper: '#f1ebdb', ruled: null, m: [22, 17, 18, 19],
              rot: .35, dy: .35, fs: .01, ls: .004, lr: .3, drift: .4, press: .4, indent: 0, strikes: false, fold: true, typed: true }
  };
  var PX = 96 / 25.4;
  var pages = [];

  function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function hash(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function el(tag, cls) { var e = document.createElement(tag); if (cls) e.className = cls; return e; }

  var NOISE = "url(\"data:image/svg+xml;utf8," + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='300' height='300'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.8' numOctaves='3' seed='4'/><feColorMatrix values='0 0 0 0 .3  0 0 0 0 .25  0 0 0 0 .15  0 0 0 .5 0'/></filter><rect width='300' height='300' filter='url(#n)' opacity='.35'/></svg>") + "\")";
  var BLOTCH = "url(\"data:image/svg+xml;utf8," + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='600' height='800'><filter id='b'><feTurbulence type='fractalNoise' baseFrequency='.012' numOctaves='2' seed='9'/><feColorMatrix values='0 0 0 0 .55  0 0 0 0 .42  0 0 0 0 .2  0 0 0 .55 -.15'/></filter><rect width='600' height='800' filter='url(#b)'/></svg>") + "\")";

  function newPage(st, rnd) {
    var pg = el('div', 'pg');
    pg.style.background = st.paper;
    var tex = el('div', 'tex');
    var bg = [NOISE, BLOTCH];
    if (st.fold) bg.unshift('linear-gradient(to bottom, transparent 33%, rgba(0,0,0,.07) 33.2%, rgba(255,255,255,.35) 33.5%, transparent 34.2%, transparent 66.2%, rgba(0,0,0,.06) 66.4%, rgba(255,255,255,.3) 66.7%, transparent 67.4%)');
    tex.style.backgroundImage = bg.join(',');
    tex.style.backgroundSize = st.fold ? '100% 100%, 300px 300px, 600px 800px' : '300px 300px, 600px 800px';
    tex.style.opacity = '.9';
    pg.appendChild(tex);
    var txt = el('div', 'txt');
    txt.style.top = st.m[0] + 'mm'; txt.style.right = st.m[1] + 'mm'; txt.style.bottom = st.m[2] + 'mm'; txt.style.left = st.m[3] + 'mm';
    txt.style.fontFamily = st.font + ', cursive'; txt.style.fontSize = st.size + 'px'; txt.style.lineHeight = st.lh + 'px'; txt.style.color = st.ink;
    if (st.ruled) {
      var off = st.ruleOff || Math.round(st.lh * .82);
      txt.style.backgroundImage = 'linear-gradient(to bottom, transparent ' + off + 'px, ' + st.ruled + ' ' + off + 'px, ' + st.ruled + ' ' + (off + 1) + 'px, transparent ' + (off + 1) + 'px)';
      txt.style.backgroundSize = '100% ' + st.lh + 'px';
      txt.style.backgroundPosition = '0 ' + (st.ruleShift || 0) + 'px';
      // keep the ruling aligned with the page, not with the text box
    }
    pg.appendChild(txt);
    pg._txt = txt;
    return pg;
  }

  function wordNode(word, st, rnd, idx, flags) {
    var w = el('span', 'w' + (flags.strike ? ' strike' : ''));
    var drift = Math.sin(idx / 7.3 + flags.phase) * st.drift;
    var s = 1 + (rnd() - .5) * 2 * st.fs;
    w.style.transform = 'translateY(' + (drift + (rnd() - .5) * 2 * st.dy).toFixed(2) + 'px) rotate(' + ((rnd() - .5) * 2 * st.rot).toFixed(2) + 'deg)';
    w.style.fontSize = (s * 100).toFixed(1) + '%';
    w.style.letterSpacing = ((rnd() - .5) * 2 * st.ls).toFixed(3) + 'em';
    var press = 1 - rnd() * st.press;
    w.style.opacity = press.toFixed(2);
    if (flags.bold) w.style.textShadow = '0 0 .7px currentColor, .4px 0 0 currentColor';
    else if (!st.typed) w.style.textShadow = '0 0 .5px rgba(0,0,0,.25)';
    var chars = Array.from(word);
    if (st.lr > 0) {
      chars.forEach(function (c) {
        var i = el('i'); i.textContent = c;
        var sc = 1 + (rnd() - .5) * st.fs * 1.6;
        i.style.transform = 'translateY(' + ((rnd() - .5) * st.lr * .9).toFixed(2) + 'px) rotate(' + ((rnd() - .5) * st.lr * 2.2).toFixed(2) + 'deg) scale(' + sc.toFixed(3) + ',' + (1 + (rnd() - .5) * st.fs).toFixed(3) + ')';
        i.style.marginRight = ((rnd() - .5) * st.ls * 1.2).toFixed(3) + 'em';
        if (!st.typed) i.style.opacity = (1 - rnd() * st.press * .8).toFixed(2);
        if (st.typed && rnd() < .12) i.style.opacity = (.55 + rnd() * .3).toFixed(2);
        w.appendChild(i);
      });
    } else w.textContent = word;
    w.style.marginRight = (rnd() * .22 * (st.typed ? .3 : 1)).toFixed(2) + 'em';
    return w;
  }

  // text -> list of tokens {t:'w'|'par'|'br'}. ~~x~~ = crossed out, **x** = pressed harder.
  function tokenize(text) {
    var out = [], paras = String(text).replace(/\r/g, '').split(/\n\s*\n/);
    paras.forEach(function (p, pi) {
      if (pi) out.push({ t: 'par' });
      var strike = false, bold = false;
      p.split('\n').forEach(function (line, li) {
        if (li) out.push({ t: 'br' });
        var glued = false;                 // true when the previous piece ended without a space
        line.split(/(~~|\*\*)/).forEach(function (part) {
          if (part === '~~') { strike = !strike; return; }
          if (part === '**') { bold = !bold; return; }
          if (!part) return;
          var words = part.split(/\s+/).filter(Boolean), startsSp = /^\s/.test(part), endsSp = /\s$/.test(part);
          words.forEach(function (wd, k) {
            var last = out[out.length - 1];
            if (k === 0 && !startsSp && glued && last && last.t === 'w') last.w += wd;
            else out.push({ t: 'w', w: wd, strike: strike, bold: bold });
          });
          glued = words.length > 0 && !endsSp;
        });
      });
    });
    return out;
  }

  function overflow(pg) { var t = pg._txt; return t.scrollHeight > t.clientHeight + 1; }

  function renderSection(text, st, rnd, mk) {
    var toks = tokenize(text), idx = 0, phase = rnd() * 6;
    var pg = mk();
    var atTop = true, first = true, lastWord = null;
    function addSpace(t) { var s = document.createTextNode(' '); t.appendChild(s); return s; }
    var i = 0;
    while (i < toks.length) {
      var tk = toks[i], nodes = [], t = pg._txt;
      if (tk.t === 'par') {
        if (atTop) { i++; continue; }
        var gap = el('span', 'pbreak'); gap.style.height = Math.round(st.ruled ? st.lh : st.lh * .55) + 'px'; nodes.push(gap);
        first = true;
      } else if (tk.t === 'br') {
        if (atTop) { i++; continue; }
        nodes.push(document.createElement('br')); first = true;
      } else {
        var wn = wordNode(tk.w, st, rnd, idx++, { strike: tk.strike && st.strikes !== false, bold: tk.bold, phase: phase });
        if (first && st.indent && !atTop) wn.style.marginLeft = (st.indent * (.6 + rnd() * .8)).toFixed(1) + 'px';
        nodes.push(wn); nodes.push(document.createTextNode(' '));
        first = false;
      }
      nodes.forEach(function (n) { t.appendChild(n); });
      if (overflow(pg)) {
        nodes.forEach(function (n) { t.removeChild(n); });
        if (tk.t === 'w') idx--;
        pg = mk(); atTop = true; first = true; continue;   // retry token on the new page
      }
      if (tk.t === 'w') atTop = false;
      i++;
    }
  }

  function render(text, opt) {
    opt = opt || {};
    var st = STYLES[opt.style] || STYLES.laika;
    var seed = opt.seed != null && opt.seed !== '' ? (+opt.seed || hash(String(opt.seed))) : hash(String(text).slice(0, 200));
    var rnd = mulberry(seed);
    var holder = document.getElementById('stage') || (function () { var d = el('div'); d.id = 'stage'; d.style.cssText = 'position:absolute;left:-20000px;top:0;visibility:hidden'; document.body.appendChild(d); return d; })();
    holder.innerHTML = '';
    var sections = (opt.split === false) ? [text] : String(text).split(/\n\s*\*\s\*\s\*\s*\n/);
    sections.forEach(function (sec) {
      if (!sec.trim()) return;
      renderSection(sec, st, rnd, function () { var p = newPage(st, rnd); holder.appendChild(p); return p; });
    });
    pages = Array.prototype.slice.call(holder.children);
    return { pages: pages.length, style: opt.style, seed: seed };
  }

  function show(root) {
    root.innerHTML = '';
    pages.forEach(function (p) { root.appendChild(p); });
  }
  function print() { window.print(); }

  /* Embedding: <iframe src="letter.html?embed=1">; parent posts {hand:true, text, style, seed}. */
  window.addEventListener('message', function (ev) {
    if (ev.origin !== location.origin) return;
    var m = ev.data; if (!m || !m.hand) return;
    var fam = ['HMynerve','HDawning','HZeyada','HEduSA','HJustMe','HCaveat','HElite'];
    Promise.all(fam.map(function (f) { return document.fonts.load('20px ' + f, 'Abc'); })).then(function () {
      var info = render(m.text || '', { style: m.style, seed: m.seed });
      show(document.getElementById('preview'));
      parent.postMessage({ handDone: true, id: m.id, pages: info.pages, height: document.documentElement.scrollHeight }, location.origin);
    });
  });
  window.Hand = { STYLES: STYLES, render: render, show: show, print: print, ready: function () { return document.fonts.ready; } };
})();
