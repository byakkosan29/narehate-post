/* Staff Room: Newspaper tab. Talks to the maker inside the iframe. No server calls. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var KEY = 'narehate.paper.draft';
  var mode = 'reading';
  var box = $('paper-json'), frame = $('paper-frame'), info = $('paper-info');
  if (!box || !frame) return;
  try { box.value = localStorage.getItem(KEY) || ''; } catch (e) {}
  box.addEventListener('input', function () { try { localStorage.setItem(KEY, box.value); } catch (e) {} });
  function api() { return frame.contentWindow && frame.contentWindow.Paper; }
  function say(t, bad) { info.textContent = t; info.style.color = bad ? '#e08a7a' : ''; }
  function make(m) {
    var P = api();
    if (!P) { say('The preview is still loading. Try again in a moment.', true); return Promise.resolve(false); }
    var data;
    try { data = JSON.parse(box.value); } catch (e) { say('This is not valid JSON: ' + e.message, true); return Promise.resolve(false); }
    mode = m || mode;
    var okay = false;
    var go = function () {
      try {
        var r = P.make(data, ($('paper-lang') || {}).value || undefined);
        P.show(frame.contentDocument.getElementById('preview'), mode, mode !== 'a4');
        okay = true; var dd = $('paper-input'); if (dd && matchMedia('(max-width: 900px)').matches) dd.open = false;
        say(r.pages + ' pages = ' + r.sheets + ' A4 sheet' + (r.sheets > 1 ? 's' : '') + ', text size ' + Math.round(r.scale * 100) + '%.' + (r.warnings.length ? ' ' + r.warnings.join(' ') : ''), r.warnings.length > 0);
      } catch (e) { say('Could not make the paper: ' + e.message, true); }
    };
    return frame.contentDocument.fonts.load('8pt Garamond').then(function () { return frame.contentDocument.fonts.ready; }).then(go).then(function () { return okay; });
  }
  $('paper-make').addEventListener('click', function () { make(); });
  $('paper-sample').addEventListener('click', function () {
    fetch('./paper/sample.json').then(function (r) { return r.text(); }).then(function (t) { box.value = t; box.dispatchEvent(new Event('input')); make(); });
  });
  $('paper-print-a4').addEventListener('click', function () { make('a4').then(function (ok) { if (ok) api().print('a4', false); }); });
  $('paper-print-a5').addEventListener('click', function () { make('reading').then(function (ok) { if (ok) api().print('reading', true); }); });
})();
