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
  const snapshot = async (page, name) => { const f = join(shots, `${name}.jpg`); await page.screenshot({ path: f, type: 'jpeg', quality: 62, fullPage: false }); if (LOG.some(x => name.startsWith(x))) { const b = readFileSync(f).toString('base64'); for (let o = 0, n = 0; o < b.length; o += 3000, n++) console.log(`SHOT ${name}.jpg ${n} ${b.slice(o, o + 3000)}`); console.log(`SHOTEND ${name}.jpg ${b.length}`); } };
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
      try { await page.waitForLoadState('load'); r = await page.goto(s.url + path, { waitUntil: 'load' }); await page.evaluate(() => document.fonts.ready); return r; }
      catch (e) { last = e; if (!/interrupted by another navigation|Execution context was destroyed|ERR_ABORTED/.test(String(e && e.message))) throw e; await sleep(400); }
    }
    throw last;
  };
  const text = page => page.evaluate(() => document.body.innerText);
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
      assert.match(t, /Observable Personal/); assert.match(t, /Fictional preview/); assert.doesNotMatch(t, /Demonstration|Removal requests/);
      assert.ok(await page.locator('.pbar [data-personal-refresh]').isVisible(), 'Refresh is visible'); assert.ok(await page.locator('.pbar a[href="/subscriptions/"]').isVisible(), 'Subscriptions is visible');
      assert.equal(await page.locator('footer a[href="/contact/"], footer a[href="/removal/"]').count(), 0);
      assert.match(await page.locator('[data-personal-status]').first().innerText(), /Last successful refresh/);
      const lead = await page.evaluate(() => { const a = document.querySelector('article[aria-labelledby="lead-h"]'); return a ? { kids: a.children.length, cols: getComputedStyle(a).gridTemplateColumns.trim().split(/\s+/).length } : null; });
      if (lead && lead.kids === 1) assert.equal(lead.cols, 1, 'a lead story with no image or side column fills the width');
      await snapshot(page, 'ia-home-desktop');
    });

    await scenario('refresh: the minimum interval is respected and shown; a later refresh reads the sources again', async () => {
      await go(page, '/'); const n = tr.requests.length; const r = await clickRefresh(page); assert.equal(r.ok, true);
      assert.equal(tr.requests.length, n, 'a manual refresh did not override the retrieval interval');
      const st = await (await page.request.get(s.url + '/api/state')).json(); assert.ok(Object.values(st.sources).some(x => x.refresh && x.refresh.status === 'skipped' && x.refresh.nextAllowedAt));
      clock += 31 * 60_000; await go(page, '/'); await clickRefresh(page); assert.ok(tr.requests.length > n, 'the sources were read again');
      await page.waitForLoadState('load'); assert.match(await page.locator('[data-personal-status]').first().innerText(), /Last successful refresh/);
    });

    await scenario('save and unsave: one Saved store; buttons, counts, list, article link and removal agree; nothing in browser storage', async () => {
      await go(page, '/'); const btn = page.locator('button[data-save]').first(); const key = await btn.getAttribute('data-save');
      await btn.click(); await until(() => btn.getAttribute('aria-pressed').then(v => v === 'true'), 'button pressed');
      await until(() => loadStore(ctx).bookmarks.length === 1, 'the bookmark in the server store');
      const keys = await page.evaluate(() => Object.keys(localStorage)); assert.ok(!keys.includes('obs.saved'), `no saved key in browser storage (${keys})`);
      assert.ok(!(await page.evaluate(() => JSON.stringify(Object.entries(localStorage)))).includes('Sample:'), 'no publisher wording in browser storage');
      await go(page, '/'); assert.equal(await page.locator(`button[data-save="${key}"]`).first().getAttribute('aria-pressed'), 'true', 'still saved after a reload');
      await go(page, '/explore/#saved'); assert.equal((await page.locator('[data-saved-count]').first().innerText()).trim(), '1');
      const link = page.locator('[data-saved-list] a').first(); assert.match(await link.getAttribute('href'), /^\/go\//);
      await snapshot(page, 'ia-saved-desktop');
      const [go302] = await Promise.all([page.waitForResponse(r => /\/go\//.test(r.url())), link.click()]);
      assert.equal(go302.status(), 302, 'the saved article link redirects'); assert.match(new URL(go302.headers().location).hostname, /\.example$/, 'the saved article opened its publisher page');
      await until(() => loadUser(ctx).history.length === 1, 'the read in the history');
      await go(page, '/explore/#saved'); await page.locator('[data-unsave]').first().click();
      await until(() => loadStore(ctx).bookmarks.length === 0, 'the bookmark removed'); assert.equal((await page.locator('[data-saved-count]').first().innerText()).trim(), '0');
    });

    await scenario('reading history: opening an article link records a read; the history page lists it; clearing empties it', async () => {
      await go(page, '/'); const href = await page.evaluate(() => { const m = JSON.parse(document.querySelector('meta[name="obs-links"]').content), a = [...document.querySelectorAll('a[href]')].find(x => m[x.href]); return a ? a.href : null; });
      assert.ok(href, 'a kept story links to its publisher from the home page');
      const before = loadUser(ctx).history.length;
      await Promise.all([page.waitForURL(u => !u.href.startsWith(s.url)), page.locator(`a[href="${href}"]`).first().click()]);
      await until(() => loadUser(ctx).history.length === before + 1, 'the read recorded');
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
      await go(page, '/subscriptions/'); await row().getByRole('button', { name: /Delete kept stories/ }).click();
      await until(() => !loadStore(ctx).items.some(i => i.source === 'sample-local-keeper'), 'that source\'s kept stories deleted'); await s.idle();
      await go(page, '/subscriptions/'); await page.getByRole('button', { name: /Delete all kept stories/ }).click();
      await until(() => loadStore(ctx).items.length === 0, 'everything deleted'); await s.idle();
      const r = await go(page, '/'); assert.equal(r.status(), 200, 'the site still opens with nothing kept');
      clock += 61 * 60_000; await clickRefresh(page); await until(() => loadStore(ctx).items.length > 0, 'stories fetched again');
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
      await until(async () => /need[s]? attention/.test(await page.locator('[data-personal-status]').first().innerText()), 'the failure on the status line');
      await go(page, '/sources/'); const t = await text(page); assert.match(t, /Sample Aero Desk[\s\S]*Could not be read/); assert.match(t, /Working/, 'other sources work');
      await snapshot(page, 'ia-sources-failure-desktop');
      assert.equal((await go(page, '/')).status(), 200, 'the reader works with a failed source');
      tr.feeds.set(url, good); clock += 61 * 60_000; await go(page, '/'); await clickRefresh(page);
      await until(async () => !/attention/.test(await page.locator('[data-personal-status]').first().innerText()), 'the status line recovering');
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
    if (page.__errors.length) failures.push('page errors: ' + [...new Set(page.__errors)].join(' ; ').slice(0, 600));
  } finally { if (browser) await browser.close(); await s.close(); writeFileSync(join(REPORT, 'personal-interactions.json'), JSON.stringify({ done, failures, external }, null, 1)); console.log(done.join('\n')); for (const f of failures) console.log('FAILED> ' + f.replace(/\n/g, ' | ')); }
  assert.deepEqual(failures, [], failures.join('\n'));
});
