// Category labels and publisher attribution on Observable Personal, in a real browser with the real Astro and Pagefind build (CI only).
// Run with PERSONAL_BUILD=1 PERSONAL_BROWSER=1. Fictional content and a temporary preview home; every address outside this computer is answered by the
// test itself. It populates Saved, Reading history and Reading now, runs two real searches, checks what each page says, and keeps representative
// screenshots (desktop and phone, light and dark) in the report folder. It changes nothing the other browser tests rely on: it has its own home and server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { installNetworkGuard } from '../src/personal/app/guard.mjs';
import { initPreviewHome, loadStore, atomicWrite, rel, PREVIEW_PACK, PREVIEW_FEEDS } from '../src/personal/app/home.mjs';
import { previewTransport } from '../src/personal/app/feeds.mjs';
import { currentGeneration } from '../src/personal/app/build.mjs';
import { startServer } from '../src/personal/app/server.mjs';

const ON = process.env.PERSONAL_BUILD === '1' && process.env.PERSONAL_BROWSER === '1';
const NOW = Date.UTC(2026, 11, 5, 12, 0, 0);
const REPORT = process.env.PERSONAL_REPORT_DIR || mkdtempSync(join(tmpdir(), 'obs-p6-shots-'));
const NAV = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', 'sec-fetch-user': '?1', 'sec-fetch-site': 'none' };
const LOG = (process.env.LOG_SHOTS_IA || '').split('|').filter(Boolean);
const sleep = ms => new Promise(r => setTimeout(r, ms));

test('P6-B1 Saved, Search, Reading history and Reading now name the publisher and tell a story\'s own category from the source\'s subject, in both themes', { skip: !ON, timeout: 900_000 }, async () => {
  installNetworkGuard();
  const ctx = initPreviewHome(join(mkdtempSync(join(tmpdir(), 'obs-p6-shots-')), 'home'), { harness: true });
  const s = await startServer(ctx, { transport: previewTransport(JSON.parse(readFileSync(PREVIEW_PACK)), JSON.parse(readFileSync(PREVIEW_FEEDS)), NOW), now: () => NOW, autoStart: false, log: m => console.error('server:', m) });
  const shots = join(REPORT, 'category-shots'); mkdirSync(shots, { recursive: true });
  const failures = [], external = []; let browser = null;
  const editConfig = fn => { const c = JSON.parse(readFileSync(join(ctx.home, rel.config), 'utf8')); fn(id => c.sources.find(x => x.id === id)); atomicWrite(ctx, rel.config, c); };
  const mapsOf = () => JSON.parse(readFileSync(join(ctx.home, `build/maps/${currentGeneration(ctx).id}.json`), 'utf8'));
  const settle = async () => { await s.idle(); await s.idle(); await sleep(300); };
  try {
    // sources whose only reviewed section is a subject (their unclassified stories carry it as the source's own), and a reading-only source with a subject section
    // (a launch name: the build gives a single-section source's unclassified stories that section, as the source's own)
    editConfig(get => { get('sample-excerpt-friendly').sections = ['science-space']; get('sample-reading-only').sections = ['defence']; });
    await s.refresh(); await settle();
    const store = loadStore(ctx), basis = mapsOf().sectionBasis, sec = mapsOf().sectionOf;
    const mine = id => store.items.filter(i => i.source === id);
    const storyLevel = mine('sample-grouping-ok').find(i => /frigate/i.test(i.headline));
    const TAX = JSON.parse(readFileSync(new URL('../config/taxonomy.json', import.meta.url), 'utf8')), nameOf = id => (TAX.sections.find(x => x.id === id) || {}).name;
    const cfgNow = JSON.parse(readFileSync(join(ctx.home, rel.config), 'utf8')), pubName = id => cfgNow.sources.find(x => x.id === id).name;
    const mp = mapsOf(), isLead = i => mp.groupOf[i.id] && mp.leadOf[mp.groupOf[i.id]] === i.id;   // a story page exists for a group's lead, and that is the page search returns
    const sourceLevel = store.items.find(i => basis[i.id] === 'source' && isLead(i) && sec[i.id] && !['uk', 'world'].includes(sec[i.id]) && nameOf(sec[i.id]));
    const diag = JSON.stringify(store.items.map(i => [i.source, i.headline.slice(0, 40), sec[i.id], basis[i.id]]));
    const noLabel = mine('sample-local-keeper').find(i => /Treasury/.test(i.headline));
    assert.ok(storyLevel && basis[storyLevel.id] === 'story' && sec[storyLevel.id] === 'defence', 'a story the build classified itself as Defence');
    assert.ok(sourceLevel, `a story that carries a subject only as its source's own (${diag})`);
    const srcLabel = `${nameOf(sec[sourceLevel.id])} source`, srcPub = pubName(sourceLevel.source);
    // A story page (and so a search result that is a story) exists only for a group of two or more independent publishers, so a source-level label in search is covered by the
    // unit tests (test/search-results.test.mjs S6, S8 to S10) and the story-level one here; this browser test also searches a library page, which names no publisher and no source label.
    const word = 'solar';
    assert.ok(noLabel && basis[noLabel.id] === 'source' && sec[noLabel.id] === 'uk', 'a story whose only label would be the publisher\'s location (UK)');
    assert.ok(mapsOf().sectionOf[storyLevel.id], 'the map is read from the live generation');

    const pw = createRequire(join(ctx.home, 'build/site/package.json'))('playwright-core');
    const executablePath = process.env.CHROME_PATH || (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);
    browser = await pw.chromium.launch({ executablePath, channel: executablePath ? undefined : 'chrome', args: ['--no-sandbox'] });
    const newPage = async (view, scheme) => {
      const c = await browser.newContext({ viewport: view, colorScheme: scheme, reducedMotion: 'reduce' });
      await c.route(url => new URL(url).hostname !== '127.0.0.1', r => { external.push(r.request().url()); r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Publisher site (test stand-in)</title><p>Publisher page</p>' }); });
      return c.newPage();
    };
    const go = async (p, path) => { for (let i = 0; i < 4; i++) { try { await p.waitForLoadState('load'); const r = await p.goto(s.url + path, { waitUntil: 'load' }); await p.evaluate(() => document.fonts.ready); if (r) return r; } catch (e) { if (!/interrupted by another navigation|Execution context was destroyed|ERR_ABORTED/.test(String(e && e.message))) throw e; } await sleep(400); } throw new Error(`could not load ${path}`); };
    const text = async p => { for (let i = 0; ; i++) { try { await p.waitForLoadState('load'); return await p.evaluate(() => document.body.innerText); } catch (e) { if (i > 5) throw e; await sleep(300); } } };
    const api = await newPage({ width: 1440, height: 900 }, 'light');
    const post = (path, data) => api.request.post(s.url + path, { headers: { 'x-obs-token': s.token, 'content-type': 'application/json' }, data });
    for (const it of [storyLevel, sourceLevel, noLabel]) assert.equal((await post('/api/bookmark', { key: it.id, note: 'kept for later' })).status(), 200);
    for (const it of [storyLevel, sourceLevel, noLabel]) assert.equal((await api.request.get(`${s.url}/go/${it.id}`, { headers: NAV })).status(), 200, 'opening a story records it in Reading history');
    await s.idle();
    await s.refresh(); await settle();                       // the reading-only story is in memory for Reading now

    const check = async (tag, name, fn) => { try { await fn(); } catch (e) { failures.push(`${tag} ${name}: ${String(e && e.message || e).slice(0, 1800)}`); } };
    for (const [view, vp] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]]) for (const scheme of ['light', 'dark']) {
      const p = await newPage(vp, scheme), tag = `${view} ${scheme}`;
      try {
        const shot = async name => {
          const key = `cat-${name}-${view}-${scheme}`, f = join(shots, `${key}.jpg`); await p.screenshot({ path: f, type: 'jpeg', quality: 70, fullPage: false });
          if (LOG.some(x => key.startsWith(x))) { const b = readFileSync(f).toString('base64'); for (let o = 0, n = 0; o < b.length; o += 3000, n++) console.log(`SHOT ${key}.jpg ${n} ${b.slice(o, o + 3000)}`); console.log(`SHOTEND ${key}.jpg ${b.length}`); }   // only when the pull request carries the log-screenshots label
        };
        const over = async () => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        await check(tag, 'saved', async () => {
          await go(p, '/saved/'); const t = (await text(p)).toLowerCase();
          for (const n of ['Sample Grouping Ok', srcPub, 'Sample Local Keeper']) assert.ok(t.includes(n.toLowerCase()), `the publisher "${n}" is named (${t.slice(0, 700)})`);
          const kick = await p.evaluate(() => [...document.querySelectorAll('.kk-s')].map(e => e.innerText.replace(/\s+/g, ' ').trim()));
          assert.ok(kick.some(k => /^Defence · Sample Grouping Ok/i.test(k)), `story-level: "Defence" with no suffix (${JSON.stringify(kick)})`);
          assert.ok(kick.some(k => k.toLowerCase().startsWith(`${srcLabel} · ${srcPub}`.toLowerCase())), `source-level: "${srcLabel}" (${JSON.stringify(kick)})`);
          assert.ok(kick.some(k => /^Sample Local Keeper/i.test(k)), `publisher only, no UK from where the publisher is (${JSON.stringify(kick)})`);
          assert.ok(await over() <= 1, 'no sideways scrolling'); await shot('saved');
        });
        await check(tag, 'history', async () => {
          await go(p, '/history/'); const t = (await text(p)).toLowerCase();
          assert.ok(t.includes('sample grouping ok') && t.includes(srcLabel.toLowerCase()), `the source-level label on history (${t.slice(0, 700)})`); assert.ok(!/uk · sample local keeper/.test(t));
          assert.ok(await over() <= 1, 'no sideways scrolling'); await shot('history');
        });
        await check(tag, 'reading-now', async () => {
          await go(p, '/live/'); const t = (await text(p)).toLowerCase();
          assert.ok(/defence source/.test(t), `a reading-only story carries only the source's subject (${t.slice(0, 900)})`); assert.ok(/sample reading only/.test(t)); assert.ok(/read, not kept: gone when observable personal closes/.test(t), 'the reading-only status, said once for the page (U2)');
          assert.ok(await over() <= 1, 'no sideways scrolling'); await shot('reading-now');
        });
        for (const [name, q, expectKick, expectBy] of [['search-story', 'frigate', /Defence · Story/i, /Sources?: .*Sample Grouping Ok/i], ['search-library', word, /Library/i, /^$/]]) await check(tag, name, async () => {
          await go(p, `/search/?q=${q}`); await p.waitForSelector('[data-search-results] li', { timeout: 20000 });
          const rows = await p.evaluate(() => [...document.querySelectorAll('[data-search-results] li')].map(li => ({ kick: (li.querySelector('.kk-s') || {}).innerText || '', by: (li.querySelector('[data-by]') || {}).innerText || '', hl: (li.querySelector('a.hl') || {}).innerText || '' })));
          assert.ok(rows.some(r => expectKick.test(r.kick.replace(/\s+/g, ' ')) && expectBy.test(r.by)), `a "${q}" result with ${expectKick} and ${expectBy} (${JSON.stringify(rows)}; the source-level story is "${sourceLevel.headline}" from ${srcPub})`);
          assert.ok(rows.every(r => !/^(UK|World)\b/.test(r.kick) || r.kick.includes('Story')), 'no source-level UK or World');
          assert.ok(await over() <= 1, 'no sideways scrolling'); await shot(name);
        });
      } finally { await p.context().close(); }
    }
    await api.context().close();
  } finally { if (browser) await browser.close(); await s.close(); writeFileSync(join(REPORT, 'personal-category-shots.json'), JSON.stringify({ failures, external }, null, 1)); for (const f of failures) console.log('FAILED> ' + f.replace(/\n/g, ' | ')); }
  assert.deepEqual(failures, [], failures.join('\n'));
  assert.deepEqual(external, [], 'nothing was requested outside this computer');
});
