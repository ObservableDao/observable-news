// The real session with the ACTUAL Astro and Pagefind build and a real browser (CI only: PERSONAL_BUILD=1 PERSONAL_BROWSER=1). A temporary real-mode
// home (never the person's real home), a live-shaped configuration of one fictional reading-only source, and a local fictional publisher on loopback,
// reached through the approved run entry's own offline seam. Nothing reaches the internet.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { gunzipSync } from 'node:zlib';
import { initPersonalHome } from '../src/product/context.mjs';
import { openHome, atomicWrite, defaultUser, rel, PREVIEW_PACK, loadStore } from '../src/personal/app/home.mjs';
import { emptyStore } from '../src/personal/retention.mjs';
import { IDENTIFIER_RECORD } from '../src/personal/app/operator-id.mjs';
import { recordApproval, planHash } from '../src/personal/app/run-plan.mjs';
import { createTransportCore } from '../src/personal/app/real-transport.mjs';
import { __executeWithTransportFactory } from '../src/personal/app/real-run.mjs';
import { __startRealSessionForTests } from '../src/personal/app/real-session.mjs';
import { currentGeneration, generationDir } from '../src/personal/app/build.mjs';
import { rssOf } from '../src/personal/app/feeds.mjs';
import { installNetworkGuard } from '../src/personal/app/guard.mjs';

const ON = process.env.PERSONAL_BUILD === '1' && process.env.PERSONAL_BROWSER === '1';
const NOW = Date.now(), RO_ID = 'sample-reading-only', A = 'https://sample-reading-only.example/feed.xml';
const WORDS = ['Fictional reading-only headline one', 'Fictional reading-only headline two', 'Fictional description that is never kept'];
const NAV = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', 'sec-fetch-user': '?1', 'sec-fetch-site': 'none' };

test('RB-1 a temporary real-mode home with the ACTUAL build: empty store and library, Personal identity, Reading now with attribution, no wording kept anywhere, clean shutdown', { skip: !ON, timeout: 900_000 }, async () => {
  installNetworkGuard();
  const ctx = openHome(initPersonalHome(join(mkdtempSync(join(tmpdir(), 'obs-real-build-')), 'home'), { harness: true }));
  const c = JSON.parse(readFileSync(PREVIEW_PACK, 'utf8')); c.fictional = false; c.homeId = ctx.homeId; delete c.publicRecords;
  c.sources = c.sources.filter(s => s.id === RO_ID);
  for (const x of c.sources) { for (const k of ['fictional', 'items', 'case', 'sharedWithPublic', 'reusePublicEvidence']) delete x[k]; x.evidence = { termsArchive: { status: 'archived', sha256: 'a'.repeat(64), url: 'https://terms.example/x', retrievedAt: '2026-10-01' } }; x.scope.itemRestrictions = { mode: 'none-declared', basis: 'fictional review note' }; }
  const attribution = c.sources[0].scope.attribution[0];
  atomicWrite(ctx, rel.config, c); atomicWrite(ctx, rel.user, { ...defaultUser(), subscriptions: { [RO_ID]: true } }); atomicWrite(ctx, rel.store, emptyStore()); atomicWrite(ctx, rel.health, { sources: {}, lastSuccessfulRefresh: null });
  atomicWrite(ctx, IDENTIFIER_RECORD, { activatedAt: new Date(NOW - 3600_000).toISOString(), contactRouteMonitored: false });
  const plan = { version: 1, homeId: ctx.homeId, createdAt: new Date(NOW - 3600_000).toISOString(), expiresAt: new Date(NOW + 23 * 3600_000).toISOString(), sources: [{ sourceId: RO_ID, feedUrl: A, minIntervalMinutes: 30 }], limits: { maxBytes: 200_000, timeoutMs: 5000, maxRedirects: 0, maxRequests: 4, defaultBackoffMinutes: 15, globalMinSpacingMs: 0, originBatchMinutes: 30 } };
  const nonce = recordApproval(ctx, plan, { typedHash: planHash(plan), now: NOW, validForMinutes: 60 });

  const hits = [];
  const pub = http.createServer((q, s) => { hits.push(q.url); if (q.url === '/robots.txt') { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': 'application/rss+xml' }); s.end(rssOf({ id: RO_ID, name: 'x' }, [0, 1].map(i => ({ title: WORDS[i], link: `https://sample-reading-only.example/r${i}`, published: NOW - (i + 1) * 60_000, summary: WORDS[2] })))); });
  await new Promise(r => pub.listen(0, '127.0.0.1', r)); const port = pub.address().port;
  const connect = (url, { headers = {}, signal } = {}) => new Promise((ok, bad) => { const u = new URL(url); const q = http.request({ host: '127.0.0.1', port, path: u.pathname, headers: { ...headers, host: u.host }, agent: false, signal }, m => ok({ status: m.statusCode, headers: { get: k => m.headers[k.toLowerCase()] ?? null }, body: m })); q.on('error', bad); q.end(); });
  const logs = [];
  // Production defaults for everything but the run entry's offline seam: the ACTUAL builder and runner (Astro and Pagefind), no autoStart option.
  const s = await __startRealSessionForTests(ctx, { approved: { plan, nonce }, runEntry: (cx, a) => __executeWithTransportFactory(cx, { ...a, now: () => Date.now() }, args => createTransportCore({ ...args, fetchImpl: connect, sleep: async () => {} })), log: l => logs.push(String(l)) });
  let browser = null;
  const get = (path, headers = NAV) => new Promise((ok, bad) => http.get({ host: '127.0.0.1', port: s.port, path, headers: { host: `127.0.0.1:${s.port}`, ...headers } }, m => { let b = ''; m.on('data', d => b += d); m.on('end', () => ok({ status: m.statusCode, text: b, headers: m.headers })); }).on('error', bad));
  try {
    // 1. Opening: the actual build from the existing (empty) state, and no request.
    const t0 = Date.now(); while (!currentGeneration(ctx) && Date.now() - t0 < 600_000) await new Promise(r => setTimeout(r, 500));
    await s.idle(); assert.ok(currentGeneration(ctx), 'the actual Astro and Pagefind build produced a generation'); assert.deepEqual(hits, [], 'no request on opening');
    assert.equal(loadStore(ctx).items.length, 0, 'the retained store is empty');
    const home = await get('/'); assert.equal(home.status, 200);
    for (const fake of ['Fictional content only', 'Demonstration:', 'Fictional editorial example', 'Sample:']) assert.ok(!home.text.includes(fake), `no fictional or sample material presented as real content (${fake})`);
    assert.ok(/Observable/.test(home.text), 'the Observable identity');

    // 2. Refresh: the approved run, measured from the press to a readable Reading now.
    const pressed = Date.now();
    const r = await new Promise((ok, bad) => { const body = '{}'; const q = http.request({ host: '127.0.0.1', port: s.port, method: 'POST', path: '/api/refresh', headers: { host: `127.0.0.1:${s.port}`, origin: `http://127.0.0.1:${s.port}`, 'content-type': 'application/json', 'x-obs-token': s.token, 'content-length': body.length } }, m => { let b = ''; m.on('data', d => b += d); m.on('end', () => ok(JSON.parse(b))); }); q.on('error', bad); q.end(body); });
    assert.equal(r.status, 'ok'); await s.idle();
    const live = await get('/live/'); const readableMs = Date.now() - pressed;
    console.log(`RB-1 refresh-to-readable (fictional, loopback, includes the rebuild): ${readableMs} ms`);
    assert.ok(live.text.includes(WORDS[0]) && live.text.includes(WORDS[1]), 'Reading now shows the stories'); assert.ok(live.text.includes(`data-attribution>${attribution.replace(/&/g, '&amp;')}<`), 'with the source\'s reviewed attribution next to each story');
    assert.match(live.text, /<title>[^<]*Observable Personal<\/title>/, 'Personal identity'); assert.deepEqual(hits, ['/robots.txt', '/feed.xml']);
    const after = await get('/api/state', {}); const la = JSON.parse(after.text).lastAttempt; assert.equal(la.kind, 'ok'); assert.ok(Number.isInteger(la.readableAfterMs) && la.readableAfterMs >= 0, 'the session measures Refresh-to-readable'); console.log(`RB-1 session readableAfterMs: ${la.readableAfterMs}`);

    // 3. A real browser: the page works, and the browser keeps nothing.
    const pw = createRequire(join(ctx.home, 'build/site/package.json'))('playwright-core');
    const executablePath = process.env.CHROME_PATH || (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);
    browser = await pw.chromium.launch({ executablePath, channel: executablePath ? undefined : 'chrome', args: ['--no-sandbox'] });
    const bc = await browser.newContext(); const external = [];
    await bc.route(u => new URL(u).hostname !== '127.0.0.1', rt => { external.push(rt.request().url()); rt.abort(); });
    const page = await bc.newPage(); const errors = []; page.on('pageerror', e => errors.push(String(e)));
    await page.goto(s.url + '/', { waitUntil: 'load' });
    assert.ok((await page.evaluate(() => document.body.innerText)).includes(WORDS[0]), 'U2: the home page shows the reading-only stories in a real browser');
    await page.goto(s.url + '/live/', { waitUntil: 'load' });
    assert.ok((await page.evaluate(() => document.body.innerText)).includes(WORDS[0]), 'Reading now renders in a real browser');
    const storage = await page.evaluate(async () => ({ local: Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)])), session: sessionStorage.length, idb: indexedDB.databases ? (await indexedDB.databases()).length : 0, cookies: document.cookie, caches: typeof caches !== 'undefined' ? (await caches.keys()).length : 0 }));
    console.log(`RB-1 browser storage: ${JSON.stringify(storage)}`);
    assert.deepEqual({ ...storage, local: undefined }, { local: undefined, session: 0, idb: 0, cookies: '', caches: 0 }, 'no session storage, IndexedDB, cookies or caches');
    assert.ok(Object.keys(storage.local).every(k => ['obs.theme', 'obs.density'].includes(k)), 'local storage holds only the display preferences (theme, density)');
    assert.ok(!WORDS.some(w => JSON.stringify(storage).includes(w)), 'and no publisher wording anywhere in browser storage');
    assert.deepEqual(errors, []); assert.deepEqual(external, [], 'the page asked for nothing outside this computer');
    await bc.close();

    // 3b. U2 (design H2): the ACTUAL home page holds only the marker; the server puts Read now in it from memory, as the lead when nothing is kept.
    // Save link, an in-place update and the screenshots with their measurements are checked in this real browser.
    const idx = readFileSync(join(generationDir(ctx, currentGeneration(ctx).id), 'index.html'), 'utf8');
    assert.equal(idx.split('<div data-obs-slot="reading-now" data-kept="no"></div>').length, 2, 'the actual build placed the home page marker once, with nothing else in it');
    assert.ok(!WORDS.some(w => idx.includes(w)) && !/No stories to show yet/.test(idx), 'the built page holds no reading-only wording and no "No stories to show yet"');
    const homeHtml = (await get('/')).text; assert.match(homeHtml, /<h1 id="ro-h" class="ro-title">Read now<\/h1>/); assert.ok(homeHtml.includes(WORDS[0]) && !homeHtml.includes('data-obs-slot'), 'filled on the response');
    const uc = await browser.newContext({ viewport: { width: 1280, height: 900 } }); await uc.route(u => !String(u).startsWith(s.url), rt => rt.abort());
    const up = await uc.newPage(), navs = [], uerr = []; up.on('framenavigated', f => { if (f === up.mainFrame()) navs.push(f.url()); }); up.on('pageerror', e => uerr.push(String(e)));
    await up.goto(s.url + '/live/', { waitUntil: 'load' }); const n0 = navs.length;
    await up.locator('[data-save-link]').first().click();
    await up.waitForFunction(() => document.querySelector('[data-save-link]').getAttribute('aria-pressed') === 'true', null, { timeout: 10_000 });
    assert.match(await up.locator('[data-save-link]').first().innerText(), /Saved/); assert.equal(navs.length, n0, 'Save link does not reload the page');
    assert.equal(loadStore(ctx).bookmarks.length, 1, 'the link is in Saved on this computer'); assert.ok(!WORDS.some(w => JSON.stringify(loadStore(ctx)).includes(w)), 'without the headline');
    await up.goto(s.url + '/', { waitUntil: 'load' }); const n1 = navs.length, gone = s.session.transient.find(x => x.title === WORDS[1]); assert.ok(gone);
    s.session.transient = s.session.transient.filter(x => x !== gone);   // a story leaves memory, as on a replacement or a withdrawal
    await up.waitForFunction(w => !document.body.innerText.includes(w), WORDS[1], { timeout: 25_000 });
    assert.equal(navs.length, n1, 'the home page updated in place, without a reload'); assert.ok((await up.evaluate(() => document.body.innerText)).includes(WORDS[0]), 'the other story stays');
    assert.equal((await up.locator('[data-ro-announce]').first().textContent()).trim(), '1 story to read.', 'the new count is announced politely');
    s.session.transient.push(gone);
    if (process.env.PERSONAL_BROWSER === '1') {
      const { u2Shots } = await import('../scripts/personal-frame-shots.mjs');
      const u2 = await u2Shots({ browser, base: s.url, out: join(process.env.PERSONAL_REPORT_DIR || tmpdir(), 'frame'), label: `${process.env.FRAME_LABEL || 'after'}-reading-only`, log: l => console.log(l) });
      assert.deepEqual(u2.fail, [], 'U2 acceptance in the browser (personal-frame-shots.mjs u2Shots)');
      assert.ok(u2.rows.filter(r => r.path === '/saved/').every(r => r.linkOnly), 'Saved shows the link-only wording (decision D4)');
      assert.ok(u2.rows.filter(r => r.path === '/').every(r => r.slot === 'lead' && r.h1 === 'Read now'), 'Read now leads the home page at every width');
      assert.deepEqual(hits, ['/robots.txt', '/feed.xml'], 'opening every page and taking the screenshots made no publisher request');
    }

    // 4. Nothing of the reading-only wording is kept: files (store, run record, health, generated pages, the Pagefind index, decompressed), logs.
    await s.rebuild(); await s.idle();
    const files = []; (function walk(d) { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) { if (n !== 'node_modules') walk(p); } else files.push(p); } })(ctx.home);
    const holding = files.filter(p => { let b = readFileSync(p); try { if (/pf_fragment|pf_index|pf_meta/.test(p)) b = Buffer.concat([b, gunzipSync(b)]); } catch { /* not compressed */ } const t = b.toString('utf8'); return WORDS.some(w => t.includes(w)); });
    assert.deepEqual(holding, [], 'no file holds reading-only wording');
    assert.ok(!logs.join('\n').includes(WORDS[0]), 'no log line does');

    // 4a. The approved home front page ("refined A", 17 December 2026) in this actual build and a real browser, with screenshots: the full state
    // (three fictional publishers and a fictional pass-through lane with its pinned channel image), light and dark, desktop and phone; stories only;
    // lane only; nothing to read. Then a lane withdrawal while its Details is open on the home page. Fictional sources only; the configuration,
    // subscriptions and the stories in memory are put back afterwards.
    {
      const { frontScenario } = await import('./home-front-browser-support.mjs');
      await frontScenario({ browser, s, ctx, base: c, roId: RO_ID, log: l => console.log(l) });
    }
    // 4b. U2 corrections (review of PR #68, findings A to C), in this real browser and actual build (reading-now-browser-support.mjs): a withdrawal,
    // a narrowing and a removal while Details is open or the keyboard is in the section; an older answer after a removal; Back after a withdrawal;
    // the panel facts after an in-place update; an unusable answer; a restart; and an answer that arrives after the program stopped.
    assert.deepEqual(uerr, [], 'no script error on these pages'); await uc.close();
    const { readingBrowserChecks } = await import('./reading-now-browser-support.mjs');
    const checks = await readingBrowserChecks({ browser, base: s.url, session: s.session, sourceId: RO_ID, stop: () => s.close(), log: l => console.log(l) });
    assert.equal(checks.length, 9, 'every check ran');
  } finally {
    if (browser) await browser.close();
    await s.close(); pub.close();
  }
  // 5. Shutdown: the server is gone.
  await assert.rejects(new Promise((ok, bad) => http.get({ host: '127.0.0.1', port: s.port, path: '/' }, ok).on('error', bad)), 'the session has shut down');
});

test('RB-2 the command line\'s start, with production defaults and the actual build: opening makes no request and spends no approval; stop closes it', { skip: !ON, timeout: 900_000 }, async () => {
  installNetworkGuard();
  const { main } = await import('../src/personal/app/cli-real.mjs');
  const { writeFileSync } = await import('node:fs');
  const dir = mkdtempSync(join(tmpdir(), 'obs-real-cli-')), home = join(dir, 'personal'), quiet = { env: {}, out: () => {}, harness: true };
  await main(['init', '--home', home], quiet);
  const c = JSON.parse(readFileSync(PREVIEW_PACK, 'utf8')); c.fictional = false; delete c.publicRecords; c.sources = c.sources.filter(s => s.id === RO_ID);
  for (const x of c.sources) { for (const k of ['fictional', 'items', 'case', 'sharedWithPublic', 'reusePublicEvidence']) delete x[k]; x.evidence = { termsArchive: { status: 'archived', sha256: 'a'.repeat(64), url: 'https://terms.example/x', retrievedAt: '2026-10-01' } }; x.scope.itemRestrictions = { mode: 'none-declared', basis: 'fictional review note' }; x.scope.minRefreshMinutes = 60; }
  const file = join(dir, 'proposal.json'); writeFileSync(file, JSON.stringify({ kind: 'proposed-inactive-real-configuration', configuration: c, firstRunPlan: { version: 1, homeId: 'x', createdAt: 'x', expiresAt: 'x', sources: [{ sourceId: RO_ID, feedUrl: A, minIntervalMinutes: 60 }], limits: { maxBytes: 2097152, timeoutMs: 20000, maxRedirects: 0, maxRequests: 2, defaultBackoffMinutes: 60, globalMinSpacingMs: 2000, originBatchMinutes: 60 } } }));
  await main(['configure', '--home', home, '--file', file], quiet); await main(['identify', '--home', home, '--contact-route-monitored', 'no'], quiet);
  const p = await main(['plan', '--home', home, '--file', file], quiet); await main(['approve', '--home', home, '--hash', p.hash], quiet);
  const ctx = openHome(home);
  let session = null, down = null;
  await main(['start', '--trial', '--home', home, '--port', '0'], { ...quiet, onSession: (s, d) => { session = s; down = d; } });
  try {
    const t0 = Date.now(); while (!currentGeneration(ctx) && Date.now() - t0 < 600_000) await new Promise(r => setTimeout(r, 500));
    await session.idle(); assert.ok(currentGeneration(ctx), 'the actual build ran on opening');
    const st = await main(['status', '--home', home], quiet); assert.equal(st.approval, 'approved and unused', 'opening spent nothing'); assert.equal(st.lastSuccessfulRefresh, null);
    const state = await new Promise((ok, bad) => http.get({ host: '127.0.0.1', port: session.port, path: '/api/state', headers: { host: `127.0.0.1:${session.port}` } }, m => { let b = ''; m.on('data', d => b += d); m.on('end', () => ok(JSON.parse(b))); }).on('error', bad));
    assert.equal(state.lastAttempt, null, 'no attempt was made');
  } finally { if (down) await down(); }
  await assert.rejects(new Promise((ok, bad) => http.get({ host: '127.0.0.1', port: session.port, path: '/' }, ok).on('error', bad)), 'closed');
});

// Review of PR #65 (12 December 2026), finding F: the everyday (standing) Refresh with the ACTUAL Astro and Pagefind build and a real browser.
// Fictional sources only, on an in-process fictional network in real time (standing-refresh-support.mjs): nothing is requested from anyone. The kept
// source uses the IANA-reserved documentation domain example.org, because a real snapshot refuses .example links by design.
test('RB-3 standing Refresh with the ACTUAL build and a real browser: Reading now updates in the browser origin by origin; the kept story is committed, then readable through the final build (which a build already running does not replace) in the pages and the search index; reading-only and withdrawn material is never kept', { skip: !ON, timeout: 900_000 }, async () => {
  installNetworkGuard();
  const { standingHome, source, fictionalNetwork } = await import('./standing-refresh-support.mjs');
  const { __runStandingForTests } = await import('../src/personal/app/real-run.mjs');
  const { updateFetchState } = await import('../src/personal/app/fetch-state.mjs');
  const { performance } = await import('node:perf_hooks');
  const KEPT = 'Fictional story from news.example.org', READ = 'Fictional story from wire.example', GONE = 'Fictional story from gone.example';
  const h = await standingHome([source('reader', { host: 'wire.example' }), source('keeper', { host: 'news.example.org', retained: true }), source('dropped', { host: 'gone.example' })]);
  const ctx = h.ctx;
  // Collection order (least recently attempted origin first): reader, then keeper, then dropped.
  updateFetchState(ctx, st => { st.sources.reader.lastRequestAt -= 2 * 3600_000; st.sources.keeper.lastRequestAt -= 3600_000; });
  const net = fictionalNetwork(url => (url === 'https://news.example.org/feed.xml' ? { latencyMs: 6000 } : url === 'https://gone.example/feed.xml' ? { stall: true } : {}));
  const logs = [];
  const s = await __startRealSessionForTests(ctx, { standingEntry: (x, { pressedAt, ...o }) => __runStandingForTests(x, { ...o, mono: () => performance.now(), pressedAtMono: pressedAt, transportFactory: net.factory }), log: l => logs.push(String(l)) });
  const get = (path, headers = NAV) => new Promise((ok, bad) => http.get({ host: '127.0.0.1', port: s.port, path, headers: { host: `127.0.0.1:${s.port}`, ...headers } }, m => { let b = ''; m.on('data', d => b += d); m.on('end', () => ok({ status: m.statusCode, text: b })); }).on('error', bad));
  const post = (path, body) => new Promise((ok, bad) => { const data = JSON.stringify(body); const q = http.request({ host: '127.0.0.1', port: s.port, method: 'POST', path, headers: { host: `127.0.0.1:${s.port}`, origin: `http://127.0.0.1:${s.port}`, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', 'x-obs-token': s.token } }, m => { let b = ''; m.on('data', d => b += d); m.on('end', () => ok(JSON.parse(b))); }); q.on('error', bad); q.write(data); q.end(); });
  const state = async () => JSON.parse((await get('/api/state', {})).text);
  let browser = null;
  try {
    const t0 = Date.now(); while (!currentGeneration(ctx) && Date.now() - t0 < 600_000) await new Promise(r => setTimeout(r, 500));
    await s.idle(); assert.ok(currentGeneration(ctx), 'the actual build produced the first generation'); assert.equal(net.log.length, 0, 'no request on opening');

    const pw = createRequire(join(ctx.home, 'build/site/package.json'))('playwright-core');
    const executablePath = process.env.CHROME_PATH || (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);
    browser = await pw.chromium.launch({ executablePath, channel: executablePath ? undefined : 'chrome', args: ['--no-sandbox'] });
    const bc = await browser.newContext(); const external = [];
    await bc.route(u => new URL(u).hostname !== '127.0.0.1', rt => { external.push(rt.request().url()); rt.abort(); });
    const page = await bc.newPage(); const errors = []; page.on('pageerror', e => errors.push(String(e)));
    const trail = []; page.on('console', m => trail.push(`console ${m.type()}: ${m.text().slice(0, 160)}`)); page.on('framenavigated', f => { if (f === page.mainFrame()) trail.push(`navigated ${f.url()}`); });
    page.on('request', q => { if (/\/api\//.test(q.url())) trail.push(`${q.method()} ${new URL(q.url()).pathname} at ${Date.now() - (globalThis.__rb3clicked || Date.now())}`); });
    page.on('requestfinished', q => { if (/\/api\//.test(q.url())) trail.push(`done ${q.method()} ${new URL(q.url()).pathname} at ${Date.now() - (globalThis.__rb3clicked || Date.now())}`); });
    // U1: the real (non-preview) layout with nothing kept yet, as a reading-only home is: the frame at fixed widths, light and dark, with layout
    // measurements (personal-frame-shots.mjs). Taken before the Refresh is pressed, so the timings below are measured exactly as before.
    if (process.env.PERSONAL_BROWSER === '1') {
      const { frameShots } = await import('../scripts/personal-frame-shots.mjs');
      const fs1 = await frameShots({ browser, base: s.url, out: join(process.env.PERSONAL_REPORT_DIR || tmpdir(), 'frame'), label: `${process.env.FRAME_LABEL || 'after'}-real-empty`, pages: ['/', '/latest/', '/live/'], widths: [320, 360, 390, 768, 1024, 1280, 1440], log: l => console.log(l) });
      assert.deepEqual(fs1.fail, [], 'the frame fits, with nothing requested outside this computer');
      assert.equal(net.log.length, 0, 'opening pages and taking the screenshots made no publisher request');
    }
    await page.goto(s.url + '/live/', { waitUntil: 'load' });
    assert.ok(!(await page.evaluate(() => document.body.innerText)).includes(READ));
    // U1: Refresh is on the page itself, without opening the menu, and says it is ready
    assert.ok(await page.locator('.pbar [data-personal-refresh]').isVisible(), 'Refresh is visible without opening the menu');
    assert.equal(await page.locator('#menu [data-personal-refresh]').count(), 0, 'and is no longer inside the menu');
    assert.match((await page.locator('.pbar [data-obs="short"]').innerText()).trim(), /^(Not refreshed yet|Refreshed .+)$/); assert.equal((await page.locator('.pbar [data-obs="line"]').textContent()).trim(), 'Ready to refresh.');

    // Press Refresh in the page itself.
    const clicked = Date.now(); globalThis.__rb3clicked = clicked; const navsAtPress = trail.filter(t => t.startsWith('navigated')).length;
    // Diagnostics: how long this process's event loop stalls, and how long the session takes to answer its state, while the Refresh runs.
    const { monitorEventLoopDelay } = await import('node:perf_hooks'); const loop = monitorEventLoopDelay({ resolution: 20 }); loop.enable();
    const answers = []; let polling = true;
    (async () => { while (polling) { const a = Date.now(); try { await state(); answers.push(`${a - clicked}:${Date.now() - a}`); } catch { answers.push(`${a - clicked}:error`); } await new Promise(r => setTimeout(r, 1000)); } })();
    // As a person would: press Refresh in the Personal bar (U1: on every page, no menu to open).
    await page.locator('.pbar [data-personal-refresh]').click();
    // Reading now updates in the browser while the Refresh is still collecting.
    let readSeenMs = null, collectingThen = null;
    while (Date.now() - clicked < 30_000) {
      const text = await page.evaluate(() => document.body.innerText).catch(() => '');
      if (text.includes(READ)) { readSeenMs = Date.now() - clicked; collectingThen = (await state()).refreshing; break; }
      await new Promise(r => setTimeout(r, 100));
    }
    polling = false; loop.disable();
    console.log(`RB-3 reading-only story visible in the browser after ${readSeenMs} ms (still collecting: ${collectingThen}); event-loop delay max ${Math.round(loop.max / 1e6)} ms; state answers (ms after press: ms taken) ${answers.join(' ')}`);
    if (readSeenMs === null) {   // diagnostics only: what the session and the page say
      const st = await state().catch(e => ({ error: String(e) }));
      const html = await page.content().catch(() => '');
      const statusTexts = await page.evaluate(() => [].slice.call(document.querySelectorAll('[data-personal-status]')).map(n => n.textContent)).catch(e => String(e));
      console.log(`RB-3 page status elements: ${JSON.stringify(statusTexts)}; trail:\n${trail.slice(0, 60).join('\n')}`);
      console.log(`RB-3 diagnostics: state ${JSON.stringify({ refreshing: st.refreshing, status: st.status, adopted: st.adopted, lastAttempt: st.lastAttempt, error: st.error })}; requests ${net.log.length}; page has a Refresh control: ${html.includes('data-personal-refresh')}; script handles it: ${/data-personal-refresh\]/.test(html)}; url ${page.url()}; errors ${JSON.stringify(errors)}`);
    }
    assert.ok(readSeenMs !== null, 'the reading-only story appeared in the browser'); assert.equal(collectingThen, true, 'while the Refresh was still collecting (progressive)');
    assert.equal(trail.filter(t => t.startsWith('navigated')).length, navsAtPress, 'U2: it appeared in place, without reloading Reading now');
    // U1: the bar while the Refresh is still collecting (taken after the timing above, so it does not change it)
    if (process.env.PERSONAL_REPORT_DIR) { const shots = join(process.env.PERSONAL_REPORT_DIR, 'frame'); mkdirSync(shots, { recursive: true }); await page.screenshot({ path: join(shots, `${process.env.FRAME_LABEL || 'after'}-rb3-bar-refreshing-desktop.jpg`), type: 'jpeg', quality: 70 }); if (process.env.LOG_SHOTS) (await import('../scripts/personal-frame-shots.mjs')).logShot(join(shots, `${process.env.FRAME_LABEL || 'after'}-rb3-bar-refreshing-desktop.jpg`), 'rb3-bar-refreshing-desktop'); }
    console.log(`FRAME RB-3 bar while collecting: ${JSON.stringify(await page.locator('.pbar [data-obs="status"]').innerText().catch(e => String(e)))} button ${JSON.stringify(await page.locator('.pbar [data-personal-refresh]').getAttribute('aria-disabled').catch(() => null))}`);

    // A build starts while the kept origin is still answering: it took its snapshot before the commit, so it cannot stand in for the final build.
    const earlier = s.rebuild();
    // Withdraw the third source while its body is stalled on the wire.
    while (!net.log.some(e => e.url === 'https://gone.example/feed.xml' && e.answeredAt !== null)) await new Promise(r => setTimeout(r, 50));
    assert.equal((await post('/api/standing/withdraw', { sourceId: 'dropped' })).ok, true);
    while ((await state()).refreshing) await new Promise(r => setTimeout(r, 200));
    await earlier; await s.idle();
    // U1: the bar once the Refresh has ended (one source cancelled by its withdrawal, so "partly"), as the page shows it after a reload
    await page.goto(s.url + '/live/', { waitUntil: 'load' }); console.log(`FRAME RB-3 bar after the Refresh: ${JSON.stringify(await page.locator('.pbar [data-obs="status"]').innerText())}`);
    if (process.env.PERSONAL_REPORT_DIR) { const f = join(process.env.PERSONAL_REPORT_DIR, 'frame', `${process.env.FRAME_LABEL || 'after'}-rb3-bar-after-desktop.jpg`); await page.screenshot({ path: f, type: 'jpeg', quality: 70 }); if (process.env.LOG_SHOTS) (await import('../scripts/personal-frame-shots.mjs')).logShot(f, 'rb3-bar-after-desktop'); }
    const la = (await state()).lastAttempt;
    console.log(`TIMING ${JSON.stringify({ case: 'RB-3 standing Refresh, actual build (fictional, CI)', requests: la.requests, ...la.timings, browserReadingOnlyVisibleMs: readSeenMs })}`);
    assert.equal(la.timings.buildOutcome, 'ok', JSON.stringify(la)); assert.ok(la.timings.retainedCommitMs < la.timings.retainedReadableMs, 'committed first, readable after the build');
    assert.equal(la.counts.read, 2); assert.equal(la.counts.cancelled, 1);
    assert.ok(net.log.find(e => e.url === 'https://gone.example/feed.xml').aborted, 'the withdrawn request was aborted');

    // The kept story is in the live generation's pages and its search index.
    const g = currentGeneration(ctx), files = []; (function walk(d) { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) { if (n !== 'node_modules') walk(p); } else files.push(p); } })(ctx.home);
    const text = p => { let b = readFileSync(p); try { if (/pf_fragment|pf_index|pf_meta/.test(p)) b = Buffer.concat([b, gunzipSync(b)]); } catch { /* not compressed */ } return b.toString('utf8'); };
    const genFiles = files.filter(p => p.includes(g.id));
    assert.ok(genFiles.some(p => p.endsWith('.html') && text(p).includes(KEPT)), 'a generated page holds the kept story');
    assert.ok(genFiles.some(p => /pf_fragment/.test(p) && text(p).includes('news.example.org')), 'the search index holds it');
    const pg = await bc.newPage(); await pg.goto(s.url + '/latest/', { waitUntil: 'load' }); const latest = await pg.evaluate(() => document.body.innerText); await pg.close();
    assert.ok(latest.includes(KEPT), 'the browser shows the kept story on the generated pages');
    // U2 corrections: the MIXED home page with the actual build. Kept and reading-only stories: the kept lead first, then Read now as a band (above
    // Top stories when there are any), at desktop and phone widths, light theme, with one screenshot each.
    {
      const { logShot } = await import('../scripts/personal-frame-shots.mjs'); const shotsDir = join(process.env.PERSONAL_REPORT_DIR || tmpdir(), 'frame'); mkdirSync(shotsDir, { recursive: true });
      for (const [w, hgt] of [[1280, 900], [390, 844]]) {
        const mc = await browser.newContext({ viewport: { width: w, height: hgt }, colorScheme: 'light', reducedMotion: 'reduce' }); await mc.route(u => !String(u).startsWith(s.url), r => r.abort());
        const mp = await mc.newPage(), merr = []; mp.on('pageerror', e => merr.push(String(e))); mp.on('console', m => { if (!['log', 'info', 'debug'].includes(m.type())) merr.push(`${m.type()}: ${m.text().slice(0, 160)}`); });
        await mp.goto(s.url + '/', { waitUntil: 'load' }); await mp.evaluate(() => document.fonts.ready);
        const m = await mp.evaluate(() => {
          const band = document.querySelector('[data-ro-slot="band"]'), lead = document.querySelector('#lead-h'), top = document.querySelector('#top-h'), after = (a, b) => !!(a && b) && !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
          if (band) window.scrollTo(0, Math.max(0, band.getBoundingClientRect().top + scrollY - 160));
          return { bandStories: band ? band.querySelectorAll('[data-ro-item]').length : 0, lead: lead ? lead.textContent.trim() : null, leadBeforeBand: after(lead, band), bandBeforeTop: top ? after(band, top) : null, h1: document.querySelectorAll('h1').length, headlinePx: [...document.querySelectorAll('.ro-h')].slice(0, 2).map(e => parseFloat(getComputedStyle(e).fontSize)), overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
        });
        const name = `${process.env.FRAME_LABEL || 'after'}-mixed-home-${w}-light`; await mp.waitForTimeout(100); await mp.screenshot({ path: join(shotsDir, `${name}.jpg`), type: 'jpeg', quality: 70 }); if (process.env.LOG_SHOTS) logShot(join(shotsDir, `${name}.jpg`), name);
        console.log(`U2MIXED ${name}: ${JSON.stringify({ ...m, errors: merr })}`);
        assert.ok(m.lead && m.lead.includes(KEPT), `${name}: the kept story is the lead`); assert.ok(m.bandStories > 0, `${name}: Read now is on the page beside it`);
        assert.equal(m.leadBeforeBand, true, `${name}: after the kept lead`); assert.notEqual(m.bandBeforeTop, false, `${name}: above Top stories`);
        assert.equal(m.h1, 1, `${name}: one h1 (the kept lead's)`); assert.ok(m.overflow <= 1, `${name}: no sideways scrolling`);
        assert.ok(m.headlinePx.every(px => px >= (w <= 640 ? 20 : 22)), `${name}: headline sizes ${m.headlinePx}`); assert.deepEqual(merr, [], `${name}: no console warning or error`);
        await mc.close();
      }
    }
    // U1 refinement (finding E of the corrections, and the visual refinement of 14 December): the slim bar in each status state, in this real browser
    // and layout. The states are put on the running session through its own fields (a test seam): collecting, a not-due press, a failed page build
    // after a successful collection, a Refresh stopped by a retrieval record that could not be saved, and Details opened. Nothing is requested; the
    // session is put back afterwards.
    if (process.env.PERSONAL_BROWSER === '1') {
      const { statusShots } = await import('../scripts/personal-frame-shots.mjs');
      const F = await import('../src/personal/app/frame.mjs');
      const keep = { buildProblem: s.session.buildProblem, latestAttempt: s.session.latestAttempt, attemptSaveFailed: s.session.attemptSaveFailed, refreshing: s.session.refreshing, progress: s.session.progress }, sentBefore = net.log.length;
      const counts = o => ({ read: 0, notDue: 0, failed: 0, deferred: 0, held: 0, blocked: 0, cancelled: 0, ...o });
      const reset = () => Object.assign(s.session, keep);
      const states = [
        { name: 'idle', set: reset },
        { name: 'collecting', set: () => { reset(); s.session.refreshing = true; s.session.progress = { read: 1, eligible: 2, adopted: 0 }; } },
        { name: 'not-due', set: () => { reset(); s.session.latestAttempt = F.attemptRecord({ at: Date.now(), counts: counts({ notDue: 2 }) }); } },
        { name: 'build-failed', set: () => { reset(); s.session.latestAttempt = F.attemptRecord({ at: Date.now(), counts: counts({ read: 2 }) }); s.session.buildProblem = { code: 'build-failed', at: new Date().toISOString() }; } },
        { name: 'record-not-saved', set: () => { reset(); s.session.latestAttempt = F.attemptRecord({ at: Date.now(), counts: counts({ read: 1, deferred: 1 }), reason: 'retrieval-state-write-failed' }); } },
        { name: 'details', open: true, set: () => { reset(); s.session.latestAttempt = F.attemptRecord({ at: Date.now(), counts: counts({ read: 2, cancelled: 1 }) }); } },
      ];
      const rows = await statusShots({ browser, base: s.url, out: join(process.env.PERSONAL_REPORT_DIR || tmpdir(), 'frame'), label: process.env.FRAME_LABEL || 'after', states, log: l => console.log(l) });
      reset();
      for (const r of rows) {
        assert.equal(r.clipped, 0, `${r.name}: nothing in the bar is clipped`); assert.ok(r.overflow <= 1, `${r.name}: no sideways scrolling`);
        if (r.flag) assert.equal(r.flagOnScreen, true, `${r.name}: the flag is on screen`); if (r.detailsOpen) assert.equal(r.panelOnScreen, true, `${r.name}: Details is on screen`);
        assert.equal(r.live.filter(x => x.endsWith('in-bar')).length, 1, `${r.name}: one live region in the bar`);
      }
      const of = n => rows.filter(r => r.state === n);
      for (const r of of('idle')) { assert.match(r.short, /^Refreshed (\d\d:\d\d|yesterday \d\d:\d\d)$/); assert.equal(r.flag, ''); }
      for (const r of of('collecting')) { assert.equal(r.short, 'Refreshing news…'); assert.equal(r.busy, 'true'); }
      for (const r of of('not-due')) assert.match(r.short, /^Nothing due until /);
      for (const r of of('build-failed')) { assert.equal(r.flag, 'Pages not updated'); assert.equal(r.flagLevel, 'warn'); assert.match(r.short, /^Refreshed /, 'the collection succeeded'); }
      for (const r of of('record-not-saved')) assert.equal(r.flag, 'Refresh stopped: retrieval record could not be saved');
      for (const r of of('details')) { assert.equal(r.detailsOpen, true); assert.match(r.panel, /Last successful refresh: .* 1 cancelled/); assert.match(r.panel, /Sources and health/); }
      // Details stays open, keeps the keyboard focus and has its words changed in place when the page's status poll (every 15 s) brings a new state.
      const dc = await browser.newContext({ viewport: { width: 390, height: 844 } }); await dc.route(u => !String(u).startsWith(s.url), r => r.abort());
      try {
        const dp = await dc.newPage(); await dp.goto(s.url + '/', { waitUntil: 'load' });
        const sum = dp.locator('.pbar [data-obs="more"] summary'); await sum.focus(); await dp.keyboard.press('Enter');
        assert.equal(await dp.locator('.pbar [data-obs="more"]').evaluate(d => d.open), true, 'Details opens from the keyboard');
        s.session.buildProblem = { code: 'build-failed', at: new Date().toISOString() };
        await dp.waitForFunction(() => /Pages not updated/.test(document.querySelector('.pbar [data-obs="flag"]').textContent), null, { timeout: 25_000 });
        const after = await dp.evaluate(() => ({ open: document.querySelector('.pbar [data-obs="more"]').open, focus: document.activeElement && document.activeElement.tagName.toLowerCase(), warn: document.querySelector('.pbar [data-obs="warn"]').textContent }));
        assert.deepEqual([after.open, after.focus], [true, 'summary'], 'the poll neither closed Details nor moved the focus'); assert.match(after.warn, /^Pages not updated: the rebuild failed\./);
        await dp.keyboard.press('Escape'); assert.equal(await dp.locator('.pbar [data-obs="more"]').evaluate(d => d.open), false, 'Escape closes it');
        assert.equal(await dp.evaluate(() => document.activeElement && document.activeElement.tagName.toLowerCase()), 'summary', 'and the focus stays on its control');
        console.log(`FRAMESTATE details-poll: ${JSON.stringify(after)}`);
      } finally { await dc.close(); reset(); }
      assert.equal(net.log.length, sentBefore, 'no request');
    }
    // Reading-only and withdrawn wording is in no file at all.
    const holding = files.filter(p => { const t = text(p); return t.includes(READ) || t.includes(GONE); });
    assert.deepEqual(holding, [], 'no file holds reading-only or withdrawn wording');
    await page.goto(s.url + '/live/', { waitUntil: 'load' }); const live = await page.evaluate(() => document.body.innerText);
    assert.ok(live.includes(READ) && !live.includes(GONE), 'Reading now: the reading-only story, nothing of the withdrawn source');
    const storage = await page.evaluate(async () => JSON.stringify({ local: Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)])), session: sessionStorage.length, cookies: document.cookie }));
    assert.ok(![KEPT, READ, GONE].some(w => storage.includes(w)), 'no publisher wording in browser storage');
    assert.deepEqual(errors, []); assert.deepEqual(external, [], 'the page asked for nothing outside this computer');
    assert.ok(!logs.join('\n').includes(READ), 'no log line holds reading-only wording');
    await bc.close();
  } finally {
    if (browser) await browser.close();
    await s.close();
  }
});

test('RB-ROO Refresh on open with the ACTUAL build and a real browser: start makes one Refresh; the first window shows it and its stories in place; pages, tabs and windows request nothing; Turn off works from the keyboard', { skip: !ON, timeout: 900_000 }, async () => {
  installNetworkGuard();
  const { standingHome, source, fictionalNetwork, cli } = await import('./standing-refresh-support.mjs');
  const { startCli } = await import('./refresh-on-open-support.mjs');
  const { rooBrowserChecks } = await import('./refresh-on-open-browser-support.mjs');
  const { REFRESH_ON_OPEN_FILE } = await import('../src/personal/app/refresh-on-open.mjs');
  const h = await standingHome([source('alpha', { host: 'one.example' }), source('beta', { host: 'two.example' })]);
  const on = await cli(['refresh-on-open', '--home', h.home, '--enable'], { ask: async () => 'enable' }); assert.equal(on.r.recorded, true, on.text);
  // The pages first (a session started with --no-refresh: the actual build from the empty store, no request), so the browser below sees real pages.
  const n0 = fictionalNetwork(), pre = await startCli(h, n0, ['--no-refresh'], { runner: null });
  try { const t0 = Date.now(); while (!currentGeneration(h.ctx) && Date.now() - t0 < 600_000) await new Promise(r => setTimeout(r, 500)); await pre.s.idle(); } finally { await pre.down(); }
  assert.ok(currentGeneration(h.ctx), 'the actual build produced the pages'); assert.equal(n0.log.length, 0, 'start --no-refresh requested nothing');
  // Then `start` with Refresh on open on, against slow fictional servers, and the browser at once.
  const net = fictionalNetwork(() => ({ latencyMs: 1500 })), st = await startCli(h, net, [], { runner: null });
  let browser = null;
  try {
    const pw = createRequire(join(h.home, 'build/site/package.json'))('playwright-core');
    const executablePath = process.env.CHROME_PATH || (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);
    browser = await pw.chromium.launch({ executablePath, channel: executablePath ? undefined : 'chrome', args: ['--no-sandbox'] });
    const done = await rooBrowserChecks({ browser, base: st.s.url, s: st.s, net, opening: st.opening, settingExists: () => existsSync(join(h.home, REFRESH_ON_OPEN_FILE)), storyText: 'Fictional story from one.example',
      out: join(process.env.PERSONAL_REPORT_DIR || tmpdir(), 'frame'), label: `${process.env.FRAME_LABEL || 'after'}-roo`, log: l => console.log(l) });
    assert.equal(done.length, 4);
    assert.equal(net.log.length, 4, 'one Refresh in all: two feeds and two robots.txt');
    assert.match(st.text, /^Refresh on open: refreshed 2 of 2 eligible sources\.$/m);
  } finally { if (browser) await browser.close(); await st.down(); }
});
