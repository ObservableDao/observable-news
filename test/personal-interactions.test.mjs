// P3: real browser interactions with the running Personal application (CI only: needs the real Astro/Pagefind build and Chrome).
// Run with PERSONAL_BUILD=1 PERSONAL_BROWSER=1. Fictional content, a temporary preview home, and every address outside this computer is
// answered by the test itself (nothing leaves the machine). Each scenario is recorded separately so one failure does not hide the others.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { installNetworkGuard } from '../src/personal/app/guard.mjs';
import { initPreviewHome, loadStore, loadUser, atomicWrite, rel, PREVIEW_PACK, PREVIEW_FEEDS } from '../src/personal/app/home.mjs';
import { previewTransport } from '../src/personal/app/feeds.mjs';
import { startServer } from '../src/personal/app/server.mjs';

const ON = process.env.PERSONAL_BUILD === '1' && process.env.PERSONAL_BROWSER === '1';
const NOW = Date.UTC(2026, 11, 5, 12, 0, 0);
const REPORT = process.env.PERSONAL_REPORT_DIR || mkdtempSync(join(tmpdir(), 'obs-p3-ia-'));
const LOG = (process.env.LOG_SHOTS_IA || '').split('|').filter(Boolean);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, what, ms = 60000) => { const t0 = Date.now(); for (;;) { let v; try { v = await f(); } catch { v = false; } if (v) return v; if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`); await sleep(40); } };

test('P3-B3 browser interactions: refresh, save, open, history, subscriptions, deletion, withdrawal while open, failure and recovery', { skip: !ON, timeout: 900_000 }, async () => {
  installNetworkGuard();
  const ctx = initPreviewHome(join(mkdtempSync(join(tmpdir(), 'obs-p3-ia-')), 'home'), { harness: true });
  let clock = NOW; const tr = previewTransport(JSON.parse(readFileSync(PREVIEW_PACK)), JSON.parse(readFileSync(PREVIEW_FEEDS)), NOW);
  const s = await startServer(ctx, { transport: tr, now: () => clock, autoStart: false, log: m => console.error('server:', m) });
  let browser = null;
  const failures = [], done = [], external = [], shots = join(REPORT, 'interaction-shots'); mkdirSync(shots, { recursive: true });
  const editConfig = fn => { const c = JSON.parse(readFileSync(join(ctx.home, rel.config), 'utf8')); fn(c, id => c.sources.find(x => x.id === id)); atomicWrite(ctx, rel.config, c); };
  const withdraw = (id, purpose) => editConfig((c, get) => { const t = get(id); t.permissions[purpose] = { ...t.permissions[purpose], withdrawnAt: '2026-12-05' }; });
  const snapshot = async (page, name) => { const f = join(shots, `${name}.jpg`); await page.screenshot({ path: f, type: 'jpeg', quality: 62, fullPage: false }); if (LOG.some(x => name.startsWith(x)) || (LOG.length && name.startsWith('ia-bar-'))) { const b = readFileSync(f).toString('base64'); for (let o = 0, n = 0; o < b.length; o += 3000, n++) console.log(`SHOT ${name}.jpg ${n} ${b.slice(o, o + 3000)}`); console.log(`SHOTEND ${name}.jpg ${b.length}`); } };
  const scenario = async (name, fn) => { const t0 = Date.now(); try { await fn(); done.push(`ok   ${name} (${Date.now() - t0} ms)`); } catch (e) { failures.push(`${name}: ${String(e && e.message || e).slice(0, 700)}`); done.push(`FAIL ${name}`); } };
  const newPage = async (view = { width: 1440, height: 900 }, scheme = 'light') => {
    const c = await browser.newContext({ viewport: view, colorScheme: scheme, reducedMotion: 'reduce' });
    await c.route(url => new URL(url).hostname !== '127.0.0.1', r => { external.push(r.request().url()); r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Publisher site (test stand-in)</title><p>Publisher page</p>' }); });
    const page = await c.newPage(); page.__errors = []; page.on('pageerror', e => page.__errors.push(String(e))); page.on('console', m => { if (m.type() === 'error' && !/404|503/.test(m.text())) page.__errors.push(m.text()); }); return page;
  };
  const go = async (page, path) => {
    // the page reloads itself after a refresh or a change; wait for that to settle and retry a navigation that it interrupted
    let r, last;
    for (let i = 0; i < 4; i++) {
      try { await page.waitForLoadState('load'); r = await page.goto(s.url + path, { waitUntil: 'load' }); await page.evaluate(() => document.fonts.ready); if (r === null && i < 3) { await sleep(400); continue; } return r; }   // a null response means the page's own reload replaced this navigation; ask again for a real response
      catch (e) { last = e; if (!/interrupted by another navigation|Execution context was destroyed|ERR_ABORTED/.test(String(e && e.message))) throw e; await sleep(400); }
    }
    throw last;
  };
  const text = async page => { for (let i = 0; ; i++) { try { await page.waitForLoadState('load'); return await page.evaluate(() => document.body.innerText); } catch (e) { if (i > 5 || !/Execution context was destroyed/.test(String(e && e.message))) throw e; await sleep(300); } } }; // the page reloads itself when a rebuild finishes; read again after such a reload
  // The bar as a person reads it (U1 corrections): the state and key fact, any warning, and Details opened as they would open it.
  // U1 refinement: the slim row's short status and flag, and the account in Details (read as text, without opening it).
  const barText = async page => page.locator('.pbar').first().evaluate(b => [...b.querySelectorAll('[data-obs="short"], [data-obs="flag"], .pbar-panel p')].map(e => e.textContent).join(' ').replace(/\s+/g, ' '));
  const clickRefresh = async page => { const [resp] = await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/refresh')), page.locator('.pbar [data-personal-refresh]').click()]); await s.idle(); await sleep(300); await page.waitForLoadState('load'); return { ok: resp.status() === 200 }; };
  const keeperHeadline = 'Fictional Treasury publishes a quarterly borrowing summary';
  let page;
  try {
    await s.refresh(); await s.idle(); assert.ok(loadStore(ctx).items.length > 0);
    // the workspace's dependencies (installed by that first real build) include playwright-core
    const pw = createRequire(join(ctx.home, 'build/site/package.json'))('playwright-core');
    const executablePath = process.env.CHROME_PATH || (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);
    browser = await pw.chromium.launch({ executablePath, channel: executablePath ? undefined : 'chrome', args: ['--no-sandbox'] });
    page = await newPage();

    await scenario('page chrome: Personal identity, fictional notice, no Public demonstration or contact/removal links, controls without menu navigation', async () => {
      await go(page, '/'); const t = await text(page);
      assert.match(await page.title(), /Observable Personal/); const label = page.locator('.mast .plabel, .mast-c .plabel').first(); assert.ok(await label.isVisible(), 'the Personal label beside the wordmark (U1)'); assert.equal((await label.textContent()).trim(), 'Personal');
      assert.match(t, /Fictional preview/); assert.doesNotMatch(t, /Demonstration|Removal requests/);
      assert.ok(await page.locator('.pbar [data-personal-refresh]').isVisible(), 'Refresh is visible without opening the menu'); assert.equal(await page.locator('#menu a[href="/subscriptions/"]').count(), 1, 'Subscriptions is in the menu');
      assert.equal(await page.locator('#menu [data-personal-refresh]').count(), 0, 'no Refresh inside the menu (U1)');
      assert.equal(await page.locator('footer a[href="/contact/"], footer a[href="/removal/"]').count(), 0);
      assert.match(await barText(page), /Last successful refresh/);
      const lead = await page.evaluate(() => { const a = document.querySelector('article[aria-labelledby="lead-h"]'); return a ? { kids: a.children.length, cols: getComputedStyle(a).gridTemplateColumns.trim().split(/\s+/).length } : null; });
      if (lead && lead.kids === 1) assert.equal(lead.cols, 1, 'a lead story with no image or side column fills the width');
      await snapshot(page, 'ia-home-desktop');
    });

    await scenario('refresh: the minimum interval is respected and shown; a later refresh reads the sources again', async () => {
      await go(page, '/'); const n = tr.requests.length; const r = await clickRefresh(page); assert.equal(r.ok, true);
      assert.equal(tr.requests.length, n, 'a manual refresh did not override the retrieval interval');
      await until(async () => /^Nothing due until \d\d:\d\d$/.test(await page.locator('.pbar [data-obs="short"]').innerText()), 'the bar answers the press: nothing was due');
      assert.match(await barText(page), /No sources are due yet\. .*Next eligible refresh: today, \d\d:\d\d GMT\./); await snapshot(page, 'ia-bar-not-due-desktop');
      const st = await (await page.request.get(s.url + '/api/state')).json(); assert.ok(Object.values(st.sources).some(x => x.refresh && x.refresh.status === 'skipped' && x.refresh.nextAllowedAt));
      clock += 31 * 60_000; await go(page, '/'); await clickRefresh(page); assert.ok(tr.requests.length > n, 'the sources were read again');
      await page.waitForLoadState('load'); assert.match(await barText(page), /Last successful refresh/);
    });

    // Save a story on the front page, then reach Saved by clicking the real navigation control (never by typing the address), reload, open the
    // article, and remove it. `how` picks the control; the checks after arriving are the same on every route.
    const savedJourney = async (p, how) => {
      await until(() => loadStore(ctx).bookmarks.length === 0, 'an empty saved list before the journey');
      await go(p, '/'); const btn = p.locator('button[data-save]').first(); const key = await btn.getAttribute('data-save');
      await btn.click(); await until(() => btn.getAttribute('aria-pressed').then(v => v === 'true'), 'button pressed');
      await until(() => loadStore(ctx).bookmarks.length === 1, 'the bookmark in the server store');
      const keys = await p.evaluate(() => Object.keys(localStorage)); assert.ok(!keys.includes('obs.saved'), `no saved key in browser storage (${keys})`);
      assert.ok(!(await p.evaluate(() => JSON.stringify(Object.entries(localStorage)))).includes('Sample:'), 'no publisher wording in browser storage');
      await p.reload({ waitUntil: 'load' }); assert.equal(await p.locator(`button[data-save="${key}"]`).first().getAttribute('aria-pressed'), 'true', 'still saved after a reload');
      const control = how === 'rail' ? p.locator('.rail a.rail-item[href="/saved/"]') : how === 'tabbar' ? p.locator('nav.tabbar a[href="/saved/"]') : null;
      if (control) { assert.ok(await control.isVisible(), `the ${how} Saved control is visible`); assert.match((await control.innerText()).trim(), /Saved/); await Promise.all([p.waitForURL(u => u.pathname === '/saved/'), control.click()]); }
      else { await p.locator('[data-menu-open="panel"]:visible').first().click(); const link = p.locator('#menu a.msaved'); await link.waitFor({ state: 'visible' }); await Promise.all([p.waitForURL(u => u.pathname === '/saved/'), link.click()]); }
      await p.waitForLoadState('load');
      assert.equal((await p.locator('h1').first().innerText()).trim(), 'Saved stories', `${how}: the Saved page`);
      const entry = p.locator('[data-saved-entry]'); assert.equal(await entry.count(), 1, `${how}: exactly the saved story is listed`);
      const saved = loadStore(ctx).bookmarks[0], shown = await entry.first().innerText(), srcLine = (await entry.first().locator('.kk-s').first().innerText()).trim(), linkText = (await entry.first().locator('a.hl').first().innerText()).trim();
      assert.ok(srcLine.length > 0 && srcLine !== saved.source, `${how}: the publisher is named, not shown as an id (${JSON.stringify(shown)})`);
      assert.equal(linkText, saved.headline || 'Saved article link', `${how}: the saved headline is the link text (${JSON.stringify(shown)})`);
      assert.equal(await p.locator('a[aria-current="page"][href="/saved/"]').count() > 0, true, `${how}: Saved is marked as the current page`);
      assert.deepEqual([...new Set(await p.locator('[data-saved-count]').evaluateAll(els => els.map(e => e.textContent.trim())))], ['1'], `${how}: every saved count agrees`);
      await p.reload({ waitUntil: 'load' }); assert.equal(await p.locator('[data-saved-entry]').count(), 1, `${how}: still listed after a reload`);
      const rm = p.locator('[data-saved-entry] button').first(); const box = await rm.boundingBox(); assert.ok(box && box.height >= 40 && box.width >= 40, `${how}: the remove control is touch-sized (${box && box.width}x${box && box.height})`);
      return { key, entry };
    };
    await scenario('Saved page (desktop): the rail Saved control opens it; the saved article, reload, article link and removal work', async () => {
      await savedJourney(page, 'rail'); await snapshot(page, 'ia-saved-desktop');
      const before = loadUser(ctx).history.length;
      await Promise.all([page.waitForURL(u => u.pathname.startsWith('/go/')), page.locator('[data-saved-entry] a').first().click()]);
      assert.match(await text(page), /Fictional destination/, 'a fictional article opens a clear local page, not a missing website');
      assert.ok(!/NXDOMAIN|can.t be reached/i.test(await text(page))); await until(() => loadUser(ctx).history.length === before + 1, 'the read in the history');
      await go(page, '/saved/'); await page.locator('[data-saved-entry] button').first().click();
      await until(() => loadStore(ctx).bookmarks.length === 0, 'the bookmark removed'); await page.waitForFunction(() => /Nothing saved yet/.test(document.body.innerText), null, { timeout: 15000 });
      assert.equal(await page.locator('[data-saved-entry]').count(), 0);
    });
    await scenario('Saved page (phone): the tab-bar Saved control and the Menu entry each open it; empty state; removal', async () => {
      for (const how of ['tabbar', 'menu']) {
        const p = await newPage({ width: 390, height: 844 }); try {
          await savedJourney(p, how); if (how === 'tabbar') await snapshot(p, 'ia-saved-phone');
          await p.locator('[data-saved-entry] button').first().click(); await until(() => loadStore(ctx).bookmarks.length === 0, `${how}: the bookmark removed`);
          await p.waitForFunction(() => /Nothing saved yet/.test(document.body.innerText), null, { timeout: 15000 });
          assert.equal(await p.locator('nav.tabbar a[href="/saved/"][aria-current="page"]').count(), 1, `${how}: the tab bar marks Saved`);
          assert.deepEqual(p.__errors, [], `no page errors (${how})`);
        } finally { await p.context().close(); }
      }
    });
    await scenario('Saved page (dark): readable in the dark theme', async () => {
      const p = await newPage({ width: 1440, height: 900 }, 'dark'); try { await go(p, '/saved/'); assert.match(await text(p), /Saved stories/); await snapshot(p, 'ia-saved-dark'); } finally { await p.context().close(); }
    });

    // P4: topic levels. The controls are reached through the real navigation, a level is set, the briefing is rebuilt and carries the rule that placed each
    // story, general news stays, and a reset restores the plain briefing.
    const topicBtn = (p, id, level) => p.locator(`[data-topic="${id}"] button[data-level="${level}"]`);
    const setTopic = async (p, id, level) => { await Promise.all([p.waitForResponse(r => r.url().endsWith('/api/preferences')), topicBtn(p, id, level).click()]); await s.idle(); await sleep(1400); await p.waitForLoadState('load'); };   // the page updates itself shortly after the rebuilt pages are ready
    const openBriefing = async p => { await go(p, '/briefing/'); await p.waitForFunction(() => /The Daily Briefing/.test(document.body.innerText) && !/Updating/.test(document.title), null, { timeout: 30000 }); };
    const whys = p => p.locator('[data-why]').allInnerTexts();
    await scenario('Your topics (desktop): set more and less, the briefing carries the rule behind each story, general news stays, reset restores it', async () => {
      await go(page, '/'); await page.locator('[data-menu-open="panel"]:visible').first().click(); const link = page.locator('#menu a[href="/preferences/"]'); await link.waitFor({ state: 'visible' }); assert.ok(await link.isVisible(), 'Your topics is in the menu');
      await Promise.all([page.waitForURL(u => u.pathname === '/preferences/'), link.click()]); await page.waitForLoadState('load');
      assert.equal((await page.locator('h1').first().innerText()).trim(), 'Your topics'); assert.equal(await page.locator('[data-topic]').count(), 7);
      await openBriefing(page); const base = await whys(page);
      assert.ok(base.length >= 3, `every story in the briefing says why (${base.length})`); assert.ok(base.some(t => /^Top story: Reports from \d+ publishers$/.test(t)), 'top stories are explained by coverage');
      assert.ok(!base.some(t => /marked more/.test(t)), 'no topic is marked, so no story is placed by one');
      await go(page, '/preferences/'); await setTopic(page, 'defence-aerospace', 'more');
      assert.equal(await topicBtn(page, 'defence-aerospace', 'more').getAttribute('aria-pressed'), 'true'); assert.deepEqual(loadUser(ctx).preferences, { topics: { 'defence-aerospace': 'more' } });
      await openBriefing(page); const more = await whys(page); assert.ok(more.some(t => t === 'In a topic you marked more: Defence & Aerospace'), `a story is placed by the topic (${more.join(' | ')})`);
      assert.ok(more.filter(t => /^Top story/.test(t)).length === base.filter(t => /^Top story/.test(t)).length, 'the top stories are unchanged by the preference');
      await go(page, '/preferences/'); await setTopic(page, 'uk', 'less'); await openBriefing(page);
      const kickers = await page.locator('.bi .kk-s').allInnerTexts(); assert.ok(kickers.some(k => /^UK/.test(k.trim())), `UK stays in the briefing although it is marked less (${kickers.join(' | ')})`);
      await snapshot(page, 'ia-briefing-desktop');
      await go(page, '/preferences/'); await snapshot(page, 'ia-topics-desktop');
      await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/preferences')), page.locator('[data-reset-topics]').click()]); await s.idle(); await sleep(1400); await page.waitForLoadState('load');
      assert.deepEqual(loadUser(ctx).preferences, { topics: {} }); assert.match(await text(page), /No topic is marked/);
      await openBriefing(page); assert.ok(!(await whys(page)).some(t => /marked (more|less)/.test(t)), 'after a reset no story is placed by a topic');
      const stored = readFileSync(join(ctx.home, rel.user), 'utf8'); assert.doesNotMatch(stored, /Sample:/, 'no publisher wording is kept with the preferences');
      assert.deepEqual(page.__errors, [], 'no page errors');
    });
    await scenario('Your topics (phone): reached from the Menu, touch-sized controls, set and reset', async () => {
      const p = await newPage({ width: 390, height: 844 }); try {
        await go(p, '/'); await p.locator('[data-menu-open="panel"]:visible').first().click(); const link = p.locator('#menu a[href="/preferences/"]'); await link.waitFor({ state: 'visible' });
        await Promise.all([p.waitForURL(u => u.pathname === '/preferences/'), link.click()]); await p.waitForLoadState('load');
        assert.equal((await p.locator('h1').first().innerText()).trim(), 'Your topics');
        for (const b of await p.locator('[data-topic] button').all()) { const box = await b.boundingBox(); assert.ok(box && box.height >= 40 && box.width >= 40, `a touch-sized control (${box && box.width}x${box && box.height})`); }
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), true, 'no sideways scrolling');
        await setTopic(p, 'nuclear-energy', 'more'); await openBriefing(p); assert.ok((await whys(p)).length >= 3);
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), true, 'no sideways scrolling on the briefing');
        await snapshot(p, 'ia-briefing-phone');
        await go(p, '/preferences/'); await snapshot(p, 'ia-topics-phone');
        await Promise.all([p.waitForResponse(r => r.url().endsWith('/api/preferences')), p.locator('[data-reset-topics]').click()]); await s.idle(); await sleep(1400);
        assert.deepEqual(loadUser(ctx).preferences, { topics: {} }); assert.deepEqual(p.__errors, [], 'no page errors');
      } finally { await p.context().close(); }
    });
    await scenario('Your topics (dark): the topics page and the briefing are readable in the dark theme', async () => {
      const p = await newPage({ width: 1440, height: 900 }, 'dark'); try {
        await go(p, '/preferences/'); assert.match(await text(p), /Your topics/); await snapshot(p, 'ia-topics-dark');
        await openBriefing(p); assert.ok((await whys(p)).length >= 1); await snapshot(p, 'ia-briefing-dark'); assert.deepEqual(p.__errors, []);
      } finally { await p.context().close(); }
    });

    await scenario('reading history: opening an article link records a read; the history page lists it; clearing empties it', async () => {
      await go(page, '/'); const href = await page.evaluate(() => { const m = JSON.parse(document.querySelector('meta[name="obs-links"]').content), ids = new Set(Object.values(m)); const a = [...document.querySelectorAll('a[href^="/go/"]')].find(x => ids.has(decodeURIComponent(x.getAttribute('href').slice(4)))); return a ? a.getAttribute('href') : null; });
      assert.ok(href, 'a kept story of the fictional preview opens through this program');
      const before = loadUser(ctx).history.length;
      await Promise.all([page.waitForURL(u => u.pathname.startsWith('/go/')), page.locator(`a[href="${href}"]`).first().click()]);
      assert.match(await text(page), /Fictional destination/); await until(() => loadUser(ctx).history.length === before + 1, 'the read recorded');
      await go(page, '/history/'); assert.ok(loadUser(ctx).history.length > 0); assert.match(await text(page), /Sample:/);
      await page.getByRole('button', { name: /Clear reading history/ }).click(); await until(() => loadUser(ctx).history.length === 0, 'history cleared');
      await page.waitForFunction(() => /Nothing read yet/.test(document.body.innerText), null, { timeout: 15000 });
    });

    await scenario('subscriptions: add a pending feed (nothing is requested), unsubscribe and subscribe, delete kept stories', async () => {
      await go(page, '/subscriptions/'); await page.fill('#cf', 'https://my-own-feed.example/rss'); await page.getByRole('button', { name: 'Add' }).click();
      await until(() => loadUser(ctx).customFeeds.length === 1, 'the pending feed recorded'); await page.waitForFunction(() => /pending/.test(document.body.innerText), null, { timeout: 15000 });
      assert.match(await text(page), /pending/); assert.ok(!external.some(u => u.includes('my-own-feed')) && !tr.requests.some(u => u.includes('my-own-feed')), 'no request was made to the new address');
      await snapshot(page, 'ia-subscriptions-desktop');
      const row = () => page.locator('.saved-row', { hasText: 'Sample Local Keeper' });
      await row().getByRole('button', { name: /^Subscribed$/ }).click(); await until(() => loadUser(ctx).subscriptions['sample-local-keeper'] === false, 'unsubscribed');
      await s.idle(); await go(page, '/'); assert.ok(!(await text(page)).includes(keeperHeadline), 'an unsubscribed source disappears from the site');
      await go(page, '/subscriptions/'); await row().getByRole('button', { name: /^Subscribe$/ }).click(); await until(() => loadUser(ctx).subscriptions['sample-local-keeper'] === true, 'subscribed again'); await s.idle();
      await go(page, '/subscriptions/'); await row().getByRole('button', { name: /^Delete kept stories$/ }).click(); await row().getByRole('button', { name: /^Yes, delete these kept stories$/ }).click();
      await until(() => !loadStore(ctx).items.some(i => i.source === 'sample-local-keeper'), 'that source\'s kept stories deleted'); await s.idle();
      await go(page, '/subscriptions/'); await page.getByRole('button', { name: /^Delete all kept stories$/ }).click(); await page.getByRole('button', { name: /^Yes, delete all kept stories$/ }).click();
      await until(() => loadStore(ctx).items.length === 0, 'everything deleted'); await s.idle();
      const r = await go(page, '/'); assert.equal(r.status(), 200, 'the site still opens with nothing kept');
      clock += 61 * 60_000; await clickRefresh(page); await until(() => loadStore(ctx).items.length > 0, 'stories fetched again');
    });

    await scenario('deleting kept stories asks first: opening, Escape and Cancel change nothing and send no request; only the confirm button deletes', async () => {
      const files = () => JSON.stringify([loadStore(ctx), loadUser(ctx)]), deletes = []; page.on('request', r => { if (/\/api\/delete-/.test(r.url())) deletes.push(r.url()); });
      await go(page, '/subscriptions/'); const before = files(), keptBefore = loadStore(ctx).items.length; assert.ok(keptBefore > 0, 'stories are kept');
      const row = () => page.locator('.saved-row', { hasText: 'Sample Local Keeper' }), opener = () => row().getByRole('button', { name: /^Delete kept stories$/ }), region = () => row().getByRole('group');
      assert.equal(await opener().getAttribute('aria-expanded'), 'false'); assert.ok(!(await region().isVisible()), 'the confirmation is closed to begin with');
      await opener().click(); assert.equal(await opener().getAttribute('aria-expanded'), 'true'); assert.ok(await region().isVisible());
      const said = await region().innerText(); for (const re of [/cannot be recovered/, /does not unsubscribe/, /does not remove your saved links/, /does not stop a later refresh/]) assert.match(said, re);
      assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.textContent), 'Cancel', 'focus moves to the safe choice');
      await page.keyboard.press('Escape'); assert.ok(!(await region().isVisible()), 'Escape closes it'); assert.equal(await opener().getAttribute('aria-expanded'), 'false');
      assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.textContent), 'Delete kept stories', 'focus returns to the opener');
      await opener().click(); await region().getByRole('button', { name: 'Cancel' }).click(); assert.ok(!(await region().isVisible()), 'Cancel closes it');
      const all = page.getByRole('button', { name: /^Delete all kept stories$/ }); await all.click(); assert.ok(await page.locator('#confirm-all').isVisible());
      await page.locator('#confirm-all').getByRole('button', { name: 'Cancel' }).click(); assert.ok(!(await page.locator('#confirm-all').isVisible()));
      await new Promise(r => setTimeout(r, 400)); assert.deepEqual(deletes, [], 'no delete request was sent'); assert.equal(files(), before, 'nothing changed in the home'); assert.equal(loadStore(ctx).items.length, keptBefore);
      await go(page, '/subscriptions/'); assert.ok(!(await page.locator('#confirm-all').isVisible()), 'a reload starts closed');
      await snapshot(page, 'ia-delete-confirm-closed'); await opener().click(); await snapshot(page, 'ia-delete-confirm-open');
    });

    await scenario('permission withdrawal while the app is open: the page stops showing the material and recovers without it', async () => {
      await go(page, '/'); assert.ok((await text(page)).includes(keeperHeadline), 'the story is on the page');
      withdraw('sample-local-keeper', 'store');
      const r = await go(page, '/'); assert.equal(r.status(), 503); assert.match(await text(page), /Updating|rebuilding/); assert.ok(!(await text(page)).includes(keeperHeadline));
      await s.idle(); await page.waitForFunction(() => !/Updating/.test(document.title), null, { timeout: 90000 });
      assert.ok(!(await text(page)).includes(keeperHeadline), 'the rebuilt page no longer has it');
      await go(page, '/live/'); assert.ok((await text(page)).includes('harbour authority'), 'a reading-only story is shown from memory');
      withdraw('sample-reading-only', 'read-display'); await go(page, '/live/'); assert.ok(!(await text(page)).includes('harbour authority'), 'and goes with its permission');
      await s.idle();
    });

    await scenario('failure and recovery: an unreadable source is reported with its reason, the others keep working, and it recovers', async () => {
      const url = 'https://sample-aero-desk.example/feed.xml', good = tr.feeds.get(url); tr.feeds.set(url, { error: 'timeout' });
      await go(page, '/'); clock += 61 * 60_000; await clickRefresh(page);
      await until(async () => /1 failed/.test(await barText(page)), 'the failure on the bar'); assert.equal((await page.locator('.pbar [data-obs="flag"]').innerText()).trim(), '1 source failed');
      assert.equal(await page.locator('.pbar [data-obs="status"][data-bad]').count(), 1, 'flagged'); await snapshot(page, 'ia-bar-failure-desktop');
      await go(page, '/sources/'); const t = await text(page); assert.match(t, /Sample Aero Desk[\s\S]*Could not be read/); assert.match(t, /Working/, 'other sources work');
      await snapshot(page, 'ia-sources-failure-desktop');
      assert.equal((await go(page, '/')).status(), 200, 'the reader works with a failed source');
      tr.feeds.set(url, good); clock += 61 * 60_000; await go(page, '/'); await clickRefresh(page);
      await until(async () => !/failed/.test(await page.locator('[data-personal-status]').first().innerText()), 'the status line recovering');
      await go(page, '/sources/'); assert.doesNotMatch(await text(page), /Could not be read/);
    });

    await scenario('light and dark, desktop and phone: banner and controls fit, no sideways scrolling, no page errors', async () => {
      for (const [view, vp] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1440, height: 900 }]]) for (const scheme of ['light', 'dark']) {
        const p = await newPage(vp, scheme);
        for (const path of ['/', '/subscriptions/', '/sources/', '/live/']) {
          await go(p, path); const o = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); assert.ok(o <= 1, `sideways scroll ${o}px on ${path} ${view} ${scheme}`);
          const b = await p.locator('.pbar [data-personal-refresh]').boundingBox(); assert.ok(b && b.x >= 0 && b.x + b.width <= vp.width + 1, `Refresh is on screen on ${path} ${view}`);
        }
        assert.deepEqual(p.__errors, [], `page errors (${view} ${scheme})`); if (view === 'phone') { await go(p, '/'); await snapshot(p, `ia-home-phone-${scheme}`); }
        await p.context().close();
      }
    });
    // ---- P4 corrective (Windows acceptance defects A, B, C): the interface keeps its layout while the site rebuilds, then recovers by itself ----
    // Earlier scenarios wait for the server to be idle before they look, so they never saw the rebuilding state a person sees. These do not wait: they sample the page
    // continuously from the click until the new state is shown, and require every sample to carry the shared layout and its styles.
    const probe = p => p.evaluate(() => { const h = document.querySelector('h1'); return { title: document.title, url: location.pathname, ready: document.readyState === 'complete', sheets: document.styleSheets.length, banner: !!document.querySelector('.pbar'), h1: h ? h.innerText.trim() : '' }; });
    const watch = async (p, finished, ms = 150000, diag = null) => {
      const seen = [], t0 = Date.now();
      for (;;) {
        let x = null; try { x = await probe(p); } catch { /* the page is navigating */ }
        if (x) { x.building = !!s.session.building; seen.push(x); let ok = false; try { ok = await finished(x); } catch { ok = false; } if (ok) return seen; }
        if (Date.now() - t0 > ms) throw new Error(`the page did not recover; last sample ${JSON.stringify(seen[seen.length - 1])}${diag ? ' ' + JSON.stringify(await diag().catch(e => String(e))) : ''}`);
        await sleep(40);
      }
    };
    const styled = (seen, what) => { const bad = seen.filter(x => x.ready && (!x.sheets || !x.banner)); /* a document still loading has no styles yet: only a finished page counts */ assert.equal(bad.length, 0, `${what}: the page had lost its layout in ${bad.length} of ${seen.length} samples, for example ${JSON.stringify(bad[0])}`); };
    const subRow = p => p.locator('.saved-row', { hasText: 'Sample Local Keeper' });
    const subLabel = p => p.evaluate(() => { const r = [...document.querySelectorAll('.saved-row')].find(x => /Sample Local Keeper/.test(x.innerText)); const b = r && r.querySelector('[data-api="/api/subscribe"]'); return b ? b.innerText.trim() : null; });
    const pressed = (p, id) => p.evaluate(id => { const b = document.querySelector(`[data-topic="${id}"] button[aria-pressed="true"]`); return b ? b.dataset.level : null; }, id);
    const diagTopics = async () => ({ stored: loadUser(ctx).preferences, shown: Object.fromEntries(await Promise.all(['defence-aerospace', 'uk', 'nuclear-energy'].map(async id => [id, await pressed(page, id)]))), note: await page.locator('.pnote').allInnerTexts(), state: await (await page.request.get(s.url + '/api/state')).json().then(j => ({ pending: j.pending, building: j.building, error: j.error })) });
    const post = (path, data) => page.request.post(s.url + path, { headers: { 'x-obs-token': s.token, 'content-type': 'application/json' }, data });

    await scenario('subscription change: the page keeps its layout while the site rebuilds, then updates by itself', async () => {
      await go(page, '/subscriptions/'); assert.equal(await subLabel(page), 'Subscribed');
      await subRow(page).locator('[data-api="/api/subscribe"]').click();
      const seen = await watch(page, async x => !x.building && x.h1 === 'Subscriptions' && (await subLabel(page)) === 'Subscribe');
      assert.ok(seen.some(x => x.building), 'the rebuilding state was observed'); styled(seen, 'unsubscribe');
      assert.equal(loadUser(ctx).subscriptions['sample-local-keeper'], false);
      await subRow(page).locator('[data-api="/api/subscribe"]').click();
      const back = await watch(page, async x => !x.building && x.h1 === 'Subscriptions' && (await subLabel(page)) === 'Subscribed'); styled(back, 'subscribe again');
      assert.equal(loadUser(ctx).subscriptions['sample-local-keeper'], true); assert.deepEqual(page.__errors, [], 'no page errors');
    });

    await scenario('Your topics: More and Less keep the layout while the briefing is rebuilt, the choice persists, and the briefing changes', async () => {
      await go(page, '/preferences/');
      await topicBtn(page, 'defence-aerospace', 'more').click();
      const seen = await watch(page, async x => !x.building && x.h1 === 'Your topics' && (await pressed(page, 'defence-aerospace')) === 'more');
      styled(seen, 'More'); assert.deepEqual(loadUser(ctx).preferences, { topics: { 'defence-aerospace': 'more' } });
      await openBriefing(page); assert.ok((await whys(page)).some(t => t === 'In a topic you marked more: Defence & Aerospace'), 'the briefing now places a story by the topic');
      await go(page, '/preferences/'); await topicBtn(page, 'defence-aerospace', 'normal').click();
      styled(await watch(page, async x => !x.building && x.h1 === 'Your topics' && (await pressed(page, 'defence-aerospace')) === 'normal'), 'back to Normal');
      assert.deepEqual(loadUser(ctx).preferences, { topics: {} }); await openBriefing(page); assert.ok(!(await whys(page)).some(t => /marked (more|less)/.test(t)), 'the briefing is plain again');
      assert.deepEqual(page.__errors, [], 'no page errors');
    });

    await scenario('rapid consecutive choices are all applied, in order, and the page recovers once', async () => {
      await go(page, '/preferences/');
      await topicBtn(page, 'defence-aerospace', 'more').click(); await topicBtn(page, 'uk', 'less').click(); await topicBtn(page, 'nuclear-energy', 'more').click(); await topicBtn(page, 'uk', 'more').click();
      const seen = await watch(page, async x => !x.building && x.h1 === 'Your topics' && (await pressed(page, 'defence-aerospace')) === 'more' && (await pressed(page, 'uk')) === 'more' && (await pressed(page, 'nuclear-energy')) === 'more', 150000, diagTopics);
      styled(seen, 'rapid clicks'); assert.deepEqual(loadUser(ctx).preferences, { topics: { 'defence-aerospace': 'more', uk: 'more', 'nuclear-energy': 'more' } });
      await openBriefing(page); const w = await whys(page); assert.ok(w.some(t => /marked more/.test(t)), `the briefing reflects the final choices (${w.join(' | ')})`);
      await go(page, '/preferences/'); await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/preferences')), page.locator('[data-reset-topics]').click()]);
      styled(await watch(page, async x => !x.building && x.h1 === 'Your topics' && (await pressed(page, 'uk')) === 'normal' && (await text(page)).includes('No topic is marked')), 'reset');
      assert.deepEqual(loadUser(ctx).preferences, { topics: {} }); assert.deepEqual(page.__errors, [], 'no page errors');
    });

    await scenario('every dynamic page keeps the shared layout while the site is being rebuilt (Saved, Reading history, Reading now, Sources, Subscriptions, Your topics)', async () => {
      assert.equal((await post('/api/subscribe', { sourceId: 'sample-local-keeper', on: false })).status(), 200);
      const during = []; const home = await page.goto(s.url + '/', { waitUntil: 'load' }); let x = await probe(page);
      assert.equal(home.status(), 503, 'the front page says it is updating'); assert.ok(x.sheets > 0 && x.banner, `the updating page has the shared layout (${JSON.stringify(x)})`); assert.match(await text(page), /Updating|rebuilding/i);
      await snapshot(page, 'ia-rebuilding-desktop');
      for (const [path, h1] of [['/saved/', 'Saved stories'], ['/history/', 'Reading history'], ['/live/', 'Reading now'], ['/sources/', 'Sources and health'], ['/subscriptions/', 'Subscriptions'], ['/preferences/', 'Your topics']]) {
        const building = !!s.session.building; const r = await page.goto(s.url + path, { waitUntil: 'load' }); x = await probe(page); during.push(building);
        assert.equal(r.status(), 200, `${path} answers while rebuilding`); assert.equal(x.h1, h1, `${path} heading`); assert.ok(x.sheets > 0 && x.banner, `${path} keeps the layout (${JSON.stringify(x)})`);
      }
      assert.ok(during.some(Boolean), 'at least one page was opened during the rebuild');
      await post('/api/subscribe', { sourceId: 'sample-local-keeper', on: true }); await s.idle();
    });

    await scenario('deleting kept stories and clearing history keep the layout and recover by themselves', async () => {
      await go(page, '/'); const href = await page.evaluate(() => { const m = JSON.parse(document.querySelector('meta[name="obs-links"]').content), ids = new Set(Object.values(m)); const a = [...document.querySelectorAll('a[href^="/go/"]')].find(z => ids.has(decodeURIComponent(z.getAttribute('href').slice(4)))); return a ? a.getAttribute('href') : null; });
      await Promise.all([page.waitForURL(u => u.pathname.startsWith('/go/')), page.locator(`a[href="${href}"]`).first().click()]); await until(() => loadUser(ctx).history.length > 0, 'a read recorded');
      await go(page, '/history/'); await page.getByRole('button', { name: /Clear reading history/ }).click();
      styled(await watch(page, async x => x.h1 === 'Reading history' && loadUser(ctx).history.length === 0 && /Nothing read yet/.test(await text(page))), 'clear history');
      await go(page, '/subscriptions/'); const doc0 = await page.evaluate(() => performance.timeOrigin);
      await subRow(page).getByRole('button', { name: /^Delete kept stories$/ }).click(); await subRow(page).getByRole('button', { name: /^Yes, delete these kept stories$/ }).click();
      const a = await watch(page, async x => !x.building && x.h1 === 'Subscriptions' && !loadStore(ctx).items.some(i => i.source === 'sample-local-keeper')); styled(a, 'delete one source'); assert.ok(a.some(x => x.building), 'the rebuild was observed');
      // The page replaces itself once the rebuilt pages are ready. The next confirmation is opened on the page that stays, not on the one that is about to be replaced.
      await until(async () => (await page.evaluate(() => performance.timeOrigin).catch(() => doc0)) !== doc0, 'the page to update itself after the first deletion', 30000);
      await page.getByRole('button', { name: /^Delete all kept stories$/ }).click(); await page.getByRole('button', { name: /^Yes, delete all kept stories$/ }).click();
      const b = await watch(page, async x => !x.building && x.h1 === 'Subscriptions' && loadStore(ctx).items.length === 0); styled(b, 'delete everything');
      assert.equal((await go(page, '/')).status(), 200, 'the site opens again with nothing kept');
      clock += 61 * 60_000; await clickRefresh(page); await until(() => loadStore(ctx).items.length > 0, 'stories fetched again'); assert.deepEqual(page.__errors, [], 'no page errors');
    });

    // The page replaces itself (location.reload) once the pages rebuilt after a change are ready. A deletion confirmation is two steps on one page: open it, then confirm.
    // This scenario holds an update and an open confirmation together, on purpose and repeatedly, and records what happens to the document and the confirmation.
    // Expected: the confirmation stays open and the same document stays in place until it is answered or cancelled; the update then happens once.
    await scenario('an open deletion confirmation is not replaced by the page\'s own automatic update, which waits until it is answered or cancelled (repeated)', async () => {
      const REPEATS = 5, trace = [];
      const doc = p => p.evaluate(() => performance.timeOrigin);
      const state = p => p.evaluate(() => { const open = [...document.querySelectorAll('[data-confirm]')].filter(g => !g.hidden), exp = [...document.querySelectorAll('[data-confirm-open][aria-expanded="true"]')]; return { t: performance.timeOrigin, open: open.length > 0, expanded: exp.length ? 'true' : 'false', applying: document.documentElement.classList.contains('obs-applying'), note: [...document.querySelectorAll('.pnote')].map(n => n.textContent).join(' | ') }; });
      for (let i = 1; i <= REPEATS; i++) {
        await go(page, '/subscriptions/'); const before = await doc(page);
        await subRow(page).getByRole('button', { name: /^Subscribed$/ }).click();                       // a change: the pages are rebuilt, and the page will replace itself when they are ready
        await subRow(page).getByRole('button', { name: /^Delete kept stories$/ }).click();             // ...while the person opens a confirmation
        assert.equal((await state(page)).open, true, `repeat ${i}: the confirmation opened`);
        await s.idle(); await s.idle();
        const seen = await until(async () => { const x = await state(page).catch(() => null); return x && (x.t !== before || /confirm or cancel/.test(x.note)) ? x : false; }, 'the page to replace itself, or to say it is waiting', 30000);
        trace.push({ i, replaced: seen.t !== before, open: seen.open, note: seen.note });
        assert.equal(seen.t, before, `repeat ${i}: the page was replaced while the confirmation was open (${JSON.stringify(seen)})`);
        assert.equal(seen.open, true, `repeat ${i}: the confirmation was closed under the person (${JSON.stringify(seen)})`); assert.equal(seen.expanded, 'true');
        await subRow(page).getByRole('button', { name: /^Cancel$/ }).click();
        const after = await until(async () => { const x = await state(page).catch(() => null); return x && x.t !== before && !x.applying && x.open === false ? x : false; }, 'the page to update once the confirmation was cancelled', 60000);
        assert.equal(after.open, false, `repeat ${i}: the updated page starts with every confirmation closed`);
        assert.equal((await post('/api/subscribe', { sourceId: 'sample-local-keeper', on: true })).status(), 200); await s.idle(); await s.idle();
      }
      // Leave the state as the scenario before it did: the subscription changes above drop the sources' stories from memory until the next refresh (Reading now shows them), and later scenarios compare against a baseline.
      clock += 61 * 60_000; await clickRefresh(page); await until(() => loadStore(ctx).items.length > 0, 'stories fetched again'); await s.idle();
      console.log('CONFIRM-RELOAD ' + JSON.stringify(trace)); assert.deepEqual(page.__errors, [], 'no page errors');
    });

    const destination = async p => {
      await go(p, '/'); const href = await p.evaluate(() => { const m = JSON.parse(document.querySelector('meta[name="obs-links"]').content), ids = new Set(Object.values(m)); const a = [...document.querySelectorAll('a[href^="/go/"]')].find(z => ids.has(decodeURIComponent(z.getAttribute('href').slice(4)))); return a ? a.getAttribute('href') : null; });
      await Promise.all([p.waitForURL(u => u.pathname.startsWith('/go/')), p.locator(`a[href="${href}"]`).first().click()]); await p.waitForLoadState('load');
    };
    const ACTIONS = () => { const parse = c => c.match(/[\d.]+/g).slice(0, 3).map(Number), lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }, lum = c => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
      const bgOf = el => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/rgba\(0, 0, 0, 0\)|transparent/.test(c)) return c; } return 'rgb(255, 255, 255)'; };
      return [...document.querySelectorAll('.prose p.row a, .prose a.btnk, .prose a.btnl')].map(a => { const cs = getComputedStyle(a), f = lum(parse(cs.color)), b = lum(parse(bgOf(a))); return { text: a.innerText.trim(), cls: a.className, ratio: (Math.max(f, b) + 0.05) / (Math.min(f, b) + 0.05), deco: cs.textDecorationLine, h: Math.round(a.getBoundingClientRect().height) }; }); };
    await scenario('Fictional destination: Reading history, Saved stories and Front page are readable, consistent buttons in both themes', async () => {
      for (const scheme of ['light', 'dark']) {
        const p = await newPage({ width: 1440, height: 900 }, scheme); try {
          await destination(p); assert.match(await text(p), /Fictional destination/); const acts = await p.evaluate(ACTIONS);
          assert.equal(acts.length, 3, `three actions (${JSON.stringify(acts)})`);
          for (const a of acts) { assert.ok(a.ratio >= 4.5, `${scheme}: "${a.text}" contrast ${a.ratio.toFixed(2)}`); assert.equal(a.deco, 'none', `${scheme}: "${a.text}" is a button, not underlined text`); assert.ok(a.h >= 44, `${scheme}: "${a.text}" is ${a.h}px tall`); }
          assert.equal(new Set(acts.map(a => a.h)).size, 1, `${scheme}: the three actions are the same height (${acts.map(a => a.h)})`);
          await snapshot(p, `ia-destination-${scheme}`); assert.deepEqual(p.__errors, []);
        } finally { await p.context().close(); }
      }
    });

    await scenario('console and headers: no warnings or errors on any page, and the Permissions-Policy has only directives Chrome knows', async () => {
      const p = await newPage(); const warnings = []; p.on('console', m => { if (m.type() === 'warning') warnings.push(m.text()); });
      try {
        for (const path of ['/', '/latest/', '/briefing/', '/explore/', '/saved/', '/history/', '/live/', '/sources/', '/subscriptions/', '/preferences/']) {
          const r = await go(p, path); const pp = r.headers()['permissions-policy'] || ''; assert.doesNotMatch(pp, /interest-cohort/, `${path}: obsolete directive`); assert.match(pp, /camera=\(\)/, 'the other policies are kept');
        }
        await destination(p); await sleep(300); assert.deepEqual(p.__errors, [], 'no console errors'); assert.deepEqual(warnings, [], 'no console warnings');
      } finally { await p.context().close(); }
    });

    // ---- Visual regression (no paid service, no new dependency): representative screenshots of the fictional site at desktop and phone widths in both themes, a
    // layout fingerprint of each page compared with a committed baseline (positions within a tolerance, never pixels, so a font or Chrome change is not a failure),
    // and a computed-contrast check of every link and button on the Personal pages. Screenshots and the fingerprint file go to the report folder.
    await scenario('visual regression: fingerprints match the baseline, links and buttons are readable, and screenshots are kept for desktop and phone in both themes', async () => {
      const baselineFile = new URL('./fixtures/personal-visual-baseline.json', import.meta.url), baseline = existsSync(baselineFile) ? JSON.parse(readFileSync(baselineFile, 'utf8')) : null;
      const FP = () => { const q = x => document.querySelector(x), cs = (el, k) => el ? getComputedStyle(el)[k] : null, box = el => { if (!el) return null; const r = el.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y + scrollY), Math.round(r.width), Math.round(r.height)]; };
        return { h1: q('h1') ? q('h1').innerText.trim() : null, styled: document.styleSheets.length > 0, bodyBg: cs(document.body, 'backgroundColor'), bodyColor: cs(document.body, 'color'), h1Font: (cs(q('h1'), 'fontFamily') || '').split(',')[0], h1Size: cs(q('h1'), 'fontSize'), banner: box(q('.pbar')), main: box(q('main')), h1Box: box(q('h1')), over: document.documentElement.scrollWidth - document.documentElement.clientWidth, buttons: document.querySelectorAll('button').length, links: document.querySelectorAll('a').length }; };
      const LOW = () => { const parse = c => c.match(/[\d.]+/g).slice(0, 3).map(Number), lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }, lum = c => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
        const bgOf = el => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/rgba\(0, 0, 0, 0\)|transparent/.test(c)) return c; } return getComputedStyle(document.body).backgroundColor; };
        const out = []; for (const el of document.querySelectorAll('main a, main button, .pbar a, .pbar button')) { if (!el.checkVisibility || !el.checkVisibility()) continue; const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2 || !el.innerText.trim()) continue; const f = lum(parse(getComputedStyle(el).color)), b = lum(parse(bgOf(el))), ratio = (Math.max(f, b) + 0.05) / (Math.min(f, b) + 0.05); if (ratio < 4.5) out.push(`${el.tagName.toLowerCase()} "${el.innerText.trim().slice(0, 30)}" ${ratio.toFixed(2)}`); } return out; };
      const near = (a, b, t) => a === b || (Array.isArray(a) && Array.isArray(b) && a.every((v, i) => Math.abs(v - b[i]) <= (i < 2 ? t[0] : t[1]))), problems = [], fps = {}, lows = [];
      for (const [view, vp] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]]) for (const scheme of ['light', 'dark']) {
        const p = await newPage(vp, scheme);
        try {
          for (const [name, path] of [['home', '/'], ['briefing', '/briefing/'], ['saved', '/saved/'], ['subscriptions', '/subscriptions/'], ['topics', '/preferences/'], ['sources', '/sources/'], ['history', '/history/'], ['reading-now', '/live/']]) {
            if (name === 'briefing') await openBriefing(p); else await go(p, path);
            const key = `${name}|${view}|${scheme}`, fp = await p.evaluate(FP); fps[key] = fp; await snapshot(p, `vr-${name}-${view}-${scheme}`);
            if (!fp.styled || fp.over > 1) problems.push(`${key}: styled=${fp.styled} overflow=${fp.over}`);
            if (!['home', 'briefing'].includes(name)) for (const l of await p.evaluate(LOW)) lows.push(`${key}: ${l}`);
            const b = baseline && baseline[key]; if (b) {
              for (const k of ['h1', 'styled', 'bodyBg', 'bodyColor', 'h1Font', 'h1Size', 'buttons', 'links']) if (fp[k] !== b[k]) problems.push(`${key}: ${k} ${JSON.stringify(b[k])} -> ${JSON.stringify(fp[k])}`);
              for (const k of ['banner', 'main', 'h1Box']) if (!near(fp[k], b[k], [24, 80])) problems.push(`${key}: ${k} ${JSON.stringify(b[k])} -> ${JSON.stringify(fp[k])}`);
            }
          }
          if (view === 'desktop' && scheme === 'light') { await destination(p); await snapshot(p, 'vr-destination-desktop-light'); }
          if (view === 'phone' && scheme === 'dark') { await destination(p); await snapshot(p, 'vr-destination-phone-dark'); for (const l of await p.evaluate(LOW)) lows.push(`destination|phone|dark: ${l}`);
            await post('/api/subscribe', { sourceId: 'sample-local-keeper', on: false }); const r = await p.goto(s.url + '/', { waitUntil: 'load' }); assert.equal(r.status(), 503); await snapshot(p, 'vr-rebuilding-phone-dark'); const x = await probe(p); assert.ok(x.sheets > 0 && x.banner, 'the rebuilding page keeps its layout on a phone in the dark theme');
            await post('/api/subscribe', { sourceId: 'sample-local-keeper', on: true }); await s.idle(); }
        } finally { await p.context().close(); }
      }
      writeFileSync(join(REPORT, 'personal-visual-baseline.candidate.json'), JSON.stringify(fps, null, 1) + '\n'); for (const [k, v] of Object.entries(fps)) console.log(`VRFP ${k} ${JSON.stringify(v)}`);
      assert.deepEqual(lows, [], `links or buttons below 4.5:1 contrast: ${lows.slice(0, 8).join('; ')}`); assert.deepEqual(problems, [], problems.slice(0, 8).join('; '));
      if (!baseline) done.push('note: no committed visual baseline yet; the fingerprints of this run are in personal-visual-baseline.candidate.json');
    });

    // ---- Thin days on the homepage (refined direction C): with one source subscribed, and with nothing kept, the shared layout holds in both
    // themes at desktop and phone widths (no empty block, no sideways scrolling, the Personal banner and navigation kept), and screenshots are kept.
    await scenario('thin days: the homepage with one subscribed source, and with nothing kept, keeps the shared layout in both themes at desktop and phone widths', async () => {
      // earlier scenarios withdraw permissions, so the one source kept subscribed is whichever still has kept stories now
      const subscribed = Object.entries(loadUser(ctx).subscriptions).filter(([, v]) => v === true).map(([k]) => k);
      const keep = loadStore(ctx).items.map(i => i.source).find(id => subscribed.includes(id)); assert.ok(keep, 'a subscribed source with kept stories to keep');
      for (const id of subscribed.filter(k => k !== keep)) { await post('/api/subscribe', { sourceId: id, on: false }); await s.idle(); }
      const thin = async (label, expectStories) => {
        for (const [view, vp] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]]) for (const scheme of ['light', 'dark']) {
          const p = await newPage(vp, scheme);
          try {
            await go(p, '/');
            const r = await p.evaluate(() => { const kids = [...document.querySelectorAll('.home-main > *, .home-rail > *')].filter(e => getComputedStyle(e).display !== 'none');
              return { cols: !!document.querySelector('.home-cols'), h1: document.querySelectorAll('h1').length, over: document.documentElement.scrollWidth - document.documentElement.clientWidth, empties: kids.filter(e => !e.textContent.trim() && !e.querySelector('img,svg')).length, stories: document.querySelectorAll('.home-main a.hl').length, banner: !!document.querySelector('.pbar'), text: document.querySelector('.home-main') ? document.querySelector('.home-main').textContent.replace(/\s+/g, ' ').trim() : '' }; });
            const tag = `${label} ${view} ${scheme}`;
            assert.ok(r.cols && r.banner, `${tag}: the shared homepage layout and the Personal banner are present`);
            assert.equal(r.h1, 1, `${tag}: exactly one h1`); assert.ok(r.over <= 1, `${tag}: no sideways scrolling`); assert.equal(r.empties, 0, `${tag}: no empty block`);
            if (expectStories) assert.ok(r.stories > 0, `${tag}: the one subscribed source still shows its stories`); else { assert.equal(r.stories, 0, `${tag}: nothing is shown`); assert.match(r.text, /Nothing to read yet[\s\S]*Nothing is kept on this computer yet/, `${tag}: a plain explanation (U2: the home page's empty state)`); }
            await snapshot(p, `vr-home-${label}-${view}-${scheme}`);
          } finally { await p.context().close(); }
        }
      };
      await thin('thin', true);
      await post('/api/delete-retained', {}); await post('/api/subscribe', { sourceId: keep, on: false }); await s.idle();
      await thin('empty', false);
    });

    if (page.__errors.length) failures.push('page errors: ' + [...new Set(page.__errors)].join(' ; ').slice(0, 600));
  } finally { if (browser) await browser.close(); await s.close(); writeFileSync(join(REPORT, 'personal-interactions.json'), JSON.stringify({ done, failures, external }, null, 1)); console.log(done.join('\n')); for (const f of failures) console.log('FAILED> ' + f.replace(/\n/g, ' | ')); }
  assert.deepEqual(failures, [], failures.join('\n'));
});
