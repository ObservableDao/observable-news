// The page holds its own automatic reload while a confirmation is open (patches.mjs, waitReady). That hold is in the browser only: this checks, in a real
// browser against the real build (CI only: PERSONAL_BUILD=1 PERSONAL_BROWSER=1), that while it is held the server still withdraws a permission, removes the
// withdrawn stories, retires the generation that showed them, refuses to open them, and deletes kept stories at once. Fictional data, a temporary preview
// home, and every address outside this computer is answered by the test itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { installNetworkGuard } from '../src/personal/app/guard.mjs';
import { initPreviewHome, loadStore, atomicWrite, rel, PREVIEW_PACK, PREVIEW_FEEDS } from '../src/personal/app/home.mjs';
import { previewTransport } from '../src/personal/app/feeds.mjs';
import { currentGeneration } from '../src/personal/app/build.mjs';
import { startServer } from '../src/personal/app/server.mjs';

const ON = process.env.PERSONAL_BUILD === '1' && process.env.PERSONAL_BROWSER === '1';
const NOW = Date.UTC(2026, 11, 5, 12, 0, 0);
const NAV = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', 'sec-fetch-user': '?1', 'sec-fetch-site': 'none' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, what, ms = 60000) => { const t0 = Date.now(); for (;;) { let v; try { v = await f(); } catch { v = false; } if (v) return v; if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`); await sleep(40); } };

test('P3-B5 a held page update does not hold back server-side withdrawal, generation retirement or deletion', { skip: !ON, timeout: 600_000 }, async () => {
  installNetworkGuard();
  const ctx = initPreviewHome(join(mkdtempSync(join(tmpdir(), 'obs-p3-hold-')), 'home'), { harness: true });
  const s = await startServer(ctx, { transport: previewTransport(JSON.parse(readFileSync(PREVIEW_PACK)), JSON.parse(readFileSync(PREVIEW_FEEDS)), NOW), now: () => NOW, autoStart: false, log: m => console.error('server:', m) });
  const external = []; let browser = null;
  const editConfig = fn => { const c = JSON.parse(readFileSync(join(ctx.home, rel.config), 'utf8')); fn(id => c.sources.find(x => x.id === id)); atomicWrite(ctx, rel.config, c); };
  const gen = () => (currentGeneration(ctx) || {}).id || null;
  try {
    await s.refresh(); await s.idle(); await s.idle();
    const kept = loadStore(ctx).items, withdrawn = kept.find(i => i.source === 'sample-grouping-ok' && /^[A-Za-z0-9 :.,-]+$/.test(i.headline) && !kept.some(o => o.source !== i.source && o.headline === i.headline));   // a headline no other source also published
    assert.ok(withdrawn, 'a kept story from the source whose permission will be withdrawn');

    const pw = createRequire(join(ctx.home, 'build/site/package.json'))('playwright-core');
    const executablePath = process.env.CHROME_PATH || (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);
    browser = await pw.chromium.launch({ executablePath, channel: executablePath ? undefined : 'chrome', args: ['--no-sandbox'] });
    const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    await c.route(url => new URL(url).hostname !== '127.0.0.1', r => { external.push(r.request().url()); r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>stand-in</title>' }); });
    const page = await c.newPage();
    const api = (path, data) => data === undefined ? c.request.get(s.url + path, { headers: NAV }) : c.request.post(s.url + path, { headers: { 'x-obs-token': s.token, 'content-type': 'application/json' }, data });
    const held = () => page.evaluate(() => ({ t: performance.timeOrigin, open: [...document.querySelectorAll('[data-confirm]')].some(g => !g.hidden), note: [...document.querySelectorAll('.pnote')].map(n => n.textContent).join(' | ') }));

    // 1. Hold an update: a change rebuilds the pages, and a deletion confirmation is opened before they are ready.
    await page.goto(s.url + '/subscriptions/', { waitUntil: 'load' }); const doc = await page.evaluate(() => performance.timeOrigin);
    const row = page.locator('.saved-row', { hasText: 'Sample Local Keeper' });
    await row.getByRole('button', { name: /^Subscribed$/ }).click();
    await row.getByRole('button', { name: /^Delete kept stories$/ }).click();
    await s.idle(); await s.idle();
    const h0 = await until(async () => { const x = await held(); return /confirm or cancel/.test(x.note) ? x : false; }, 'the page to say it is holding its update', 30000);
    assert.equal(h0.t, doc, 'the page is held, not replaced'); assert.equal(h0.open, true, 'the confirmation is still open');

    // 2. While it is held: withdraw a permission. The server stops serving the material, removes it and retires the generation that showed it.
    const g1 = gen();
    editConfig(get => { const t = get('sample-grouping-ok'); t.permissions.store = { ...t.permissions.store, withdrawnAt: '2026-12-05' }; });
    await api('/');                                           // any request makes the running server read the changed configuration
    await until(() => !loadStore(ctx).items.some(i => i.source === 'sample-grouping-ok'), 'the withdrawn source\'s stories removed from the store', 30000);
    assert.equal((await api(`/go/${encodeURIComponent(withdrawn.id)}`)).status(), 404, 'a withdrawn story no longer opens');
    await s.idle(); await s.idle();
    await until(() => gen() !== g1, 'the generation that showed the withdrawn stories retired and replaced', 60000);
    const home = await (await api('/')).text(); assert.ok(!home.includes(withdrawn.headline), 'the server\'s pages no longer carry the withdrawn headline');
    const h1 = await held(); assert.equal(h1.t, doc, 'the person\'s page is still the held one'); assert.equal(h1.open, true, 'and the confirmation is still open');

    // 3. While it is held: delete every kept story through the API. The deletion is complete when the request returns.
    assert.equal((await api('/api/delete-retained', {})).status(), 200);
    assert.equal(loadStore(ctx).items.length, 0, 'nothing kept as soon as the deletion request returns');
    const h2 = await held(); assert.equal(h2.t, doc); assert.equal(h2.open, true);

    // 4. Cancel: the page now updates once, with every confirmation closed and no withdrawn wording.
    await row.getByRole('button', { name: /^Cancel$/ }).click();
    const after = await until(async () => { const x = await held().catch(() => null); return x && x.t !== doc && !x.open ? x : false; }, 'the page to update after Cancel', 60000);
    assert.ok(after);
    await page.waitForLoadState('load'); assert.ok(!(await page.evaluate(() => document.body.innerText)).includes(withdrawn.headline), 'the updated page has no withdrawn wording');
    await c.close();
  } finally { if (browser) await browser.close(); await s.close(); }
  assert.deepEqual(external, [], 'nothing was requested outside this computer');
});
