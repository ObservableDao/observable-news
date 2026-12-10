/* Observable: progressive enhancements ported from the R4 shell logic.
   Everything here is optional; every page reads and navigates without it.
   Nothing is sent anywhere: saved stories, topics and settings stay in this browser. */
(function () {
  'use strict';
  var d = document.documentElement;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var SYN = d.getAttribute('data-synthetic') === '1';
  var nowMs = function () { return SYN ? Date.parse(d.getAttribute('data-now')) : Date.now(); };

  // ---------- storage (light, per device; may be unavailable) ----------
  var store = {
    get: function (k, def) { try { var v = localStorage.getItem('obs.' + k); return v === null ? def : JSON.parse(v); } catch (e) { return def; } },
    set: function (k, v) { try { localStorage.setItem('obs.' + k, JSON.stringify(v)); } catch (e) { /* ignore */ } }
  };
  var live = document.createElement('div');
  live.className = 'sr'; live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite');
  document.body.appendChild(live);
  var say = function (m) { live.textContent = ''; setTimeout(function () { live.textContent = m; }, 30); };

  // ---------- theme and density ----------
  function applyPrefs() {
    var t = store.get('themeChoice', 'auto'), den = store.get('densityChoice', 'comfortable');
    d.classList.toggle('lt', t === 'light'); d.classList.toggle('dk', t === 'dark'); d.classList.toggle('cmp', den === 'compact');
    try { localStorage.setItem('obs.theme', t); localStorage.setItem('obs.density', den); } catch (e) { /* ignore */ }
    $$('[data-theme]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-theme') === t)); });
    $$('[data-density]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-density') === den)); });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-theme]'); if (b) { store.set('themeChoice', b.getAttribute('data-theme')); applyPrefs(); return; }
    b = e.target.closest('[data-density]'); if (b) { store.set('densityChoice', b.getAttribute('data-density')); applyPrefs(); }
  });
  applyPrefs();

  // ---------- saved stories ----------
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  function saved() { return store.get('saved', {}); }
  function renderSaved() {
    var s = saved(), ids = Object.keys(s).sort(function (a, b) { return (s[b].savedAt || 0) - (s[a].savedAt || 0); });
    $$('[data-saved-count]').forEach(function (n) { n.textContent = String(ids.length); });
    $$('.saved-count-wrap').forEach(function (n) { n.hidden = ids.length === 0; });
    $$('[data-saved-label]').forEach(function () { /* labels set per button below */ });
    $$('[data-save]').forEach(function (b) {
      var on = !!s[b.getAttribute('data-save')], t = b.getAttribute('data-title');
      b.setAttribute('aria-pressed', String(on));
      if (b.classList.contains('save-icon')) b.setAttribute('aria-label', (on ? 'Remove from saved: ' : 'Save for later: ') + t);
      var l = b.querySelector('[data-save-label]'); if (l) l.textContent = on ? 'Saved' : 'Save';
    });
    $$('[data-saved-none]').forEach(function (n) { n.hidden = ids.length > 0; });
    $$('[data-saved-list]').forEach(function (ul) {
      var full = ul.getAttribute('data-variant') === 'full';
      ul.innerHTML = ids.map(function (id) {
        var x = s[id], href = /^(\/|https?:)/.test(x.href) ? x.href : '#';
        if (!full) return '<li><a class="hl hD" href="' + esc(href) + '">' + esc(x.title) + '</a></li>';
        var nm = x.cat ? (x.cb === 'source' ? x.cat + ' source' : x.cat) : '', head = nm ? (/^[a-z0-9-]{1,12}$/.test(x.tok || '') ? '<span class="k-' + x.tok + '">' + esc(nm) + '</span>' : esc(nm)) : '';
        var kick = [head, x.src ? esc(x.src) : ''].filter(Boolean).join(' · ');
        return '<li class="saved-row"><div class="stack gap2"><span class="kk-s c-ink3">' + kick + '</span><a class="hl hD" href="' + esc(href) + '">' + esc(x.title) + '</a><span class="meta-s">' + esc(x.meta || '') + '</span></div>' +
          '<button type="button" class="save-icon" data-unsave="' + esc(id) + '" aria-label="Remove from saved: ' + esc(x.title) + '"><svg class="icon" aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"></path></svg></button></li>';
      }).join('');
    });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-save]');
    if (b) {
      var s = saved(), id = b.getAttribute('data-save');
      if (s[id]) { delete s[id]; say('Removed from saved stories'); }
      else { s[id] = { title: b.getAttribute('data-title'), href: b.getAttribute('data-href'), cat: b.getAttribute('data-cat'), tok: b.getAttribute('data-tok') || '', meta: b.getAttribute('data-meta'), savedAt: Date.now() }; say('Saved for later'); }
      store.set('saved', s); renderSaved(); return;
    }
    var u = e.target.closest('[data-unsave]');
    if (u) { var s2 = saved(); delete s2[u.getAttribute('data-unsave')]; store.set('saved', s2); renderSaved(); say('Removed from saved stories'); }
  });

  // ---------- followed topics ----------
  function followed() { return store.get('follow', []); }
  function renderFollow() {
    var f = followed();
    $$('[data-follow]').forEach(function (b) { b.setAttribute('aria-pressed', String(f.indexOf(b.getAttribute('data-follow')) >= 0)); });
    $$('[data-follow-none]').forEach(function (n) { n.hidden = f.length > 0; });
    $$('[data-follow-count]').forEach(function (n) { n.textContent = String(f.length); });
    var names = {}; $$('[data-follow]').forEach(function (b) { names[b.getAttribute('data-follow')] = b.getAttribute('data-name'); });
    $$('[data-follow-list]').forEach(function (ul) {
      ul.innerHTML = f.filter(function (id) { return names[id]; }).map(function (id) { return '<li><a class="hl" href="/' + esc(id) + '/">' + esc(names[id]) + '</a></li>'; }).join('');
    });
    $$('[data-feed]').forEach(applyFeed);
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-follow]'); if (!b) return;
    var f = followed(), id = b.getAttribute('data-follow'), i = f.indexOf(id);
    if (i >= 0) { f.splice(i, 1); say('Stopped following ' + b.getAttribute('data-name')); } else { f.push(id); say('Following ' + b.getAttribute('data-name')); }
    store.set('follow', f); renderFollow();
  });

  // ---------- feed filters, section and sort (Latest, sections, homepage column) ----------
  function applyFeed(feed) {
    var mode = feed.getAttribute('data-mode') || 'all', sec = feed.getAttribute('data-sec-filter') || '', more = feed.hasAttribute('data-more-open');
    var f = followed(), shown = 0, limit = feed.querySelector('.minifeed') ? 8 : Infinity;
    $$('[data-item]', feed).forEach(function (li) {
      var s = li.getAttribute('data-sec'), ok = (mode !== 'mine' || f.indexOf(s) >= 0) && (!sec || s === sec);
      if (li.hasAttribute('data-extra') && !more && mode === 'all' && !sec) ok = false;
      if (ok && shown >= limit) ok = false;
      li.hidden = !ok; if (ok) shown++;
    });
    $$('[data-feed-group]', feed).forEach(function (g) {
      var n = $$('[data-item]', g).filter(function (li) { return !li.hidden; }).length;
      g.hidden = n === 0; var c = $('[data-group-count]', g); if (c) c.textContent = n + (n === 1 ? ' story' : ' stories');
    });
    $$('[data-feed-empty]', feed).forEach(function (n) { n.hidden = shown > 0; });
    $$('[data-shown-count]', feed).forEach(function (n) { n.textContent = String(shown); });
    $$('[data-more]', feed).forEach(function (b) { b.hidden = more || mode !== 'all' || !!sec || !$$('[data-extra]', feed).length; });
    $$('[data-filter]', feed).forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-filter') === mode)); });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-filter]'), feed = b && b.closest('[data-feed]');
    if (feed) { feed.setAttribute('data-mode', b.getAttribute('data-filter')); applyFeed(feed); return; }
    b = e.target.closest('[data-more]'); feed = b && b.closest('[data-feed]');
    if (feed) { feed.setAttribute('data-more-open', ''); applyFeed(feed); return; }
    b = e.target.closest('[data-reset]'); feed = b && b.closest('[data-feed]');
    if (feed) { feed.setAttribute('data-mode', 'all'); feed.removeAttribute('data-sec-filter'); var sel = $('[data-section-filter]', feed); if (sel) sel.value = ''; applyFeed(feed); return; }
    b = e.target.closest('[data-sort]'); feed = b && b.closest('[data-feed]');
    if (feed) sortFeed(feed, b.getAttribute('data-sort'));
  });
  document.addEventListener('change', function (e) {
    var sel = e.target.closest('[data-section-filter]'), feed = sel && sel.closest('[data-feed]');
    if (feed) { if (sel.value) feed.setAttribute('data-sec-filter', sel.value); else feed.removeAttribute('data-sec-filter'); applyFeed(feed); }
  });
  function sortFeed(feed, how) {
    var target = $('[data-sorted]', feed); if (!target) return;
    $$('[data-sort]', feed).forEach(function (x) { x.setAttribute('aria-pressed', String(x.getAttribute('data-sort') === how)); });
    var items = $$('[data-item]', feed);
    if (how === 'sources') {
      items.forEach(function (li) { if (!li.__home) li.__home = { parent: li.parentNode, next: li.nextSibling }; });
      items.sort(function (a, b) { return (+b.getAttribute('data-srcs') - +a.getAttribute('data-srcs')) || (a.getAttribute('data-at') < b.getAttribute('data-at') ? 1 : -1); });
      var ol = $('ol', target); items.forEach(function (li) { ol.appendChild(li); });
      target.hidden = false; $$('[data-feed-group]', feed).forEach(function (g) { g.setAttribute('data-sorted-away', ''); });
      feed.setAttribute('data-more-open', '');
    } else {
      items.sort(function (a, b) { return a.getAttribute('data-at') < b.getAttribute('data-at') ? 1 : -1; });
      items.forEach(function (li) { if (li.__home) li.__home.parent.appendChild(li); });
      $$('[data-feed-group]', feed).forEach(function (g) { var ol = $('ol', g); $$('[data-item]', g).sort(function (a, b) { return a.getAttribute('data-at') < b.getAttribute('data-at') ? 1 : -1; }).forEach(function (li) { ol.appendChild(li); }); g.removeAttribute('data-sorted-away'); });
      target.hidden = true;
    }
    applyFeed(feed);
    var c = $('[data-sorted-count]', feed); if (c) c.textContent = $$('[data-item]', target).filter(function (li) { return !li.hidden; }).length + ' stories';
  }

  // ---------- times: "ago" text and the under-15-minutes colour ----------
  var TZ = 'Europe/London';
  var dayOf = function (ms) { return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms)); };
  function agoText(t, now) {
    var m = Math.floor((now - t) / 60000);
    if (m < 1) return 'Just now'; if (m < 60) return m + ' min ago';
    if (m < 1440 && dayOf(t) === dayOf(now)) return Math.floor(m / 60) + ' hr ago';
    var days = Math.round((Date.parse(dayOf(now)) - Date.parse(dayOf(t))) / 86400000);
    if (days === 1) return 'Yesterday';
    if (days < 7) return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'long' }).format(new Date(t));
    return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(t));
  }
  function tick() {
    var now = nowMs();
    $$('[data-ts]').forEach(function (el) {
      var t = Date.parse(el.getAttribute('data-ts'));
      if (el.getAttribute('data-fmt') === 'ago') el.textContent = agoText(t, now);
      if (el.hasAttribute('data-freshclass')) el.classList.toggle('fresh', now - t < 900000 && now >= t);
    });
  }
  tick(); if (!SYN) setInterval(tick, 60000);

  // ---------- Menu dialog (R4 behaviour) ----------
  var menu = $('[data-menu]'), panel = menu && $('#menu-panel', menu), bg = $('#obs-bg'), opener = null;
  function focusables() { return $$('a[href], button, input, select, [tabindex]:not([tabindex="-1"])', panel).filter(function (x) { return !x.disabled && x.offsetParent !== null; }); }
  function openMenu(from, what) {
    if (!menu) return;
    opener = from; menu.hidden = false; document.body.classList.add('menu-open');
    if (bg) { bg.inert = true; bg.setAttribute('aria-hidden', 'true'); }
    $$('[aria-controls="menu"]').forEach(function (b) { b.setAttribute('aria-expanded', 'true'); });
    var target = what === 'search' ? $('#menu-search') : what === 'news' ? $('#mg-news') : panel;
    setTimeout(function () { (target || panel).focus(); if (what === 'news') $('#mg-news').scrollIntoView({ block: 'start' }); }, 0);
  }
  function closeMenu() {
    if (!menu || menu.hidden) return;
    menu.hidden = true; document.body.classList.remove('menu-open');
    if (bg) { bg.inert = false; bg.removeAttribute('aria-hidden'); }
    $$('[aria-controls="menu"]').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
    if (location.hash === '#menu') history.replaceState(null, '', location.pathname + location.search);
    if (opener) opener.focus({ preventScroll: true });
  }
  document.addEventListener('click', function (e) {
    var o = e.target.closest('[data-menu-open]');
    if (o) { e.preventDefault(); openMenu(o, o.getAttribute('data-menu-open')); return; }
    if (menu && !menu.hidden) {
      if (e.target.closest('[data-menu-close]')) { e.preventDefault(); closeMenu(); return; }
      var a = e.target.closest('a[href]'); if (a && menu.contains(a)) closeMenu();
    }
  });
  document.addEventListener('keydown', function (e) {
    var t = e.target;
    if ((e.key === ' ' || e.key === 'Spacebar') && t.getAttribute && t.getAttribute('role') === 'button' && t.tagName === 'A') { e.preventDefault(); t.click(); return; }
    if (!menu || menu.hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); closeMenu(); return; }
    if (e.key !== 'Tab') return;
    var f = focusables(); if (!f.length) return;
    var first = f[0], last = f[f.length - 1], a = document.activeElement;
    if (e.shiftKey && (a === first || a === panel)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
  });
  if (location.hash === '#menu') { history.replaceState(null, '', location.pathname + location.search); }

  // ---------- The Bigger Picture: fixed on wide screens, accordion on phones ----------
  var phone = window.matchMedia('(max-width: 640px)');
  function bpMode() {
    $$('details[data-bp]').forEach(function (dt, i) { dt.open = phone.matches ? i % 5 === 0 : true; });
  }
  document.addEventListener('click', function (e) { var s = e.target.closest('details[data-bp] > summary'); if (s && !phone.matches) e.preventDefault(); });
  bpMode(); if (phone.addEventListener) phone.addEventListener('change', bpMode);

  // ---------- story page: copy link, comparison rows ----------
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-copy]');
    if (b) {
      var url = location.origin + location.pathname, lab = $('[data-copy-label]', b);
      var done = function () { if (lab) lab.textContent = 'Link copied'; say('Link copied'); };
      if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, function () { if (lab) lab.textContent = url; });
      return;
    }
    var c = e.target.closest('[data-cmp]');
    if (c) {
      var tbl = $('[data-cmp-table]'), note = $('[data-cmp-note]'), diff = c.getAttribute('data-cmp') === 'diff';
      $$('[data-cmp]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === c)); });
      if (tbl) tbl.classList.toggle('diffonly', diff);
      if (note) note.textContent = note.getAttribute(diff ? 'data-diff' : 'data-all');
    }
  });

  // ---------- notices: offline, delayed briefing, new stories ----------
  var off = $('[data-offline]');
  function net() { if (off) off.hidden = navigator.onLine !== false; }
  window.addEventListener('online', net); window.addEventListener('offline', net); net();
  var delay = $('[data-delay-notice]');
  if (delay && !SYN) {
    var p = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
    var ed = d.getAttribute('data-edition');
    if (p >= '07:15' && ed && ed !== dayOf(Date.now())) delay.hidden = false;
  }
  var banner = $('[data-new-banner]');
  if (banner && !SYN && window.fetch) {
    var build = d.getAttribute('data-build');
    setInterval(function () {
      if (document.hidden) return;
      fetch('/status.json', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { if (j && j.build && j.build !== build) banner.hidden = false; }).catch(function () {});
    }, 300000);
  }
  document.addEventListener('click', function (e) { if (e.target.closest('[data-reload]')) location.reload(); });

  // ---------- Explore: clear this device's data ----------
  document.addEventListener('click', function (e) {
    var a = e.target.closest('[data-clear]'); if (!a) return;
    var step = a.getAttribute('data-clear'), box = a.closest('[data-clear-box]');
    var show = function (n) { $$('[data-clear-step]', box).forEach(function (x) { x.hidden = x.getAttribute('data-clear-step') !== n; }); };
    if (step === 'ask') show('confirm');
    if (step === 'cancel') show('ask');
    if (step === 'yes') { store.set('saved', {}); store.set('follow', []); renderSaved(); renderFollow(); show('done'); say('Cleared saved stories and topics'); }
  });

  renderSaved(); renderFollow();
})();
