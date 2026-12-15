// Refresh on open (15 December 2026) in a real browser. Used by RB-ROO (CI: the actual build and Chrome) with a standing session that `start` has just
// opened with Refresh on open on, while its opening Refresh is still collecting from slow fictional servers. Checks:
//   R1  the first window shows the Refresh in progress and starts nothing; the stories it collects appear on the home page in place (U2), no reload;
//   R2  Details distinguishes the setting (on, for N sources), what this session did (started with one Refresh) and what it collected;
//   R3  twenty-plus reloads, navigations, Back and Forward, the page's own checks, new tabs and a second window: no request and no attempt;
//   R4  Turn off in Details, from the keyboard: the words change in place, the focus stays on them, nothing reloads or is requested, the setting is
//       gone; Sources then has nothing to turn off, and no page has a control that turns it on.
// Fictional stories only. The page is asked to check at once through its Back/Forward handler (pageshow with persisted: true).
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { logShot } from '../scripts/personal-frame-shots.mjs';

export async function rooBrowserChecks({ browser, base, s, net, opening, settingExists, storyText, out = null, label = 'roo', log = () => {}, logShots = !!process.env.LOG_SHOTS }) {
  const done = [], errors = [];
  const open = async (w = 1280) => { const c = await browser.newContext({ viewport: { width: w, height: w <= 420 ? 844 : 900 }, reducedMotion: 'reduce' }); await c.route(u => !String(u).startsWith(base), r => r.abort()); return c; };
  const watch = page => { const navs = []; page.on('framenavigated', f => { if (f === page.mainFrame()) navs.push(f.url()); }); page.on('pageerror', e => errors.push(String(e))); return navs; };
  const poke = page => page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  const shot = async (page, name) => { if (!out) return; mkdirSync(out, { recursive: true }); const f = join(out, `${label}-${name}.jpg`); await page.screenshot({ path: f, type: 'jpeg', quality: 70 }); if (logShots) logShot(f, `${label}-${name}`); };
  const c1 = await open(), page = await c1.newPage(), navs = watch(page);
  try {
    // R1
    const refreshingAtOpen = !!s.session.refreshing;
    await page.goto(base + '/', { waitUntil: 'load' });
    const short = await page.locator('.pbar [data-obs="short"]').first().textContent();
    if (refreshingAtOpen) assert.equal(short, 'Refreshing news…', 'R1: the first window shows the opening Refresh in progress');
    const n0 = navs.length;
    await opening;
    await page.waitForFunction(t => document.body.innerText.includes(t), storyText, { timeout: 30_000 });
    assert.equal(navs.length, n0, 'R1: the collected stories appeared on the home page without a reload');
    await page.waitForFunction(() => /^Refreshed /.test((document.querySelector('.pbar [data-obs="short"]') || {}).textContent || ''), null, { timeout: 15_000 });
    done.push(`R1 first window (${refreshingAtOpen ? 'opened during the opening Refresh' : 'opened after it'}): progress, then the stories in place`);
    // R2
    await page.locator('.pbar details summary').first().click();
    const roo = page.locator('.pbar [data-obs="roo"]').first();
    assert.match(await roo.innerText(), /^Refresh on open: on, for \d+ sources?\. Starting Observable counts as one press of Refresh; nothing is collected later on its own\. This session pressed Refresh once when it started\./, 'R2: the setting and what this session did');
    assert.match(await page.locator('.pbar .pbar-panel').first().innerText(), /Refresh on open: refreshed \d+ of \d+ eligible sources?/, 'R2: what the opening Refresh collected');
    await shot(page, 'details-1280');
    const m = await open(390), mp = await m.newPage(); watch(mp); await mp.goto(base + '/', { waitUntil: 'load' }); await mp.locator('.pbar details summary').first().click(); await shot(mp, 'details-390');
    const fit = await mp.evaluate(() => { const b = document.querySelector('.pbar [data-roo-off]'), r = b && b.getBoundingClientRect(); return { overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, button: r ? [Math.round(r.width), Math.round(r.height)] : null }; });
    assert.ok(fit.overflow <= 1 && fit.button && fit.button[1] >= 32, `R2: the control fits at 390 px (${JSON.stringify(fit)})`); await m.close();
    await page.locator('.pbar details summary').first().click();
    done.push('R2 Details: setting, this session, and what was collected');
    // R3
    const sent = net.log.length, attemptAt = s.session.latestAttempt && s.session.latestAttempt.at; let loads = 0;
    for (let i = 0; i < 5; i++) { await page.reload({ waitUntil: 'load' }); loads++; }
    for (const p of ['/live/', '/sources/', '/saved/', '/latest/', '/']) { await page.goto(base + p, { waitUntil: 'load' }); loads++; }
    await page.goBack({ waitUntil: 'load' }); await page.goBack({ waitUntil: 'load' }); await page.goForward({ waitUntil: 'load' }); loads += 3;
    for (let i = 0; i < 3; i++) await poke(page);
    for (let i = 0; i < 5; i++) { const t = await c1.newPage(); watch(t); await t.goto(base + ['/', '/live/', '/sources/', '/saved/', '/'][i], { waitUntil: 'load' }); loads++; await poke(t); await t.close(); }
    const c2 = await open(); for (const p of ['/', '/live/', '/sources/']) { const w = await c2.newPage(); watch(w); await w.goto(base + p, { waitUntil: 'load' }); loads++; await poke(w); } await new Promise(r => setTimeout(r, 2000)); await c2.close();
    assert.ok(loads >= 20, `R3: ${loads} page loads`);
    assert.equal(net.log.length, sent, `R3: ${loads} loads, Back and Forward, page checks, new tabs and a second window requested nothing`);
    assert.equal(s.session.latestAttempt && s.session.latestAttempt.at, attemptAt, 'R3: and made no attempt');
    done.push(`R3 ${loads} loads, tabs and a second window: no request`);
    // R4
    await page.goto(base + '/', { waitUntil: 'load' }); const n4 = navs.length;
    await page.locator('.pbar details summary').first().click();
    await page.locator('.pbar [data-roo-off]').first().focus(); await page.keyboard.press('Enter');
    await page.waitForFunction(() => /^Refresh on open: off\./.test((document.querySelector('.pbar [data-obs="roo"]') || {}).textContent || ''), null, { timeout: 10_000 });
    assert.equal(await page.evaluate(() => !!document.activeElement && document.activeElement.getAttribute('data-obs') === 'roo'), true, 'R4: the focus stays on the words');
    assert.equal(await page.evaluate(() => document.querySelector('.pbar details').open), true, 'R4: Details stays open');
    assert.equal(await page.locator('[data-roo-off]').count(), 0, 'R4: nothing left to turn off'); assert.equal(navs.length, n4, 'R4: no reload');
    assert.equal(settingExists(), false, 'R4: the setting is gone'); assert.equal(net.log.length, sent, 'R4: nothing requested');
    await poke(page); await page.waitForTimeout(500); assert.match(await page.locator('.pbar [data-obs="roo"]').first().innerText(), /^Refresh on open: off\./, 'R4: the next check agrees');
    await page.goto(base + '/sources/', { waitUntil: 'load' });
    assert.match(await page.locator('#refresh-on-open').innerText(), /^Refresh on open: off\./); assert.equal(await page.locator('[data-roo-off]').count(), 0);
    for (const p of ['/', '/sources/', '/live/']) { await page.goto(base + p, { waitUntil: 'load' }); assert.equal(await page.evaluate(() => /Turn on/.test(document.body.innerText) || !!document.querySelector('[data-roo-on]')), false, `R4: ${p} has no control that turns it on`); }
    done.push('R4 Turn off from the keyboard: in place, focus kept, setting removed, nothing requested');
    assert.deepEqual(errors, [], 'no script error');
    log(`ROO browser checks: ${done.join('; ')}`);
    return done;
  } finally { await c1.close(); }
}
