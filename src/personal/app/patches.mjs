// P3: the small, asserted patches the Personal build applies to its COPY of the site (never to the tracked Public files), plus the Personal-only
// script. A patch whose anchor is missing stops the build, so a change to the Public layout cannot silently drop a Personal control.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const PERSONAL_CSS = `.personal-page .saved-row{display:flex;flex-wrap:wrap;gap:12px;justify-content:space-between;align-items:flex-start;min-width:0}
.personal-page .row{display:flex;flex-wrap:wrap;gap:12px}
.personal-page .tap,.personal-page .toggle,.personal-page .btnk{min-height:44px;min-width:44px;padding:8px 14px;cursor:pointer}
.personal-page .saved-row a.hD{display:inline-block;padding:4px 0}
.personal-page .code{font-family:ui-monospace,Menlo,Consolas,monospace}
.personal-page .saved-row>*{min-width:0;max-width:100%}
.personal-page input[type=url]{box-sizing:border-box;max-width:100%;min-width:0;width:100%}
.personal-page{overflow-wrap:anywhere}
.pbar{background:var(--band);color:var(--ink);border-bottom:2px solid var(--ver);font-size:14px;line-height:1.4}
.pbar-in{display:flex;flex-wrap:wrap;align-items:center;gap:6px 16px;padding-top:8px;padding-bottom:8px}
.pbar-id{font-weight:700;letter-spacing:.02em}
.pbar-note{flex:1 1 260px;min-width:0}
.pbar-status{min-width:0}
.pbar-status[data-bad]{color:var(--red,#b3261e);font-weight:600}
.pbar-ctl{display:flex;flex-wrap:wrap;gap:4px 14px;align-items:center;font-weight:600}
.pbar-ctl a,.pbar-ctl button{display:inline-flex;align-items:center;min-height:32px;padding:2px 0}
.g-lead2:not(:has(>:nth-child(2))){grid-template-columns:1fr}
.g-lead2:not(:has(>:nth-child(2))) .lead-text{max-width:70ch}
`;
// Loaded in the head, BEFORE site.js. The Public site keeps saved stories in the browser's own storage (key obs.saved). Personal must not keep
// publisher wording there, so this shim answers that one key from the server (a meta tag at load, in-memory afterwards), turns every change into a
// request to this computer's server (ids only), and persists nothing. Every other key (theme, density) is untouched.
export const PERSONAL_JS = String.raw`/* Observable Personal controls. Saved stories live on this computer's own server, never in browser storage. */
(function () {
  var KEY = 'obs.saved';
  function meta(n) { var m = document.querySelector('meta[name="' + n + '"]'); return m ? m.getAttribute('content') : ''; }
  var token = meta('obs-token'), links = {}, state = {};
  try { state = JSON.parse(meta('obs-saved') || '{}') || {}; } catch (e) { state = {}; }
  try { links = JSON.parse(meta('obs-links') || '{}') || {}; } catch (e) { links = {}; }
  function api(path, body) { return fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-obs-token': token }, body: JSON.stringify(body || {}), credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.json(); }); }
  var proto = Storage.prototype, get = proto.getItem, set = proto.setItem, del = proto.removeItem;
  proto.getItem = function (k) { return k === KEY ? JSON.stringify(state) : get.call(this, k); };
  proto.removeItem = function (k) { if (k !== KEY) return del.call(this, k); sync({}); };
  proto.setItem = function (k, v) {
    if (k !== KEY) return set.call(this, k, v);
    var next = {}; try { next = JSON.parse(v) || {}; } catch (e) { return; }
    sync(next);
  };
  function sync(next) {
    Object.keys(state).forEach(function (id) { if (!next[id]) api('/api/bookmark', { key: id, remove: true }).catch(function () {}); });
    Object.keys(next).forEach(function (id) {
      if (state[id]) return;
      next[id].href = '/go/' + encodeURIComponent(id);
      api('/api/bookmark', { key: id }).then(function (j) { if (!j || !j.ok) { delete state[id]; document.dispatchEvent(new CustomEvent('personal-save-failed', { detail: id })); } }).catch(function () { delete state[id]; });
    });
    state = next;
  }
  document.addEventListener('DOMContentLoaded', function () {
    var statuses = [].slice.call(document.querySelectorAll('[data-personal-status]'));
    function show(t, bad) { statuses.forEach(function (n) { n.textContent = t; if (bad) n.setAttribute('data-bad', ''); else n.removeAttribute('data-bad'); }); }
    function refreshStatus() {
      fetch('/api/state', { cache: 'no-store', credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (s) {
        var bad = Object.keys(s.sources || {}).filter(function (k) { return s.sources[k] && s.sources[k].error; }).length;
        show(s.status + (s.building ? ' · rebuilding' : '') + (bad ? ' · ' + bad + (bad === 1 ? ' source needs' : ' sources need') + ' attention (see Sources)' : '') + (s.error ? ' · ' + s.error : ''), !!(bad || s.error));
      }).catch(function () { show('This program is not running', true); });
    }
    document.addEventListener('click', function (e) {
      var r = e.target.closest && e.target.closest('[data-personal-refresh]'); if (!r) return;
      e.preventDefault(); r.disabled = true; show('Refreshing now');
      api('/api/refresh', {}).then(function (j) { r.disabled = false; if (j && j.status === 'ok') location.reload(); else refreshStatus(); }).catch(function () { r.disabled = false; refreshStatus(); });
    });
    document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-api]'); if (!b) return;
      e.preventDefault(); var body = {}; try { body = JSON.parse(b.getAttribute('data-body') || '{}'); } catch (x) {}
      api(b.getAttribute('data-api'), body).then(function () { location.reload(); });
    });
    document.addEventListener('submit', function (e) {
      var f = e.target.closest && e.target.closest('[data-custom-feed]'); if (!f) return;
      e.preventDefault(); api('/api/custom-feed', { url: f.url.value }).then(function () { location.reload(); });
    });
    // A deliberate click on a kept story's link to the publisher records the read (ids only). Prefetch and scripts never reach this.
    function opened(e) {
      var a = e.target.closest && e.target.closest('a[href]'); if (!a) return;
      var id = links[a.href]; if (!id) return;
      fetch('/api/opened', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json', 'x-obs-token': token }, body: JSON.stringify({ key: id }), credentials: 'same-origin' }).catch(function () {});
    }
    document.addEventListener('click', opened); document.addEventListener('auxclick', opened);
    // A kept story whose publisher is a reserved, never-resolving name (.example and similar: the fictional preview) opens through this program, which says so
    // and records the read. Real publisher links are left exactly as they are.
    [].slice.call(document.querySelectorAll('a[href]')).forEach(function (a) {
      var id = links[a.href]; if (!id) return; var h; try { h = new URL(a.href).hostname; } catch (e) { return; }
      if (/\.(example|invalid|test)$/i.test(h)) a.setAttribute('href', '/go/' + encodeURIComponent(id));
    });
    if (/Updating/.test(document.title)) setTimeout(function () { location.reload(); }, 3000);
    refreshStatus(); setInterval(refreshStatus, 15000);
  });
})();
`;

export const BANNER = `---
// Observable Personal's notice, shown on every page of the fictional preview. Plain text, links and one button; no cookie, nothing sent anywhere.
---
<div class="pbar" role="region" aria-label="Observable Personal">
<div class="wrap pbar-in">
<strong class="pbar-id">Observable Personal</strong>
<span class="pbar-note">Fictional preview: every story here is invented. Nothing is collected from the internet and no publisher is involved.</span>
<span class="pbar-status meta" data-personal-status role="status">Not refreshed yet</span>
<span class="pbar-ctl"><button type="button" class="toggle" data-personal-refresh>Refresh</button><a class="hl" href="/preferences/">Your topics</a><a class="hl" href="/subscriptions/">Subscriptions</a><a class="hl" href="/sources/">Sources</a><a class="hl" href="/live/">Reading now</a></span>
</div>
</div>
`;
export const REPLACED_FILES = { 'src/components/DemoBanner.astro': BANNER };

// [file in the workspace, anchor that must occur exactly once, replacement]
export const PATCHES = [
  ['src/layouts/Base.astro', '<script is:inline src={`/js/prefs.js?v=${v}`}></script>', '<script is:inline src={`/js/prefs.js?v=${v}`}></script>\n<link rel="stylesheet" href="/css/personal.css">\n<script is:inline src="/js/personal.js"></script>'],
  ['src/pages/explore/index.astro', 'Topics, saved stories and settings are stored in this browser only. We do not build a profile of you, and nothing is sent to us.', 'Topics and display settings are stored in this browser. Saved stories are kept by Observable Personal on this computer, never in the browser, and nothing is sent anywhere.'],
  ['src/layouts/Base.astro', "{ name: 'Saved', href: '/explore/#saved', icon: 'saved' }", "{ name: 'Saved', href: '/saved/', icon: 'saved' }"],
  ['src/components/Menu.astro', '<a class="mrow bt msaved" href="/explore/#saved">', '<a class="mrow bt msaved" href="/saved/">'],
  ['src/pages/explore/index.astro', '<ul data-saved-list data-variant="full"></ul>', '<p class="body-s"><a class="hl" href="/saved/">Open all saved stories</a></p>'],
  // P4: the home-screen app is named for what it is. (The manifest, icons and iPhone meta tags come from the shared layout; there is no service worker.)
  ['src/layouts/Base.astro', '<meta name="apple-mobile-web-app-title" content="Observable">', '<meta name="apple-mobile-web-app-title" content="Observable Personal">'],
  ['public/manifest.webmanifest', '"name": "Observable",', '"name": "Observable Personal",'],
  ['public/manifest.webmanifest', '"short_name": "Observable",', '"short_name": "Personal",'],
  ['public/manifest.webmanifest', '"description": "The day\'s news from permitted sources, every story linked to the original reporting.",', '"description": "Your private reader on this computer: your sources, your saved stories and your topics.",'],
  ['src/components/Footer.astro', '<a class="hl" href="/contact/">Contact</a><a class="hl" href="/removal/">Removal requests</a>', ''],
  ['src/components/Footer.astro', "'Demonstration: every publisher, headline, excerpt and assessment on this site is fictional, and no real news is collected. '", "'Fictional preview: every publisher, headline, excerpt and assessment here is invented, and no real news is collected. '"],
  ['src/components/Edition.astro', 'This demonstration has no feed and no daily schedule. The editions shown are fictional examples, not a news service.', 'This preview has no daily schedule. The editions shown are fictional examples, not a news service.'],
  // P4: the briefing says which rule placed each story, and that it is shaped by the person's topics.
  ['src/components/Edition.astro', ' selected by fixed rules from permitted sources. The same for every reader.</p>', " selected by fixed rules from permitted sources.{ed.personal ? ' Shaped by the topics you set. Top stories and general news keep their place where eligible stories exist; the briefing says when they do not.' : ' The same for every reader.'} <a class=\"hl\" href=\"/preferences/\">Your topics</a></p>"],
  ['src/components/Edition.astro', '{isLatest && <div class="notice ink" role="status" data-delay-notice hidden>', '{ed.shortfalls && ed.shortfalls.length > 0 && <div class="notice ink" role="status" data-shortfalls><span class="msg"><Icon name="unclear" size={16} />{ed.shortfalls.map(x => x.text).join(\' \')}</span></div>}\n{isLatest && <div class="notice ink" role="status" data-delay-notice hidden>'],
  ['src/components/Edition.astro', '<Headline item={i} group={g} class="hB" tag="h2" id={`bh-${k + 1}`} />', '<Headline item={i} group={g} class="hB" tag="h2" id={`bh-${k + 1}`} />\n{e.why && <p class="meta-s why" data-why={e.why.rule}>{e.why.text}</p>}'],
  ['src/components/Menu.astro', '<section aria-labelledby="mg-you">', `<section aria-labelledby="mg-personal"><h3 id="mg-personal" class="gh">Observable Personal</h3>
<ul class="mlist">
<li><a class="mrow" href="/live/"><span class="hl">Reading now</span><span class="meta">Sources that are read, not kept</span></a></li>
<li><a class="mrow" href="/history/"><span class="hl">Reading history</span></a></li>
<li><a class="mrow" href="/preferences/"><span class="hl">Your topics</span><span class="meta">More or less of a topic in your briefing</span></a></li>
<li><a class="mrow" href="/subscriptions/"><span class="hl">Subscriptions</span></a></li>
<li><a class="mrow" href="/sources/"><span class="hl">Sources and health</span></a></li>
</ul>
<p class="meta-s mt8"><button type="button" class="toggle" data-personal-refresh>Refresh now</button> <span data-personal-status>Not refreshed yet</span></p>
</section>
<section aria-labelledby="mg-you">`],
];

// The Public demonstration's contact and removal pages read the Public deployment settings from outside the site folder. Personal has no
// public contact or removal route (it runs on this computer), so the workspace copy gets plain local pages in their place.
const LOCAL_PAGE = (title, dek, body) => `---
import ProsePage from '../../components/ProsePage.astro';
---
<ProsePage title="${title}" kicker="Observable Personal" dek="${dek}">
${body}
</ProsePage>
`;
export const REPLACED_PAGES = {
  'src/pages/contact/index.astro': LOCAL_PAGE('Contact', 'This copy runs on your own computer.', '<p>Observable Personal is a private reader on this computer. There is no public contact address and nothing is sent anywhere.</p>'),
  'src/pages/removal/index.astro': LOCAL_PAGE('Removal', 'Delete what is kept here.', '<p>Everything kept by Observable Personal is on this computer. Use <a href="/subscriptions/">Subscriptions</a> to delete a source\'s kept stories or all of them, and <a href="/history/">Reading history</a> to clear history.</p>'),
};

export function applyPatches(dir) {
  const done = [];
  for (const [file, anchor, replacement] of PATCHES) {
    const f = join(dir, file); const s = readFileSync(f, 'utf8');
    const n = s.split(anchor).length - 1;
    if (n !== 1) throw new Error(`personal patch anchor for ${file} occurs ${n} times (expected once)`);
    writeFileSync(f, s.replace(anchor, () => replacement)); done.push(file);
  }
  for (const [f, text] of Object.entries({ ...REPLACED_FILES, ...REPLACED_PAGES })) { if (!existsSync(join(dir, f))) throw new Error(`personal page to replace is missing: ${f}`); writeFileSync(join(dir, f), text); done.push(f); }
  mkdirSync(join(dir, 'public/css'), { recursive: true }); writeFileSync(join(dir, 'public/css/personal.css'), PERSONAL_CSS); done.push('public/css/personal.css');
  writeFileSync(join(dir, 'public/js/personal.js'), PERSONAL_JS); done.push('public/js/personal.js');
  return done;
}
