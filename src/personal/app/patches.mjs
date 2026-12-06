// P3: the small, asserted patches the Personal build applies to its COPY of the site (never to the tracked Public files), plus the Personal-only
// script. A patch whose anchor is missing stops the build, so a change to the Public layout cannot silently drop a Personal control.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const PERSONAL_CSS = `.personal-page .saved-row{display:flex;flex-wrap:wrap;gap:12px;justify-content:space-between;align-items:flex-start;min-width:0}\n.personal-page .row{display:flex;flex-wrap:wrap;gap:12px}\n.personal-page .saved-row>*{min-width:0;max-width:100%}\n.personal-page input[type=url]{box-sizing:border-box;max-width:100%;min-width:0;width:100%}\n.personal-page{overflow-wrap:anywhere}\n`;
export const PERSONAL_JS = String.raw`/* Observable Personal controls. Saves go to this computer's own server, never to browser storage. */
(function () {
  var tokenMeta = document.querySelector('meta[name="obs-token"]'), token = tokenMeta ? tokenMeta.content : '';
  function api(path, body) { return fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-obs-token': token }, body: JSON.stringify(body || {}), credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.json(); }); }
  var saved = {};
  function paint() { document.querySelectorAll('[data-save]').forEach(function (b) { var on = !!saved[b.getAttribute('data-save')]; b.setAttribute('aria-pressed', on ? 'true' : 'false'); var l = b.querySelector('[data-save-label]'); if (l) l.textContent = on ? 'Saved' : 'Save'; }); document.querySelectorAll('[data-saved-count]').forEach(function (n) { n.textContent = String(Object.keys(saved).length); }); }
  fetch('/api/bookmarks', { cache: 'no-store', credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (j) { (j.bookmarks || []).forEach(function (b) { if (b.itemId) saved[b.itemId] = true; }); paint(); }).catch(function () {});
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-save]'); if (!b) return;
    e.preventDefault(); e.stopImmediatePropagation();
    var id = b.getAttribute('data-save'), on = !saved[id];
    api('/api/bookmark', { itemId: id, remove: !on }).then(function (j) { if (j && j.ok) { if (on) saved[id] = true; else delete saved[id]; paint(); } });
  }, true);
  var status = document.querySelector('[data-personal-status]');
  function refreshStatus() { fetch('/api/state', { cache: 'no-store', credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (s) { if (!status) return; status.textContent = s.refreshing ? 'Refreshing now' : (s.lastSuccessfulRefresh ? 'Last refreshed ' + new Date(s.lastSuccessfulRefresh).toLocaleString() : 'Not refreshed yet'); }).catch(function () {}); }
  document.addEventListener('click', function (e) { var r = e.target.closest && e.target.closest('[data-personal-refresh]'); if (!r) return; e.preventDefault(); if (status) status.textContent = 'Refreshing now'; api('/api/refresh', {}).then(function () { location.reload(); }); });
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-api]'); if (!b) return;
    e.preventDefault(); var body = {}; try { body = JSON.parse(b.getAttribute('data-body') || '{}'); } catch (x) {}
    api(b.getAttribute('data-api'), body).then(function () { location.reload(); });
  });
  document.addEventListener('submit', function (e) {
    var f = e.target.closest && e.target.closest('[data-custom-feed]'); if (!f) return;
    e.preventDefault(); api('/api/custom-feed', { url: f.url.value }).then(function () { location.reload(); });
  });
  if (/Updating/.test(document.title)) setTimeout(function () { location.reload(); }, 3000);
  refreshStatus();
})();
`;

// [file in the workspace, anchor that must occur exactly once, replacement]
export const PATCHES = [
  ['src/layouts/Base.astro', '<script is:inline src={`/js/site.js?v=${v}`} defer></script>', '<script is:inline src={`/js/site.js?v=${v}`} defer></script>\n<link rel="stylesheet" href="/css/personal.css">\n<script is:inline src="/js/personal.js" defer></script>'],
  ['src/components/Menu.astro', '<section aria-labelledby="mg-you">', `<section aria-labelledby="mg-personal"><h3 id="mg-personal" class="gh">Observable Personal</h3>
<ul class="mlist">
<li><a class="mrow" href="/live/"><span class="hl">Reading now</span><span class="meta">Sources that are read, not kept</span></a></li>
<li><a class="mrow" href="/bookmarks/"><span class="hl">Bookmarks</span></a></li>
<li><a class="mrow" href="/history/"><span class="hl">Reading history</span></a></li>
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
  for (const [f, text] of Object.entries(REPLACED_PAGES)) { if (!existsSync(join(dir, f))) throw new Error(`personal page to replace is missing: ${f}`); writeFileSync(join(dir, f), text); done.push(f); }
  mkdirSync(join(dir, 'public/css'), { recursive: true }); writeFileSync(join(dir, 'public/css/personal.css'), PERSONAL_CSS); done.push('public/css/personal.css');
  writeFileSync(join(dir, 'public/js/personal.js'), PERSONAL_JS); done.push('public/js/personal.js');
  return done;
}
