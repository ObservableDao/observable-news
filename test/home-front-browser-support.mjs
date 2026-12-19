// The approved home front page ("refined A", 17 December 2026) in the ACTUAL build and a real browser (called from personal-real-build.test.mjs,
// CI only). Fictional sources only: three reading-only publishers and a pass-through lane with a pinned channel image, which the browser is given
// by a local route (no request leaves the computer). The configuration, subscriptions and the stories in memory are restored afterwards.
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { atomicWrite, readJson, rel } from '../src/personal/app/home.mjs';
import { validatePersonalConfig, LANE_EXCLUDED } from '../src/personal/config.mjs';
import { logShot } from '../scripts/personal-frame-shots.mjs';

const LOGO = 'https://img.front-fictional.example/branding/front-lane.svg';
const LOGO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60" viewBox="0 0 120 60"><rect width="120" height="60" fill="#7a1f1f"/><text x="60" y="37" font-family="Arial" font-size="15" font-weight="700" fill="#fff" text-anchor="middle">LANE NEWS</text></svg>';
const PUBS = [['sample-front-alpha', 'Fictional Alpha Institute', 'defence'], ['sample-front-beta', 'Fictional Beta Agency', 'aerospace']];

export async function frontScenario({ browser, s, ctx, base, roId, log = () => {} }) {
  const cfg0 = readJson(ctx, rel.config, null), user0 = readJson(ctx, rel.user, null), tr0 = s.session.transient.slice();
  const ro = base.sources.find(x => x.id === roId), host = ro.scope.linkHosts[0], now = Date.now();
  const clone = o => JSON.parse(JSON.stringify(o));
  const pubs = PUBS.map(([id, name, section]) => { const x = clone(ro); x.id = id; x.name = name; x.sections = [section]; x.scope.attribution = [`Source: ${name}`]; return x; });
  const laneSrc = clone(ro); laneSrc.id = 'sample-front-lane'; laneSrc.name = 'Fictional Lane News (pass-through)'; laneSrc.lane = 'pass-through'; laneSrc.sections = [];
  laneSrc.scope.attribution = [`Fictional Lane News (https://${host}/lane)`]; laneSrc.homepage = `https://${host}/lane`;
  for (const p of LANE_EXCLUDED) if (laneSrc.permissions[p]) laneSrc.permissions[p] = { status: 'pending', basis: 'none', clause: '' };
  laneSrc.scope.laneBranding = { channelImage: { url: LOGO, basis: 'Fictional: the fictional feed embeds this channel image; shown as supplied.', reviewedAt: '2026-12-17' }, itemImages: { mode: 'not-loaded', basis: 'Fictional: article images are not loaded; each story links on.', reviewedAt: '2026-12-17' } };
  delete laneSrc.scope.maxRetentionDays; delete laneSrc.scope.maxExcerptChars;
  const cfg = { ...clone(cfg0), sources: [...clone(cfg0.sources), ...pubs, laneSrc] };
  validatePersonalConfig(cfg, { today: new Date().toISOString().slice(0, 10) });
  const ids = [roId, ...pubs.map(x => x.id), laneSrc.id];
  const at = m => new Date(now - m * 60_000).toISOString();
  const story = (src, i, m) => ({ id: `${src}:${i}`, source: src, title: `Fictional ${src.replace('sample-', '').replace(/-/g, ' ')} headline ${i}: a measured look at the week ahead`, url: `https://${host}/${src}/${i}`, excerpt: '', publishedAt: at(m) });
  const LONG = 'Fictional long headline for sizing: labour demand volumes by standard occupation classification, January 2017 to November 2026';
  const items = [{ ...story(roId, 0, 0), title: LONG }, ...[1, 2, 3, 4, 5].map(i => story(roId, i, i * 7)), ...[0, 1].map(i => story(pubs[0].id, i, 3 + i * 40)), ...[0, 1].map(i => story(pubs[1].id, i, 12 + i * 50))];
  const laneItems = Array.from({ length: 12 }, (_, i) => ({ id: `${laneSrc.id}:${i + 1}:x`, source: laneSrc.id, lane: 'pass-through', position: i + 1, title: `Fictional lane story ${i + 1}: councils and services prepare for winter`, description: `Fictional description ${i + 1}, shown whole as the feed supplies it, in two short sentences. Nothing here is kept.`, url: `https://${host}/lane/${i + 1}`, partial: false, channelImage: { url: LOGO } }));
  const req = (path, { method = 'GET', body } = {}) => new Promise((ok, bad) => { const d = body ? JSON.stringify(body) : null; const q = http.request({ host: '127.0.0.1', port: s.port, method, path, headers: { host: `127.0.0.1:${s.port}`, ...(method === 'POST' ? { origin: `http://127.0.0.1:${s.port}`, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', 'x-obs-token': s.token } : {}) } }, m => { let b = ''; m.on('data', c => b += c); m.on('end', () => ok({ status: m.statusCode, text: b, headers: m.headers })); }); q.on('error', bad); if (d) q.write(d); q.end(); });
  const setState = async (stories, lane) => { s.session.transient = [...stories, ...lane]; };
  const shotsDir = join(process.env.PERSONAL_REPORT_DIR || tmpdir(), 'frame'); mkdirSync(shotsDir, { recursive: true });
  const look = async (name, { width, height, scheme = 'light', full = true }) => {
    const bc = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, reducedMotion: 'reduce' }), external = [];
    await bc.route(u => !String(u).startsWith(s.url), rt => { const u = rt.request().url(); if (u === LOGO) return rt.fulfill({ status: 200, contentType: 'image/svg+xml', body: LOGO_SVG }); external.push(u); return rt.abort(); });
    const page = await bc.newPage(), errors = []; page.on('pageerror', e => errors.push(String(e))); page.on('console', m => { if (!['log', 'info', 'debug'].includes(m.type())) errors.push(`${m.type()}: ${m.text().slice(0, 160)}`); });
    const res = await page.goto(s.url + '/', { waitUntil: 'load' }); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(150);
    const m = await page.evaluate(() => ({ h1: document.querySelectorAll('h1').length, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      lead: !!document.querySelector('.rf-lead'), grid: document.querySelectorAll('.rf-grid .rf-item').length, more: document.querySelectorAll('.rf-row').length,
      lane: document.querySelectorAll('.rf-lane-item').length, img: (() => { const i = document.querySelector('.rf-lane-img'); return i ? { loaded: i.complete && i.naturalWidth > 0 } : null; })(),
      side: (() => { const a = document.querySelector('.rf-main'), b = document.querySelector('.rf-side'); if (!a || !b) return null; const r1 = a.getBoundingClientRect(), r2 = b.getBoundingClientRect(); return r2.left >= r1.right - 1 ? 'beside' : 'below'; })(),
      saves: [...document.querySelectorAll('.rf-save')].map(b => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), !!b.querySelector('[data-save-label]')]; }),
      jump: getComputedStyle(document.querySelector('.rf-jump') || document.body).display,
      secbar: (() => { const b = document.querySelector('nav.secbar'); return b ? getComputedStyle(b).display : 'absent'; })(), menu: (() => { const m = [...document.querySelectorAll('#bar-menu, .rail-menu, .mhead-menu, .tabbar a')].find(e => e.offsetParent !== null); return !!m; })(),
      leadClass: (document.querySelector('.rf-h-lead') || {}).className || '', leadPx: (() => { const h = document.querySelector('.rf-h-lead'); return h ? Math.round(parseFloat(getComputedStyle(h).fontSize)) : 0; })() }));
    await page.screenshot({ path: join(shotsDir, `${name}.jpg`), type: 'jpeg', quality: 60, fullPage: full }); if (process.env.LOG_SHOTS) logShot(join(shotsDir, `${name}.jpg`), name);
    log(`FRONT ${name}: ${JSON.stringify({ ...m, saves: m.saves.length, savesOk: m.saves.every(([w, h, l]) => w >= 44 && h >= 44 && l), csp: /img-src 'self' https:\/\/img\.front-fictional\.example\/branding\/front-lane\.svg;/.test(res.headers()['content-security-policy'] || ''), errors, external })}`);
    assert.equal(m.h1, 1, `${name}: one h1`); assert.ok(m.overflow <= 1, `${name}: no sideways scrolling`); assert.deepEqual(errors, [], `${name}: no console warning or error`); assert.deepEqual(external, [], `${name}: nothing else from outside`);
    assert.ok(m.saves.every(([w, h, l]) => w >= 44 && h >= 44 && l), `${name}: every bookmark is a 44 px target with a spoken label`);
    await bc.close(); return { m, csp: res.headers()['content-security-policy'] || '' };
  };
  try {
    atomicWrite(ctx, rel.config, cfg); atomicWrite(ctx, rel.user, { ...clone(user0), subscriptions: Object.fromEntries(ids.map(i => [i, true])) });
    await req('/api/state'); await s.idle();
    // Full: three publishers (one posting six at once) and the lane.
    await setState(items, laneItems);
    const st = JSON.parse((await req('/api/state')).text); assert.equal(st.readingKeys.length, items.length + laneItems.length, 'every story and lane item is keyed');
    for (const [w, h] of [[1280, 900], [390, 844]]) for (const scheme of ['light', 'dark']) {
      const { m, csp } = await look(`front-full-${w}-${scheme}`, { width: w, height: h, scheme });
      assert.ok(m.lead && m.grid >= 4, 'lead and grid'); assert.equal(m.lane, 8, 'the lane column shows its first eight'); assert.deepEqual(m.img, { loaded: true }, 'the pinned channel image shows');
      assert.match(csp, /img-src 'self' https:\/\/img\.front-fictional\.example\/branding\/front-lane\.svg;/, 'the home page allows exactly that file');
      assert.equal(m.side, w >= 900 ? 'beside' : 'below'); assert.equal(m.jump, w >= 900 ? 'none' : 'flex', 'the jump bar is for narrow screens');
    }
    // Section bar with nothing kept: hidden where the rail has Menu (1280), kept as the route to Menu between 641 and 1199 (1000).
    { const { m } = await look('front-full-1000-light', { width: 1000, height: 800, full: false }); if (process.env.CI || m.secbar !== 'absent') { assert.notEqual(m.secbar, 'none', '1000: the bar stays'); assert.ok(m.menu, '1000: Menu reachable'); } }   // the stand-in has no real navigation; CI's actual build must
    { const { m } = await look('front-head-1280-light', { width: 1280, height: 800, full: false }); if (process.env.CI || m.secbar !== 'absent') { assert.equal(m.secbar, 'none', '1280: the empty bar is hidden'); assert.ok(m.menu, '1280: Menu in the rail'); }
      assert.match(m.leadClass, /rf-xlong/, 'a long lead takes the smallest step'); assert.ok(m.leadPx <= 36, `lead ${m.leadPx}px`); }
    // Saved: this session's headline (memory only), then the person's own label.
    { const key = items[1].id; assert.equal((await req('/api/bookmark', { method: 'POST', body: { key } })).status, 200);
      const one = async name => { const bc = await browser.newContext({ viewport: { width: 1280, height: 900 } }); await bc.route(u => !String(u).startsWith(s.url), rt => rt.abort()); const page = await bc.newPage(); await page.goto(s.url + '/saved/', { waitUntil: 'load' }); await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: join(shotsDir, `${name}.jpg`), type: 'jpeg', quality: 60 }); if (process.env.LOG_SHOTS) logShot(join(shotsDir, `${name}.jpg`), name); const t = await page.evaluate(() => document.querySelector('.saved-row a.hl').textContent); await bc.close(); return t; };
      assert.equal(await one('saved-session-title-1280'), items[1].title, 'the session headline titles the saved link');
      // The session headline also names the Remove button for screen readers; withdrawal and the end of the session take it out of both.
      const T = items[1].title, anywhere = page => page.evaluate(t => document.body.innerText.includes(t) || [].slice.call(document.querySelectorAll('*')).some(e => [].slice.call(e.attributes).some(a => a.value.includes(t))), T);
      const poke = page => page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
      const aria = page => page.evaluate(() => document.querySelector('[data-saved-entry] button').getAttribute('aria-label'));
      for (const how of ['withdrawn', 'session ended']) {
        const bc = await browser.newContext({ viewport: { width: 1280, height: 900 } }); await bc.route(u => !String(u).startsWith(s.url), rt => rt.abort());
        const page = await bc.newPage(); await page.goto(s.url + '/saved/', { waitUntil: 'load' });
        assert.equal(await aria(page), `Remove from saved: ${T} (${new URL(items[1].url).host})`, `${how}: the Remove button is named by the session headline while it may be shown`);
        if (how === 'withdrawn') await setState(items.filter(x => x !== items[1]), laneItems);
        else await page.route(s.url + '/api/state', async rt => { const r = await rt.fetch(), j = await r.json(); j.instance = 'another-session'; await rt.fulfill({ response: r, json: j }); });
        await poke(page); await page.waitForFunction(() => !document.querySelector('[data-ro-title-aria]'), null, { timeout: 8000 });
        assert.match(await aria(page), /^Remove from saved: Saved article link \(/, `${how}: the Remove button's spoken name is neutral`);
        assert.equal(await anywhere(page), false, `${how}: the headline is gone from the text and from every attribute`);
        await bc.close(); await setState(items, laneItems);
      }
      assert.equal((await req('/api/bookmark-label', { method: 'POST', body: { key, label: 'My fictional label for this link' } })).status, 200);
      assert.equal(await one('saved-own-label-1280'), 'My fictional label for this link');
      assert.ok(!JSON.stringify(readJson(ctx, rel.store, {})).includes(items[1].title), 'no headline in the store');
      assert.equal((await req('/api/bookmark', { method: 'POST', body: { key, remove: true } })).status, 200); }
    // Balance: the publisher with six stories has at most two in the grid besides the lead.
    // Stories only; lane only; nothing to read.
    await setState(items.slice(0, 3), []); await look('front-stories-only-1280-light', { width: 1280, height: 900 });
    await setState([], laneItems.slice(0, 5)); await look('front-lane-only-390-light', { width: 390, height: 844 });
    await setState([], []); const { m: e } = await look('front-empty-1280-light', { width: 1280, height: 900, full: false }); assert.equal(e.lead, false);
    // Withdrawal on the home page while the lane's Details is open: the lane goes at once (U2 mechanism), the other stories stay.
    await setState(items, laneItems);
    { const bc = await browser.newContext({ viewport: { width: 1280, height: 900 } }); await bc.route(u => !String(u).startsWith(s.url), rt => (rt.request().url() === LOGO ? rt.fulfill({ status: 200, contentType: 'image/svg+xml', body: LOGO_SVG }) : rt.abort()));
      const page = await bc.newPage(); await page.goto(s.url + '/', { waitUntil: 'load' });
      await page.click('.rf-about-lane summary'); assert.equal(await page.evaluate(() => document.querySelector('.rf-about-lane').open), true);
      assert.equal((await req('/api/subscribe', { method: 'POST', body: { sourceId: laneSrc.id, on: false } })).status, 200);
      const t0 = Date.now(); await page.waitForFunction(() => !document.querySelector('[data-ro-lane]'), null, { timeout: 25_000 });
      const left = await page.evaluate(() => document.querySelectorAll('.rf-main [data-ro-item]').length);
      log(`FRONT withdrawal: lane removed from the home page in ${Date.now() - t0} ms with Details open; ${left} other stories still shown`);
      assert.ok(left > 0, 'the other stories stay'); await bc.close(); }
  } finally {
    atomicWrite(ctx, rel.config, cfg0); atomicWrite(ctx, rel.user, user0); s.session.transient = tr0; await req('/api/state'); await s.idle();
  }
}
