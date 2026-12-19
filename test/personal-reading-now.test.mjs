// U2: reading-only stories on the home page and Reading now (approved design H2, decision D1), one renderer for both, in-place updates from a
// content signal, Save link, and the U2 interface corrections (Latest layout, Search and Menu, overlay focus, no "live feed"). Fictional data only.
// The real Astro build and a real browser are exercised in CI (personal-real-build.test.mjs); here the build steps are stand-ins that write the
// same markers the patched home page has, and everything else is the program's own code.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, cpSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { initPreviewHome, loadStore, atomicWrite, rel, PREVIEW_PACK, PREVIEW_FEEDS } from '../src/personal/app/home.mjs';
import { contentDigest } from '../src/personal/app/build.mjs';
import { previewTransport } from '../src/personal/app/feeds.mjs';
import { startServer } from '../src/personal/app/server.mjs';
import { installNetworkGuard } from '../src/personal/app/guard.mjs';
import { applyPatches, PERSONAL_JS } from '../src/personal/app/patches.mjs';
import { renderReadingNow, readingSignature, itemKey, slotHtml, SLOT_RE, LEAD_MAX, BAND_MAX, LABEL_SHORT, LABEL_PAGE } from '../src/personal/app/reading-now.mjs';

installNetworkGuard();
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NOW = Date.UTC(2026, 11, 5, 12, 0, 0);
const pack = () => JSON.parse(readFileSync(PREVIEW_PACK, 'utf8')), feeds = () => JSON.parse(readFileSync(PREVIEW_FEEDS, 'utf8'));
// The stand-in build writes the home page as the patched index.astro renders it: the "nothing kept" marker when no story is kept, otherwise the
// kept headlines and the "kept" marker. Its search index holds what Pagefind would index (kept wording only, as the real build does).
function fakeRunner() {
  return async (step, cwd) => {
    if (step === 'install') { mkdirSync(join(cwd, 'node_modules'), { recursive: true }); return; }
    const snap = JSON.parse(readFileSync(join(cwd, 'src/data/snapshot.json'), 'utf8')), kept = snap.items || [];
    if (step === 'astro') {
      const dist = join(cwd, 'dist'); mkdirSync(join(dist, 'latest'), { recursive: true });
      const main = kept.length ? `<article>${kept.map(i => `<h2>${i.title}</h2>`).join('')}</article><div data-obs-slot="reading-now" data-kept="yes"></div><section>Top stories</section>` : '<div class="ro-lead-wrap min0"><div data-obs-slot="reading-now" data-kept="no"></div></div>';
      writeFileSync(join(dist, 'index.html'), `<!doctype html><html><head><title>Observable Personal</title></head><body><main id="main" class="home">${main}</main></body></html>`);
      writeFileSync(join(dist, 'latest/index.html'), '<!doctype html><html><head><title>Latest</title></head><body><main>latest</main></body></html>');
      writeFileSync(join(dist, '404.html'), '<!doctype html><html><head><title>Not found</title></head><body><main><h1>Not found</h1></main></body></html>');
    } else if (step === 'pagefind') {
      const d = join(cwd, 'dist/pagefind/index'); mkdirSync(d, { recursive: true }); writeFileSync(join(cwd, 'dist/pagefind/pagefind.js'), 'x'); writeFileSync(join(d, 'en.pf_index'), kept.map(i => i.title).join('\n'));
    }
  };
}
async function boot(o = {}) {
  const ctx = o.ctx || initPreviewHome(join(mkdtempSync(join(tmpdir(), 'obs-ro-')), 'home'), { harness: true }), logs = [];
  const s = await startServer(ctx, { transport: previewTransport(pack(), feeds(), NOW), now: o.clock || (() => NOW), runner: fakeRunner(), autoStart: false, log: m => logs.push(String(m)) });
  return { ctx, s, logs };
}
const req = (s, { method = 'GET', path = '/', headers = {}, body } = {}) => new Promise((res, rej) => {
  const r = http.request({ host: '127.0.0.1', port: s.port, method, path, headers: { host: `127.0.0.1:${s.port}`, ...headers } }, m => { const c = []; m.on('data', d => c.push(d)); m.on('end', () => res({ status: m.statusCode, headers: m.headers, text: Buffer.concat(c).toString('utf8') })); });
  r.on('error', rej); if (body !== undefined) r.write(body); r.end();
});
const post = (s, path, obj) => req(s, { method: 'POST', path, headers: { 'content-type': 'application/json', 'x-obs-token': s.token }, body: JSON.stringify(obj || {}) });
const getJson = async (s, path) => JSON.parse((await req(s, { path })).text);
const settle = async s => { await s.idle(); await s.idle(); };
// Every file under the home, as bytes (generations, the stored shell, the search index, the store, logs): reading-only wording must be in none.
function everyFile(ctx) { const out = []; for (const e of readdirSync(ctx.home, { recursive: true, withFileTypes: true })) { if (!e.isFile()) continue; const f = join(e.parentPath ?? e.path, e.name); if (!f.includes('node_modules')) out.push([f, readFileSync(f).toString('latin1')]); } return out; }
const roTitles = s => s.session.transient.map(x => x.title);
async function onlyReadingOnly(s) { for (const id of ['sample-local-keeper', 'sample-excerpt-friendly', 'sample-categorise-only', 'sample-grouping-ok', 'sample-lapsed', 'sample-shared', 'sample-grouping-two', 'sample-aero-desk']) assert.equal((await post(s, '/api/subscribe', { sourceId: id, on: false })).status, 200, id); await settle(s); }
const view = (id, extra = {}) => ({ id, title: `Fictional headline ${id}`, url: `https://news.example.org/${id}`, excerpt: '', sourceName: 'Sample Reading Only', sectionHtml: '', attribution: 'Fictional attribution line', publishedAt: NOW - 3600_000, saved: false, ...extra });

test('RN-U2-1 the shared renderer: lead shows up to 8 with the first larger, band up to 4, page all; reading only is said in one label; wording is escaped', () => {
  const ten = Array.from({ length: 10 }, (_, i) => view(`s${i}`));
  const lead = renderReadingNow({ variant: 'lead', items: ten, now: NOW });
  assert.equal(lead.count, 10); assert.equal((lead.html.match(/data-ro-item/g) || []).length, LEAD_MAX); assert.equal((lead.html.match(/ro-big/g) || []).length, 1);
  assert.match(lead.html, /<h1 id="ro-h" class="ro-title">Read now<\/h1>/); assert.ok(lead.html.includes(LABEL_SHORT)); assert.match(lead.html, /See all 10 in Reading now/);
  assert.match(lead.html, /Your current sources allow reading, not keeping\./, 'with no source that may keep, the note says so');
  assert.match(renderReadingNow({ variant: 'lead', items: ten, now: NOW, canKeep: true }).html, /after a refresh of a source that allows keeping/, 'and never claims none can keep when one can');
  const band = renderReadingNow({ variant: 'band', items: ten, now: NOW });
  assert.equal((band.html.match(/data-ro-item/g) || []).length, BAND_MAX); assert.match(band.html, /<h2 id="ro-h" class="sech">Read now<\/h2>/); assert.match(band.html, /See all 10/);
  assert.equal(renderReadingNow({ variant: 'band', items: [], now: NOW }).html, '', 'beside kept stories an empty band is not shown');
  const page = renderReadingNow({ variant: 'page', items: ten, now: NOW });
  assert.equal((page.html.match(/data-ro-item/g) || []).length, 10); assert.ok(!page.html.includes('reading only'), 'no per-story reading-only mark (it is in the page label)');
  // The home front page (approved 17 December 2026): the full reviewed attribution once per story, in its details line with the time; a bookmark
  // icon whose label (Save link) is spoken, not shown.
  assert.equal((lead.html.match(/<p class="rf-meta"><span data-attribution>Fictional attribution line<\/span> · <time datetime="2026-12-05T11:00:00\.000Z">11:00<\/time><\/p>/g) || []).length, 3, 'lead: attribution and time once per story (lead and grid)');
  assert.equal((lead.html.match(/data-attribution/g) || []).length, LEAD_MAX, 'lead: once per story, never repeated');
  assert.match(lead.html, /<button type="button" class="ro-save rf-save" data-save-link="s0" aria-pressed="false"><svg[^>]*>[\s\S]*?<\/svg><span class="sr"><span data-save-label>Save link<\/span>: Fictional headline s0<\/span><\/button>/);
  for (const html of [band.html, page.html]) {
    assert.match(html, /<p class="credit ro-credit" data-attribution>Fictional attribution line<\/p>/, 'the reviewed attribution is a credit line');
    assert.match(html, /<p class="ro-meta">Sample Reading Only · <time datetime="2026-12-05T11:00:00\.000Z">11:00<\/time><\/p>/, 'source, then time, Europe/London');
    assert.match(html, /<button type="button" class="ro-save" data-save-link="s0" aria-pressed="false">/);
  }
  const evil = renderReadingNow({ variant: 'page', items: [view('x', { title: '<img src=x onerror=alert(1)>', sourceName: '"><b>', excerpt: '<script>1</script>' })], now: NOW }).html;
  assert.ok(!/<img|<script|"><b>/.test(evil), 'publisher wording is escaped');
  assert.match(renderReadingNow({ variant: 'lead', items: [], now: NOW, next: NOW + 1800_000 }).html, /Nothing to read yet[\s\S]*The next refresh is possible after 12:30[\s\S]*data-personal-refresh/);
  assert.ok(!/next refresh is possible/.test(renderReadingNow({ variant: 'lead', items: [], now: NOW, next: null }).html), 'no next time is invented');
  assert.throws(() => renderReadingNow({ variant: 'other', items: [], now: NOW }));
});

test('RN-U2-2 the content signal changes for a replacement, a rewording or a removal, not only when the count rises; Save does not change it', () => {
  const a = [view('a'), view('b')], base = readingSignature(a);
  assert.equal(readingSignature([view('a'), view('b')]), base, 'the same stories give the same signal');
  assert.notEqual(readingSignature([view('a'), view('c')]), base, 'a replacement at the same count');
  assert.notEqual(readingSignature([view('a'), view('b', { title: 'Reworded' })]), base, 'a rewording');
  assert.notEqual(readingSignature([view('a', { excerpt: 'now with an excerpt' }), view('b')]), base, 'an excerpt that becomes permitted');
  assert.notEqual(readingSignature([view('a')]), base, 'a removal or withdrawal');
  assert.equal(readingSignature([view('a', { saved: true }), view('b')]), base, 'saving a link is not a content change');
  const slot = slotHtml('lead', renderReadingNow({ variant: 'lead', items: a, now: NOW }));
  assert.match(slot, /^<div class="ro-slot ro-slot-lead" data-ro-slot="lead" data-ro-sig="r2-[0-9a-f]{16}"><p class="sr" role="status" data-ro-announce><\/p><div data-ro-body>/);
  assert.equal('<div data-obs-slot="reading-now" data-kept="no"></div> <div data-obs-slot="reading-now" data-kept="yes"></div>'.replace(SLOT_RE, (m, k) => k), 'no yes');
});

test('RN-U2-3 with only reading-only sources, a Refresh puts attributed stories on the home page as its lead, and "No stories to show yet" no longer appears', async () => {
  const { ctx, s } = await boot();
  try {
    await onlyReadingOnly(s); await s.refresh(); await settle(s);
    const titles = roTitles(s); assert.ok(titles.length > 0, 'reading-only stories are in memory');
    const home = await req(s, { path: '/' }); assert.equal(home.status, 200); assert.ok(home.headers['cache-control'].includes('no-store'));
    assert.ok(!home.text.includes('data-obs-slot'), 'the marker is always replaced'); assert.ok(!/No stories to show yet/.test(home.text));
    assert.match(home.text, /<div class="ro-slot ro-slot-lead" data-ro-slot="lead"/); assert.match(home.text, /<h1 id="ro-h" class="ro-title">Read now<\/h1>/);
    assert.ok(home.text.includes(titles[0].replace(/&/g, '&amp;').replace(/'/g, '&#39;')), 'a reading-only headline is on the home page');
    assert.match(home.text, /data-attribution>Fictional attribution line</); assert.match(home.text, /Your current sources allow reading, not keeping\./);
    assert.match(home.text, /href="\/go\/[^"]+"/, 'stories open through this program\'s link-out');
    const live = await req(s, { path: '/live/' }); assert.match(live.text, /<p class="ro-label ro-label-page">Read, not kept: gone when Observable Personal closes<\/p>/);
    assert.match(live.text, /<aside class="ro-side"[\s\S]*Freshness and sources[\s\S]*data-personal-refresh[\s\S]*<\/aside>/, 'the side panel: freshness, sources and Refresh');
    assert.match(live.text, /<ul class="ro-srcs"><li><span class="ro-src-n">Sample Reading Only<\/span>/, 'each subscribed source\'s state');
    assert.equal(live.text.split(LABEL_PAGE).length, 2, 'reading only is said once on the page');
  } finally { await s.close(); }
});

test('RN-U2-4 beside kept stories, Read now is a band of 4 above Top stories; the kept lead and stories are untouched', async () => {
  const { s } = await boot();
  try {
    await s.refresh(); await settle(s);
    const home = (await req(s, { path: '/' })).text, n = roTitles(s).length; assert.ok(n > 0);
    assert.match(home, /<div class="ro-slot ro-slot-band" data-ro-slot="band"/); assert.ok(home.indexOf('</article>') < home.indexOf('data-ro-slot="band"') && home.indexOf('data-ro-slot="band"') < home.indexOf('Top stories'), 'after the kept lead, above Top stories');
    assert.ok(!/<h1 id="ro-h"/.test(home), 'Read now is not the page heading when kept stories exist');
    assert.equal((home.match(/data-ro-item/g) || []).length, Math.min(n, BAND_MAX));
  } finally { await s.close(); }
});

test('RN-U2-5 GET /api/reading-now: one section from memory, the same signal as /api/state, never cached, loopback rules; a bad variant is refused', async () => {
  const { s } = await boot();
  try {
    await onlyReadingOnly(s); await s.refresh(); await settle(s);
    const st = await getJson(s, '/api/state'); assert.match(st.readingSig, /^r\d+-[0-9a-f]{16}$/); assert.equal(st.readingCount, roTitles(s).length); assert.ok(typeof st.kept === 'string');
    for (const v of ['lead', 'band', 'page']) {
      const r = await req(s, { path: `/api/reading-now?variant=${v}` }); assert.equal(r.status, 200); assert.ok(r.headers['cache-control'].includes('no-store'));
      const j = JSON.parse(r.text); assert.equal(j.sig, st.readingSig, v); assert.equal(j.count, st.readingCount); assert.match(j.words, /^\d+ stor(y|ies) to read$/);
    }
    assert.equal((await req(s, { path: '/api/reading-now?variant=other' })).status, 400);
    assert.equal((await req(s, { path: '/api/reading-now?variant=lead', headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
    assert.equal((await req(s, { path: '/api/reading-now?variant=lead', headers: { origin: 'https://elsewhere.example' } })).status, 403);
    assert.equal((await req(s, { path: '/api/reading-now?variant=lead', headers: { host: 'evil.example' } })).status, 421);
    assert.equal((await post(s, '/api/reading-now', {})).status, 404, 'it is read-only');
    // a replacement at the same count changes the signal (the script compares it, not the count)
    const before = (await getJson(s, '/api/state')).readingSig, x = s.session.transient[0], old = x.title; x.title = `${old} (updated)`;
    const after = await getJson(s, '/api/state'); assert.equal(after.readingCount, st.readingCount); assert.notEqual(after.readingSig, before); x.title = old;
  } finally { await s.close(); }
});

test('RN-U2-6 a withdrawal empties the section on the next request; shutting down ends it; nothing reading-only is in any file, the search index or a log', async () => {
  const { ctx, s, logs } = await boot();
  let titles;
  try {
    await onlyReadingOnly(s); await s.refresh(); await settle(s); titles = roTitles(s); assert.ok(titles.length > 0);
    for (const p of ['/', '/live/', '/api/reading-now?variant=lead', '/api/reading-now?variant=page', '/api/state', '/saved/']) await req(s, { path: p });
    const check = when => { for (const [f, text] of everyFile(ctx)) for (const t of titles) assert.ok(!text.includes(t), `${when}: reading-only wording is not in ${f}`); for (const l of logs) for (const t of titles) assert.ok(!l.includes(t), `${when}: nor in a log`); };
    check('after a Refresh and every page');
    assert.equal((await post(s, '/api/subscribe', { sourceId: 'sample-reading-only', on: false })).status, 200); await settle(s);
    const home = (await req(s, { path: '/' })).text; for (const t of titles) assert.ok(!home.includes(t.replace(/&/g, '&amp;')), 'gone from the home page at once');
    assert.match(home, /Nothing to read yet/); assert.equal((await getJson(s, '/api/reading-now?variant=page')).count, 0, 'and from the fragment');
    check('after the withdrawal');
  } finally { await s.close(); }
  check2(ctx, titles);
  const again = await boot({ ctx }); try { assert.equal((await getJson(again.s, '/api/reading-now?variant=lead')).count, 0, 'a restart has nothing in memory'); assert.match((await req(again.s, { path: '/' })).text, /Nothing to read yet|Updating/); } finally { await again.s.close(); }
  function check2(c, ts) { for (const [f, text] of everyFile(c)) for (const t of ts) assert.ok(!text.includes(t), `after shutdown: not in ${f}`); }
});

test('RN-U2-7 Save link keeps only the link and says "Saved" with aria-pressed; Saved shows this session\'s headline in memory only, the person\'s own label, and decision D4\'s wording otherwise; no headline is stored', async () => {
  const { ctx, s } = await boot();
  try {
    await onlyReadingOnly(s); await s.refresh(); await settle(s);
    const x = s.session.transient[0]; assert.equal((await post(s, '/api/bookmark', { key: x.id })).status, 200);
    const live = (await req(s, { path: '/live/' })).text; assert.match(live, new RegExp(`data-save-link="${x.id}" aria-pressed="true">[\\s\\S]*?<span data-save-label>Saved</span>`));
    // While the story is in this session: its headline titles the entry, said to be from this session only; the store holds only the link.
    let saved = (await req(s, { path: '/saved/' })).text;
    assert.match(saved, /data-link-only/); assert.ok(saved.includes(`<span data-ro-title="${(JSON.parse((await req(s, { path: '/api/state' })).text).readingKeys).find(k => saved.includes(`data-ro-title="${k}"`))}" data-neutral="Saved article link">${x.title.replace(/&/g, '&amp;')}</span></a>`), 'the session headline titles the entry, keyed so it is withdrawn with the story');
    assert.match(saved, /data-title-from="session" data-ro-title-note="[^"]+">Headline shown from this session only: it is not saved\./);
    assert.match(saved, /Only the link is saved\. Publisher wording is not retained\./);
    assert.match(saved, /<input id="saved-label-0" name="label" type="text" maxlength="120" autocomplete="off" value="">/, 'the label field is never filled from the headline');
    assert.match((await getJson(s, '/api/bookmarks')).saved[x.id].title, /^Saved article link \(/, 'the saved list on other pages never shows a session headline');
    assert.ok(!JSON.stringify(loadStore(ctx)).includes(x.title), 'nor in the store');
    // The person's own label: kept with the link, shown first; control characters and spacing tidied; 120 characters at most; empty removes it.
    assert.equal((await post(s, '/api/bookmark-label', { key: x.id, label: '  My  fictional\nlabel  ' })).status, 200);
    assert.equal(loadStore(ctx).bookmarks[0].label, 'My fictional label');
    saved = (await req(s, { path: '/saved/' })).text; assert.match(saved, />My fictional label<\/a>/); assert.match(saved, /data-title-from="label">Your label\./); assert.match(saved, /value="My fictional label"/);
    assert.equal((await post(s, '/api/bookmark', { key: x.id })).status, 200, 'saving again'); assert.equal(loadStore(ctx).bookmarks[0].label, 'My fictional label', 'keeps the label');
    assert.equal((await post(s, '/api/bookmark-label', { key: x.id, label: 'y'.repeat(300) })).status, 200); assert.equal(loadStore(ctx).bookmarks[0].label.length, 120);
    assert.equal((await post(s, '/api/bookmark-label', { key: 'no-such-key', label: 'x' })).status, 404);
    assert.equal((await post(s, '/api/bookmark-label', { key: x.id, label: 7 })).status, 400);
    assert.equal((await post(s, '/api/bookmark-label', { key: x.id, label: '' })).status, 200); assert.equal('label' in loadStore(ctx).bookmarks[0], false, 'empty removes it');
    assert.equal((await post(s, '/api/bookmark', { key: x.id, remove: true })).status, 200); assert.match((await req(s, { path: '/live/' })).text, new RegExp(`data-save-link="${x.id}" aria-pressed="false"`));
    // Saved again, then the session's story goes (unsubscribed): the entry falls back to the neutral title.
    assert.equal((await post(s, '/api/bookmark', { key: x.id })).status, 200);
    assert.equal((await post(s, '/api/subscribe', { sourceId: x.source, on: false })).status, 200); await settle(s);
    saved = (await req(s, { path: '/saved/' })).text; assert.match(saved, />Saved article link<\/a>/); assert.ok(!saved.includes(x.title), 'no headline once the story is gone');
  } finally { await s.close(); }
});

test('RN-U2-8 the Personal copy of the site: two home markers and no reading-only content in the build; Latest is one feed column; Search and Menu have different jobs; the Menu no longer hides the focused button; no "live feed"', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'obs-u2-site-')), 'site'); cpSync(join(ROOT, 'site'), dir, { recursive: true, filter: p => !/[\\/](node_modules|dist)([\\/]|$)/.test(p) });
  const before = { latest: readFileSync(join(ROOT, 'site/src/pages/latest/index.astro'), 'utf8'), js: readFileSync(join(ROOT, 'site/public/js/site.js'), 'utf8'), menu: readFileSync(join(ROOT, 'site/src/components/Menu.astro'), 'utf8') };
  applyPatches(dir);
  const rd = f => readFileSync(join(dir, f), 'utf8'), index = rd('src/pages/index.astro'), latest = rd('src/pages/latest/index.astro'), menu = rd('src/components/Menu.astro'), base = rd('src/layouts/Base.astro'), js = rd('public/js/site.js'), search = rd('src/pages/search/index.astro');
  assert.equal(index.split('<div data-obs-slot="reading-now" data-kept="no"></div>').length, 2); assert.equal(index.split('<div data-obs-slot="reading-now" data-kept="yes"></div>').length, 2);
  assert.ok(index.indexOf('data-kept="yes"') < index.indexOf('<section aria-labelledby="top-h"'), 'the band sits above Top stories'); assert.ok(!/No stories to show yet/.test(index));
  // finding 1: the grid has two children, the feed column and the aside
  const grid = latest.slice(latest.indexOf('<div class="grid g-84">') + '<div class="grid g-84">'.length, latest.lastIndexOf('</div>'));
  assert.match(grid.trim(), /^<div class="stack gap18 latest-main">[\s\S]*<Feed [\s\S]*<\/div>\s*<FeedAside \/>$/, 'the note, the feed and the button are one column; the aside is the other');
  assert.match(latest, /\{ids\.length \? <Feed groupIds=\{ids\} \/> : <div class="empty" data-latest-none>/, 'with nothing kept, one empty state instead of an empty feed and its filters');
  // finding 4
  for (const [f, t] of [['index', index], ['latest', latest], ['menu', menu]]) assert.ok(!/Live feed|as it arrives/.test(t), `${f}: no "live feed" wording`);
  assert.match(latest, /<span class="kk c-vert">Kept stories<\/span>/); assert.match(latest, /This page changes when you refresh\./); assert.match(index, /<span class="meta-s">Kept stories<\/span>/);
  // finding 2: Search is its own page from every entry; the Menu has no search box and is navigation and management
  assert.ok(!/data-menu-open="search"/.test(base), 'no Search control opens the Menu'); assert.ok(!/<form role="search"|menu-search/.test(menu), 'the Menu holds no search box');
  assert.match(menu, /<h3 id="mg-personal" class="gh">Your reader<\/h3>/); for (const h of ['/live/', '/subscriptions/', '/sources/', '/preferences/', '/history/']) assert.match(menu, new RegExp(`href="${h}"`));
  assert.match(search, /Search kept stories/); assert.match(search, /cannot be searched, because they are not kept/); assert.match(search, /autofocus/);
  // finding 3: focus moves into the dialog before the page behind is made inert; aria-hidden is not set while a button behind it has the focus
  const open = js.slice(js.indexOf('function openMenu'), js.indexOf('function closeMenu'));
  assert.ok(!/setAttribute\('aria-hidden', 'true'\)/.test(open)); assert.ok(open.indexOf('.focus({ preventScroll: true })') < open.indexOf('bg.inert = true'), 'focus first, then inert');
  // the Public files are untouched
  assert.equal(readFileSync(join(ROOT, 'site/src/pages/latest/index.astro'), 'utf8'), before.latest); assert.equal(readFileSync(join(ROOT, 'site/public/js/site.js'), 'utf8'), before.js); assert.equal(readFileSync(join(ROOT, 'site/src/components/Menu.astro'), 'utf8'), before.menu);
});

test('RN-U2-9 the page script: in-place updates from the signal (not a reload), Save link without a reload, a stopped program and a restored page say the stories are gone', () => {
  assert.doesNotThrow(() => new Function(PERSONAL_JS));
  assert.match(PERSONAL_JS, /\/api\/reading-now\?variant=/); assert.match(PERSONAL_JS, /getAttribute\('data-ro-sig'\) === sig/);
  assert.ok(!/location\.pathname === '\/live\/'[^;]*location\.reload/.test(PERSONAL_JS), 'Reading now is no longer reloaded when stories are handed over');
  assert.match(PERSONAL_JS, /s\.kept === KEPT/, 'after a Refresh the page reloads only if the kept stories changed');
  assert.match(PERSONAL_JS, /holding\(\) \|\| \(ae && body\.contains\(ae\)/, 'an update waits for an open question, Details, or the keyboard inside the section');
  assert.match(PERSONAL_JS, /pageshow[\s\S]*persisted/); assert.match(PERSONAL_JS, /endReading\(\)/); assert.match(PERSONAL_JS, /\[data-save-link\]/);
  assert.ok(!/localStorage\.setItem|sessionStorage|indexedDB/.test(PERSONAL_JS.replace(/proto\.setItem[^;]*;/g, '')), 'nothing is written to browser storage');
});

// ---- U2 corrections (review of PR #68). The browser behaviour for findings A and B is checked in RB-1 with the actual build and Chrome
// (reading-now-browser-support.mjs); these are the server's side of it. ----

test('RN-U2-10 (A, B) the state lists one key per story shown; a narrowing changes that story\'s key only; a withdrawal removes them; every answer names its session', async () => {
  const { s } = await boot();
  try {
    await onlyReadingOnly(s); await s.refresh(); await settle(s);
    const st = await getJson(s, '/api/state'); assert.equal(st.readingKeys.length, st.readingCount); assert.ok(st.readingKeys.every(k => /^k[0-9a-f]{16}$/.test(k)), 'keys are hashes: nothing of the wording');
    const home = (await req(s, { path: '/' })).text; assert.ok(home.includes(`<meta name="obs-instance" content="${st.instance}">`), 'a page knows the session that served it');
    for (const k of st.readingKeys.slice(0, LEAD_MAX)) assert.ok(home.includes(`data-ro-item="${k}"`), 'each story on the page carries its key');
    for (const v of ['lead', 'page', 'panel']) assert.equal((await getJson(s, `/api/reading-now?variant=${v}`)).instance, st.instance, `the ${v} answer names its session`);
    const page = await getJson(s, '/api/reading-now?variant=page'); assert.deepEqual(page.keys, st.readingKeys);
    // narrowing: an excerpt that stops being permitted changes that story's key, and no other
    const x = s.session.transient[0]; x.excerpt = 'Fictional excerpt'; const withExc = (await getJson(s, '/api/state')).readingKeys; x.excerpt = '';
    const without = (await getJson(s, '/api/state')).readingKeys; assert.notEqual(withExc[0], without[0]); assert.deepEqual(withExc.slice(1), without.slice(1));
    // a real withdrawal (the subscription is turned off): the server lists no key, so the page removes every story it shows
    assert.equal((await post(s, '/api/subscribe', { sourceId: 'sample-reading-only', on: false })).status, 200); await settle(s);
    assert.deepEqual((await getJson(s, '/api/state')).readingKeys, []);
  } finally { await s.close(); }
});

test('RN-U2-11 (C) Reading now\'s panel facts are served for an in-place update and follow the session: the next possible refresh, each source, the count', async () => {
  const { s } = await boot();
  try {
    await onlyReadingOnly(s); await s.refresh(); await settle(s);
    const a = await getJson(s, '/api/reading-now?variant=panel'); assert.match(a.html, /<h2 class="ro-side-h">Your sources<\/h2><ul class="ro-srcs"><li><span class="ro-src-n">Sample Reading Only<\/span>/); assert.match(a.html, /data-personal-status/);
    assert.ok(!/data-personal-refresh/.test(a.html), 'Refresh is outside the replaced part, so a pressed button keeps the focus');
    const live = (await req(s, { path: '/live/' })).text; assert.ok(live.includes(`<div data-ro-facts>${a.html}</div>`), 'the page and the update are the same facts');
    s.session.refreshInfo['sample-reading-only'] = { status: 'skipped', reason: 'minimum interval', nextAllowedAt: new Date(NOW + 47 * 60_000).toISOString() };
    const b = await getJson(s, '/api/reading-now?variant=panel'); assert.match(b.html, /Next possible after 12:47/); assert.equal(b.count, a.count, 'with the same stories');
  } finally { await s.close(); }
});

test('RN-U2-12 (C) the kept-content signal: a changed kept headline under the same id changes it; a rebuild with nothing changed keeps it, so a reading-only Refresh does not reload the page', async () => {
  // the pure digest first: what changes every build is ignored; what a page shows is not
  const snap = { generatedAt: 'a', buildId: 'b', collection: { at: 'c' }, items: [{ id: 'i1', title: 'One', excerpt: 'E' }], groups: [{ id: 'g1', score: 1.5 }], home: { top: ['g1', 'g2'] }, editions: [{ builtAt: 'x', window: { from: 'y', to: 'z' }, items: ['g1'] }] };
  const d = contentDigest(snap), alt = f => { const c = JSON.parse(JSON.stringify(snap)); f(c); return contentDigest(c); };
  assert.equal(alt(c => { c.generatedAt = 'later'; c.buildId = 'other'; c.collection.at = 'later'; c.groups[0].score = 1.4; c.editions[0].builtAt = 'later'; c.editions[0].window.to = 'later'; }), d, 'build times, ids and decaying scores are not content');
  for (const [what, f] of [['a headline', c => { c.items[0].title = 'One, reworded'; }], ['an excerpt', c => { c.items[0].excerpt = ''; }], ['the order', c => { c.home.top.reverse(); }], ['the briefing', c => { c.editions[0].items = []; }]]) assert.notEqual(alt(f), d, `${what} is content`);
  // then the running program: the same ids, a changed headline
  let t = NOW; const { ctx, s } = await boot({ clock: () => t });
  try {
    await s.refresh(); await settle(s); const k1 = (await getJson(s, '/api/state')).kept;
    t += 60_000; await s.rebuild(); await settle(s); const k2 = (await getJson(s, '/api/state')).kept;
    assert.equal(k2, k1, 'a rebuild a minute later with nothing changed keeps the signal (no reload after a reading-only Refresh)');
    const st = loadStore(ctx), ids = st.items.map(i => i.id); st.items[0].headline = `${st.items[0].headline} (changed by the publisher)`; atomicWrite(ctx, rel.store, st);
    await s.rebuild(); await settle(s); assert.deepEqual(loadStore(ctx).items.map(i => i.id), ids, 'the same ids');
    assert.notEqual((await getJson(s, '/api/state')).kept, k2, 'the changed headline changes the signal, so an open page reloads to show it');
  } finally { await s.close(); }
});
