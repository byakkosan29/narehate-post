/* Staff Room: Handwritten letter tab. Talks to the maker inside the iframe. No server calls. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var KEY = 'narehate.letter.draft';
  var box = $('letter-text'), frame = $('letter-frame'), info = $('letter-info'), sel = $('letter-style');
  if (!box || !frame) return;
  try { box.value = localStorage.getItem(KEY) || ''; } catch (e) {}
  box.addEventListener('input', function () { try { localStorage.setItem(KEY, box.value); } catch (e) {} });
  var FAM = ['HMynerve', 'HDawning', 'HZeyada', 'HEduSA', 'HJustMe', 'HCaveat', 'HElite'];
  function api() { return frame.contentWindow && frame.contentWindow.Hand; }
  function say(t, bad) { info.textContent = t; info.style.color = bad ? '#e08a7a' : ''; }
  function fill() {
    var H = api(); if (!H) { setTimeout(fill, 300); return; }
    if (sel.options.length) return;
    Object.keys(H.STYLES).forEach(function (k) { var o = document.createElement('option'); o.value = k; o.textContent = H.STYLES[k].label; sel.appendChild(o); });
  }
  frame.addEventListener('load', fill); fill();
  function make() {
    var H = api(); if (!H) { say('The preview is still loading. Try again in a moment.', true); return Promise.resolve(false); }
    if (!box.value.trim()) { say('Paste a letter first.', true); return Promise.resolve(false); }
    var d = frame.contentDocument, ok = false;
    return Promise.all(FAM.map(function (f) { return d.fonts.load('20px ' + f, 'Abc'); })).then(function () { return d.fonts.ready; }).then(function () {
      try {
        var r = H.render(box.value, { style: sel.value, seed: ($('letter-seed').value || '').trim() });
        H.show(d.getElementById('preview'));
        ok = true; var dd = $('letter-input'); if (dd && matchMedia('(max-width: 900px)').matches) dd.open = false; say(r.pages + ' A5 page' + (r.pages > 1 ? 's' : '') + '. Seed ' + r.seed + ' (type it in the Seed box to get this exact look again).');
      } catch (e) { say('Could not make the letter: ' + e.message, true); }
    }).then(function () { return ok; });
  }
  $('letter-make').addEventListener('click', make);
  sel.addEventListener('change', function () { if (box.value.trim()) make(); });
  $('letter-sample').addEventListener('click', function () {
    fetch('./letter/sample.txt').then(function (r) { return r.text(); }).then(function (t) { box.value = t; box.dispatchEvent(new Event('input')); make(); });
  });
  $('letter-print').addEventListener('click', function () { make().then(function (ok) { if (ok) api().print(); }); });
})();
