/* Search with Pagefind (static index, runs in the browser).
   Each page declares its own kind and section as Pagefind filters (data-pagefind-filter), so a result can say what it is and which section it
   belongs to without the page text being analysed again. The snippet is tidied here only so that it does not repeat the headline above it. */
(function (root) {
  'use strict';
  var OPEN = '', CLOSE = '';
  var KINDS = { story: 'Story', section: 'Section', briefing: 'Briefing', library: 'Library', history: 'History & Impact' };
  var TOKEN = /^[a-z0-9-]{1,12}$/;
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  // Pagefind marks matches with <mark>; keep only that markup.
  var safeExcerpt = function (h) { return esc(h).replace(/&lt;mark&gt;/g, '<mark>').replace(/&lt;\/mark&gt;/g, '</mark>'); };
  var rx = function (s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };

  // The excerpt with the headline taken out wherever it is repeated, so a result does not say the same thing twice. Returns the excerpt as text
  // with <mark> around matches, or '' when nothing worth showing is left. Only the headline itself is removed; no other wording is judged here.
  function tidy(html, title) {
    var s = String(html || '').replace(/<mark>/g, OPEN).replace(/<\/mark>/g, CLOSE).replace(/\s+/g, ' ').trim();   // any other markup is plain text here and is escaped on output
    var cut = /^…/.test(s);   // an excerpt that starts mid-sentence keeps saying so
    var t = String(title || '').replace(/\s+/g, ' ').trim();
    if (t.length > 3) {
      var between = '[\\uE000\\uE001]*';
      var inner = t.split('').map(function (ch) { return ch === ' ' ? '\\s+' : rx(ch); }).join(between);
      var re = new RegExp('[“"‘\']?' + between + inner + between + '[”"’\']?[\\s]*[.:;,\\-–—]?', 'gi');
      s = s.replace(re, ' ');
    }
    s = s.replace(/\s+/g, ' ').replace(/^[\s.:;,\-–—…]+/, '').replace(/\s+([.,;:])/g, '$1').trim();
    if (cut && s) s = '… ' + s;
    var depth = 0, out = '';
    for (var i = 0; i < s.length; i++) {   // marks stay balanced whatever was removed
      var c = s.charAt(i);
      if (c === OPEN) { if (!depth) out += '<mark>'; depth = 1; } else if (c === CLOSE) { if (depth) out += '</mark>'; depth = 0; } else out += c;
    }
    if (depth) out += '</mark>';
    out = out.replace(/<mark>\s*<\/mark>/g, '').replace(/\s+/g, ' ').trim();
    return out.replace(/<\/?mark>/g, '').split(/\s+/).filter(Boolean).length < 3 ? '' : out;
  }

  // "UK · Story": the section in its own colour, then what kind of page it is. A section or kind the page did not declare is simply left out.
  function kicker(filters, sections) {
    var f = filters || {}, kind = f.kind && f.kind[0], sec = f.section && f.section[0], s = sec && sections && sections[sec];
    var parts = [];
    // A section that is only the source's own subject (the story was not categorised on its own) says so: "Defence source", never "Defence".
    var name = s && s[0] && (f.secbasis && f.secbasis[0] === 'source' ? s[0] + ' source' : s[0]);
    if (name) parts.push(TOKEN.test(s[1] || '') ? '<span class="k-' + s[1] + '">' + esc(name) + '</span>' : esc(name));
    if (kind && KINDS[kind] && !(kind === 'section' && s)) parts.push(esc(KINDS[kind]));
    else if (kind === 'section' && s) parts.push('Section');
    return parts.join(' · ');
  }

  // The publishers a story page names, from its own `publisher` filters (source ids) and the page's id-to-name list. Always shown for a story, whether
  // or not any snippet is: the headline is the publishers' own, and a result never offers it without saying whose it is. Unknown ids are left out.
  function by(filters, publishers) {
    var ids = (filters && filters.publisher) || [], names = [];
    for (var i = 0; i < ids.length; i++) { var n = publishers && Object.prototype.hasOwnProperty.call(publishers, ids[i]) ? publishers[ids[i]] : null; if (n && names.indexOf(n) < 0) names.push(String(n)); }
    return names.length ? (names.length === 1 ? 'Source: ' : 'Sources: ') + names.join(', ') : '';
  }
  function row(d, sections, publishers) {
    var url = /^\//.test(d.url) ? d.url : '#', title = (d.meta && d.meta.title) || url, k = kicker(d.filters, sections), snip = tidy(d.excerpt || '', title), b = by(d.filters, publishers);
    return '<li>' + (k ? '<span class="kk-s c-ink3">' + k + '</span>' : '') + '<a class="hl hC" href="' + esc(url) + '">' + esc(title) + '</a>' + (b ? '<p class="meta-s" data-by>' + esc(b) + '</p>' : '') + (snip ? '<p class="body-s">' + safeExcerpt(snip) + '</p>' : '') + '</li>';
  }

  var api = { tidy: tidy, kicker: kicker, row: row, by: by, KINDS: KINDS };
  if (typeof module !== 'undefined' && module && module.exports) { module.exports = api; return; }

  var form = document.querySelector('[data-search-form]'), input = document.getElementById('q');
  var status = document.querySelector('[data-search-status]'), list = document.querySelector('[data-search-results]');
  if (!form || !input) return;
  var sections = {}; try { sections = JSON.parse(list.getAttribute('data-sections') || '{}'); } catch (e) { sections = {}; }
  var publishers = {}; try { publishers = JSON.parse(list.getAttribute('data-publishers') || '{}'); } catch (e) { publishers = {}; }
  var q = new URLSearchParams(location.search).get('q') || '';
  input.value = q;
  var pf = null;
  function load() { return pf ? Promise.resolve(pf) : import('/pagefind/pagefind.js').then(function (m) { pf = m; return m; }); }
  function run(term) {
    if (!term.trim()) { status.textContent = 'Type a word or phrase to search.'; list.innerHTML = ''; return; }
    status.textContent = 'Searching…';
    load().then(function (p) { return p.search(term); }).then(function (r) {
      return Promise.all(r.results.slice(0, 20).map(function (x) { return x.data(); })).then(function (rows) {
        status.textContent = r.results.length ? r.results.length + ' result' + (r.results.length === 1 ? '' : 's') + ' for “' + term + '”' : 'No results for “' + term + '”. Try a shorter phrase, or browse Latest.';
        list.innerHTML = rows.map(function (d) { return row(d, sections, publishers); }).join('');
      });
    }).catch(function () { status.textContent = 'Search is not available right now. Browse Latest or a section instead.'; });
  }
  form.addEventListener('submit', function (e) { e.preventDefault(); var t = input.value; history.replaceState(null, '', '/search/?q=' + encodeURIComponent(t)); run(t); });
  if (q) run(q);
})(this);
