// Category labels on Observable Personal's Saved stories, Reading history and Reading now, and the pure rules behind them (fictional data only).
// A label is what the current build assigned, else the source's reviewed section, else nothing; it is never stored with a bookmark or the history.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initPreviewHome, loadStore, loadUser, atomicWrite, rel, PREVIEW_PACK, PREVIEW_FEEDS } from '../src/personal/app/home.mjs';
import { previewTransport } from '../src/personal/app/feeds.mjs';
import { currentGeneration } from '../src/personal/app/build.mjs';
import { startServer } from '../src/personal/app/server.mjs';
import { installNetworkGuard } from '../src/personal/app/guard.mjs';
import { categoryFor, sectionMap, sectionIndex, reviewedSectionOf, kickerHtml, declaredSections } from '../src/personal/app/category.mjs';

installNetworkGuard();
const NOW = Date.UTC(2026, 11, 5, 12, 0, 0);
const pack = () => JSON.parse(readFileSync(PREVIEW_PACK, 'utf8')), feeds = () => JSON.parse(readFileSync(PREVIEW_FEEDS, 'utf8'));
const TAX = JSON.parse(readFileSync(new URL('../config/taxonomy.json', import.meta.url), 'utf8'));
// A stand-in for npm ci / astro / pagefind (the real build runs in CI): the rest of the build is the real code.
function fakeRunner() {
  return async (step, cwd) => {
    if (step === 'install') { mkdirSync(join(cwd, 'node_modules'), { recursive: true }); return; }
    if (step === 'astro') {
      const dist = join(cwd, 'dist'); mkdirSync(join(dist, 'latest'), { recursive: true });
      writeFileSync(join(dist, 'index.html'), '<!doctype html><html><head><title>Home</title></head><body><main>home</main></body></html>');
      writeFileSync(join(dist, '404.html'), '<!doctype html><html><head><title>Not found</title></head><body><main><h1>Not found</h1></main></body></html>');
    } else if (step === 'pagefind') {
      const d = join(cwd, 'dist/pagefind/index'); mkdirSync(d, { recursive: true }); writeFileSync(join(cwd, 'dist/pagefind/pagefind.js'), 'x'); writeFileSync(join(d, 'en.pf_index'), 'x');
    }
  };
}
async function boot(o = {}) {
  const ctx = o.ctx || initPreviewHome(join(mkdtempSync(join(tmpdir(), 'obs-cat-')), 'home'), { harness: true });
  const s = await startServer(ctx, { transport: o.transport || previewTransport(pack(), feeds(), NOW), now: o.clock || (() => NOW), runner: fakeRunner(), autoStart: false, log: () => {} });
  return { ctx, s };
}
const req = (s, { method = 'GET', path = '/', headers = {}, body } = {}) => new Promise((res, rej) => {
  const r = http.request({ host: '127.0.0.1', port: s.port, method, path, headers: { host: `127.0.0.1:${s.port}`, ...headers } }, m => { const c = []; m.on('data', d => c.push(d)); m.on('end', () => res({ status: m.statusCode, text: Buffer.concat(c).toString('utf8') })); });
  r.on('error', rej); if (body !== undefined) r.write(body); r.end();
});
const post = (s, path, obj) => req(s, { method: 'POST', path, headers: { 'content-type': 'application/json', 'x-obs-token': s.token }, body: JSON.stringify(obj || {}) });
const NAV = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', 'sec-fetch-user': '?1', 'sec-fetch-site': 'none' };
const settle = async s => { await s.idle(); await s.idle(); };
const editConfig = (ctx, fn) => { const cur = JSON.parse(readFileSync(join(ctx.home, rel.config), 'utf8')); fn(cur, id => cur.sources.find(x => x.id === id)); atomicWrite(ctx, rel.config, cur); };
const mapsOf = ctx => JSON.parse(readFileSync(join(ctx.home, `build/maps/${currentGeneration(ctx).id}.json`), 'utf8'));
const savedMeta = text => JSON.parse(text.match(/name="obs-saved" content="([^"]*)"/)[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
const UK = '<span class="k-ku">UK</span>';

test('P6-1 the pure rules: the build answers inside the build; the reviewed source section answers outside it; an undeclared source gets nothing', () => {
  const index = sectionIndex(TAX), one = { id: 'a', sections: ['defence'] }, general = { id: 'g', sections: ['uk', 'politics'] }, two = { id: 'b', sections: ['science', 'space'] }, none = { id: 'c' };
  assert.deepEqual(categoryFor({ keys: ['x'], source: one, maps: { sectionOf: { x: 'space' } }, taxonomy: TAX, index }), { id: 'space', name: 'Space', token: 'kp', basis: 'source' }, 'a map without a basis is read as source-level: a label is never called the story\'s own unless the build says so');
  assert.equal(categoryFor({ keys: ['x'], source: one, maps: { sectionOf: { x: 'space' }, sectionBasis: { x: 'story' } }, taxonomy: TAX, index }).basis, 'story', 'the build said it classified the story itself');
  assert.equal(categoryFor({ keys: ['x'], source: one, maps: { sectionOf: { x: 'space' }, sectionBasis: { x: 'source' } }, taxonomy: TAX, index }).basis, 'source');
  assert.equal(categoryFor({ keys: ['x'], source: general, maps: { sectionOf: { x: 'uk' }, sectionBasis: { x: 'source' } }, taxonomy: TAX, index }), null, 'a publisher\'s own location is not where its story happened: no source-level UK or World label, even inside the build');
  assert.equal(categoryFor({ keys: ['x'], source: one, maps: { sectionOf: { x: null } }, taxonomy: TAX, index }), null, 'the build said "no section": no label is invented for it');
  assert.equal(categoryFor({ keys: ['y'], source: one, maps: { sectionOf: { x: 'space' } }, taxonomy: TAX, index }).basis, 'source');
  assert.equal(categoryFor({ keys: ['y'], source: one, maps: null, taxonomy: TAX, index }).name, 'Defence');
  assert.equal(categoryFor({ keys: ['y'], source: general, maps: null, taxonomy: TAX, index }), null, 'UK and World are where an event happened, not where a publisher is: never a source-level label');
  assert.equal(categoryFor({ keys: ['x'], source: general, maps: { sectionOf: { x: 'uk' }, sectionBasis: { x: 'story' } }, taxonomy: TAX, index }).name, 'UK', 'a story the build itself classified as UK keeps that label');
  assert.equal(categoryFor({ keys: ['y'], source: none, maps: null, taxonomy: TAX, index }), null, 'no declared section: the shared World default is a default, not a classification');
  assert.equal(categoryFor({ keys: ['y'], source: two, maps: null, taxonomy: TAX, index, categorise: true }), null, 'two sections and categorising allowed: the story\'s own classification decides, and it is not here');
  assert.equal(categoryFor({ keys: ['y'], source: two, maps: null, taxonomy: TAX, index, categorise: false }).id, 'science', 'not categorised: the first reviewed section, as the build itself does');
  assert.equal(reviewedSectionOf({ sections: ['science-space'] }, TAX).id, 'science', 'a launch name reads through the taxonomy\'s launch defaults');
  assert.equal(reviewedSectionOf({ sections: ['not-a-section'] }, TAX), null);
  assert.deepEqual(declaredSections({ sections: ['uk', 3, ''] }), ['uk']);
});

test('P6-2 the build map records sections only for sources that declare reviewed ones, for items and for groups', () => {
  const snap = { items: [{ id: 'i1', src: 'a', sec: 'uk' }, { id: 'i2', src: 'a', sec: null }, { id: 'i3', src: 'n', sec: 'world' }, { id: 'i4', src: 'a', sec: 'uk' }], groups: [{ id: 'g1', items: ['i1', 'i4'], section: 'uk' }, { id: 'g2', items: ['i3'], section: 'world' }, { id: 'g3', items: ['i1', 'i3'], section: 'uk' }] };
  const m = sectionMap(snap, { a: { id: 'a', sections: ['uk'] }, n: { id: 'n' } });
  assert.deepEqual(m, { i1: 'uk', i2: null, i4: 'uk', g1: 'uk' });
});

test('P6-3 kickerHtml keeps the publisher, colours the section with its own token, escapes everything and refuses an odd token', () => {
  assert.equal(kickerHtml({ name: 'UK', token: 'ku' }, 'Sample Local Keeper', 'x'), `${UK} · Sample Local Keeper · x`);
  assert.equal(kickerHtml(null, 'Sample Local Keeper'), 'Sample Local Keeper');
  assert.equal(kickerHtml({ name: '<b>', token: 'ku' }, 's'), '<span class="k-ku">&lt;b&gt;</span> · s');
  assert.equal(kickerHtml({ name: 'X', token: '" onclick="x' }, 's'), 'X · s', 'a token that is not a plain class name is not placed in markup');
});

test('P6-4 Saved stories shows the category (story-level without a suffix, source-level marked as the source) and the publisher; the bookmark itself stores neither the category nor any wording it may not keep', async () => {
  const { ctx, s } = await boot();
  try {
    await s.refresh(); await settle(s);
    const frigate = loadStore(ctx).items.find(i => i.source === 'sample-grouping-ok' && /frigate/i.test(i.headline));
    assert.ok(frigate, 'the fictional frigate story is kept');
    assert.equal(mapsOf(ctx).sectionBasis[frigate.id], 'story', 'the build classified this story itself');
    assert.equal((await post(s, '/api/bookmark', { key: frigate.id, note: 'for later' })).status, 200);
    const keeper = loadStore(ctx).items.find(i => i.source === 'sample-local-keeper' && /Treasury/.test(i.headline));
    assert.ok(keeper, 'the fictional Treasury story is kept');
    assert.equal(mapsOf(ctx).sectionBasis[keeper.id], 'source', 'the build only had the source\'s own section for this one');
    assert.equal((await post(s, '/api/bookmark', { key: keeper.id, note: 'for later too' })).status, 200);
    const page = await req(s, { path: '/saved/' });
    assert.ok(page.text.includes('<span class="k-kd">Defence</span> · Sample Grouping Ok'), 'story-level: the category, then the publisher');
    assert.ok(!page.text.includes('Defence source'), 'a story-level label is not marked as the source\'s');
    assert.ok(page.text.includes(keeper.headline) && /for later/.test(page.text));
    assert.ok(page.text.includes('Sample Local Keeper') && !page.text.includes(`${UK} · Sample Local Keeper`), 'the publisher is shown; UK is not supplied from where the publisher is');
    for (const b of loadStore(ctx).bookmarks) assert.deepEqual(Object.keys(b).sort(), ['groupId', 'headline', 'itemId', 'note', 'source', 'tags', 'url', 'wordingExpiresAt'], 'no category or basis field was added to the bookmark');
    const meta = Object.values(savedMeta((await req(s, { path: '/' })).text)), by = n => meta.find(m => m.src === n);
    assert.equal(by('Sample Grouping Ok').cat, 'Defence'); assert.equal(by('Sample Grouping Ok').tok, 'kd'); assert.equal(by('Sample Grouping Ok').cb, 'story', 'the script list gets the section, its basis and the publisher separately');
    assert.equal(by('Sample Local Keeper').cat, ''); assert.equal(by('Sample Local Keeper').cb, '');
  } finally { await s.close(); }
});

test('P6-5 when wording expires the saved link stays usable; outside the build a label is the source\'s reviewed section, is never guessed for a categorised multi-section source, and is absent for an undeclared one', async () => {
  let t = NOW; const { ctx, s } = await boot({ clock: () => t });
  try {
    await s.refresh(); await settle(s);
    // sample-local-keeper may not categorise and its reviewed section is UK: the build uses it while the story is kept; once the story is out of the build nothing supplies UK
    const keeper = loadStore(ctx).items.find(i => i.source === 'sample-local-keeper');
    await post(s, '/api/bookmark', { key: keeper.id, note: 'kept' });
    t = NOW + 9 * 86400_000; await req(s, { path: '/api/state' }); await settle(s);
    const old = await req(s, { path: '/saved/' });
    assert.ok(!old.text.includes(keeper.headline), 'the wording is gone');
    assert.match(old.text, />Saved article link<\/a>/); assert.match(old.text, /<span class="code">sample-local-keeper\.example<\/span>/); assert.match(old.text, /Only the link is saved\. Publisher wording is not retained\./);
    assert.ok(/Sample Local Keeper/.test(old.text) && !/kk-s c-ink3"><span class="k-/.test(old.text), 'the publisher stays; UK is where an event happened, not where this publisher is, so the source-level fallback does not supply it');
    assert.equal((await req(s, { path: `/go/${keeper.id}`, headers: NAV })).status, 200, 'the link still opens');
  } finally { await s.close(); }
  t = NOW; const b = await boot({ clock: () => t });
  try {
    const { ctx, s } = b; await s.refresh(); await settle(s);
    // sample-grouping-ok may categorise and lists two sections: its stories are told apart by their own classification
    const frigate = loadStore(ctx).items.find(i => i.source === 'sample-grouping-ok' && /frigate/i.test(i.headline));
    assert.equal(mapsOf(ctx).sectionOf[frigate.id], 'defence'); await post(s, '/api/bookmark', { key: frigate.id });
    assert.ok((await req(s, { path: '/saved/' })).text.includes('<span class="k-kd">Defence</span> · Sample Grouping Ok'), 'in the build: the build\'s section');
    assert.equal((await post(s, '/api/delete-source', { sourceId: 'sample-grouping-ok' })).status, 200); await settle(s);
    const gone = (await req(s, { path: '/saved/' })).text;
    assert.ok(/Sample Grouping Ok/.test(gone) && !/kk-s c-ink3"><span class="k-/.test(gone), 'outside the build no label is guessed from the first of two sections; the publisher stays');
    editConfig(ctx, (c, get) => { get('sample-grouping-ok').sections = ['defence']; }); await req(s, { path: '/api/state' }); await settle(s);
    assert.ok((await req(s, { path: '/saved/' })).text.includes('<span class="k-kd">Defence source</span> · Sample Grouping Ok'), 'one reviewed section: that is the source-level category, and the page says it is the source\'s');
    editConfig(ctx, (c, get) => { delete get('sample-grouping-ok').sections; }); await req(s, { path: '/api/state' }); await settle(s);
    const none = (await req(s, { path: '/saved/' })).text;
    assert.ok(!/kk-s c-ink3"><span class="k-/.test(none) && /Sample Grouping Ok/.test(none), 'a source with no declared section shows no category at all, not the shared World default');
  } finally { await b.s.close(); }
});

test('P6-6 Reading history shows the category and the publisher, and a story that is no longer kept still has its publisher and time', async () => {
  const { ctx, s } = await boot();
  try {
    await s.refresh(); await settle(s);
    const frigate = loadStore(ctx).items.find(i => i.source === 'sample-grouping-ok' && /frigate/i.test(i.headline));
    const keeper = loadStore(ctx).items.find(i => i.source === 'sample-local-keeper');
    assert.equal((await req(s, { path: `/go/${frigate.id}`, headers: NAV })).status, 200);
    assert.equal((await req(s, { path: `/go/${keeper.id}`, headers: NAV })).status, 200);
    const h = (await req(s, { path: '/history/' })).text;
    assert.ok(h.includes('<span class="k-kd">Defence</span> · Sample Grouping Ok · '), 'story-level category, publisher, time');
    assert.ok(h.includes('Sample Local Keeper · ') && !h.includes(`${UK} · Sample Local Keeper`), 'publisher and time; no UK from the publisher\'s location');
    assert.deepEqual(Object.keys(loadUser(ctx).history[0]).sort(), ['at', 'id', 'source'], 'the history still records only identity, source and time');
  } finally { await s.close(); }
});

test('P6-7 Reading now shows a reviewed subject section for a reading-only story, labelled reading only, with nothing kept; never UK or World from the publisher', async () => {
  const { ctx, s } = await boot();
  try {
    await s.refresh(); await settle(s);
    assert.ok(!/<span class="k-/.test(((await req(s, { path: '/live/' })).text.match(/<li class="ro-item"[\s\S]*?<\/li>/) || [''])[0]), 'a reading-only source whose only reviewed section is World gets no label: that would be its location, not the story\'s');
    editConfig(ctx, (c, get) => { get('sample-reading-only').sections = ['defence']; });
    await req(s, { path: '/api/state' }); await settle(s); await s.refresh(); await settle(s);
    assert.ok(s.session.transient.some(x => x.source === 'sample-reading-only'), 'a reading-only story is in memory');
    const live = (await req(s, { path: '/live/' })).text;
    assert.ok(live.includes('<p class="ro-meta"><span class="k-kd">Defence source</span> · Sample Reading Only · '), 'the source\'s reviewed subject section marked as the source\'s, then the publisher');
    assert.equal(live.split('Read, not kept: gone when Observable Personal closes').length, 2, 'reading only is said once, in the section label'); assert.ok(!/<li class="ro-item"[\s\S]*?reading only[\s\S]*?<\/li>/.test(live), 'and not on each story');
    for (const e of readdirSync(ctx.home, { recursive: true, withFileTypes: true })) {
      if (!e.isFile()) continue; const f = join(e.parentPath ?? e.path, e.name); if (f.includes('node_modules')) continue;
      assert.ok(!readFileSync(f).toString('latin1').includes(s.session.transient.find(x => x.source === 'sample-reading-only').title), `reading-only wording is not in ${f}`);
    }
  } finally { await s.close(); }
});

test('P6-8 a source that no longer allows categorising stops supplying build sections; labels follow what the build now shows', async () => {
  const { ctx, s } = await boot();
  try {
    await s.refresh(); await settle(s);
    const grouping = loadStore(ctx).items.find(i => i.source === 'sample-grouping-ok' && /nuclear power/i.test(i.headline));
    assert.ok(grouping); assert.equal(mapsOf(ctx).sectionOf[grouping.id], 'science', 'categorised by the build while the purpose holds');
    await post(s, '/api/bookmark', { key: grouping.id });
    assert.match((await req(s, { path: '/saved/' })).text, /Science/);
    editConfig(ctx, (c, get) => { get('sample-grouping-ok').permissions.categorise = { ...get('sample-grouping-ok').permissions.categorise, withdrawnAt: '2026-12-05' }; });
    await req(s, { path: '/api/state' }); await settle(s);
    const after = await req(s, { path: '/saved/' });
    assert.ok(!/>Science</.test(after.text), 'the item-level category is gone with the permission');
    assert.ok(after.text.includes(grouping.headline) || />Saved article link</.test(after.text), 'the saved link is still listed');
    assert.equal((await req(s, { path: `/go/${grouping.id}`, headers: NAV })).status, 200);
  } finally { await s.close(); }
});
