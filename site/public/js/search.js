/* Search with Pagefind (static index, runs in the browser). */
(function () {
  'use strict';
  var form = document.querySelector('[data-search-form]'), input = document.getElementById('q');
  var status = document.querySelector('[data-search-status]'), list = document.querySelector('[data-search-results]');
  if (!form || !input) return;
  var q = new URLSearchParams(location.search).get('q') || '';
  input.value = q;
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  // Pagefind marks matches with <mark>; keep only that markup.
  var safeExcerpt = function (h) { return esc(h).replace(/&lt;mark&gt;/g, '<mark>').replace(/&lt;\/mark&gt;/g, '</mark>'); };
  var pf = null;
  function load() { return pf ? Promise.resolve(pf) : import('/pagefind/pagefind.js').then(function (m) { pf = m; return m; }); }
  function run(term) {
    if (!term.trim()) { status.textContent = 'Type a word or phrase to search.'; list.innerHTML = ''; return; }
    status.textContent = 'Searching…';
    load().then(function (p) { return p.search(term); }).then(function (r) {
      return Promise.all(r.results.slice(0, 20).map(function (x) { return x.data(); })).then(function (rows) {
        status.textContent = r.results.length ? r.results.length + ' result' + (r.results.length === 1 ? '' : 's') + ' for “' + term + '”' : 'No results for “' + term + '”. Try a shorter phrase, or browse Latest.';
        list.innerHTML = rows.map(function (d) {
          var url = /^\//.test(d.url) ? d.url : '#';
          return '<li><a class="hl hC" href="' + esc(url) + '">' + esc((d.meta && d.meta.title) || url) + '</a><p class="body-s">' + safeExcerpt(d.excerpt || '') + '</p></li>';
        }).join('');
      });
    }).catch(function () { status.textContent = 'Search is not available right now. Browse Latest or a section instead.'; });
  }
  form.addEventListener('submit', function (e) { e.preventDefault(); var t = input.value; history.replaceState(null, '', '/search/?q=' + encodeURIComponent(t)); run(t); });
  if (q) run(q);
})();
