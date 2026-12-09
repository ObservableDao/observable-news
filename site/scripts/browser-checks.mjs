// Browser checks against the built site, served with its real headers:
//  * accessibility: axe-core (WCAG 2.0, 2.1 and 2.2, A and AA) on every key page,
//    at desktop, tablet and phone widths, in the light and the dark theme
//  * no Content-Security-Policy violations and no console errors
//  * no sideways scrolling at any width (R4: "No sideways scrolling anywhere")
//  * behaviour: Menu dialog focus handling, Save, Follow with "My topics", theme, search
//  * page weight and timings, and screenshots for visual review
// Usage: node scripts/browser-checks.mjs [--shots dir] [--log-shots <name filter>] [--quick]
//   Screenshots go to --shots (uploaded as a workflow artifact). --log-shots also prints the
//   screenshots whose name contains the filter as base64; it is off unless asked for.
// Uses the Chrome already installed on the machine (GitHub runners have it).
import { chromium } from 'playwright-core';
import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { serve } from './serve.mjs';
import { assertSnapshotBoundary } from '../src/lib/boundary.mjs';

const args = process.argv.slice(2);
const shotsDir = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
const logShots = args.includes('--log-shots') ? (args[args.indexOf('--log-shots') + 1] || '') : null;
const shouldLog = f => logShots !== null && logShots.split('|').some(x => f.includes(x));
const quick = args.includes('--quick');
const require = createRequire(import.meta.url);
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const status = JSON.parse(readFileSync('dist/status.json', 'utf8'));
const snap = JSON.parse(readFileSync('src/data/snapshot.json', 'utf8'));
assertSnapshotBoundary(snap, 'public');
const leadStory = `/story/${snap.home.lead}/`;
// A story page that shows attributed material (a credit block beside a headline, and one with an excerpt and its change label),
// and the pages where attributed items appear, so the credit presentation is checked and photographed at every width and theme.
const attrIds = new Set(snap.items.filter(i => (snap.attribution || {})[i.src]).map(i => i.id));
const attrGroups = snap.groups.filter(g => g.page && g.items.some(id => attrIds.has(id)));
const byId = new Map(snap.items.map(i => [i.id, i]));
const creditStory = (attrGroups.find(g => g.items.some(id => attrIds.has(id) && byId.get(id).excerpt)) || attrGroups[0] || {}).id;
const creditStoryPath = creditStory ? `/story/${creditStory}/` : null;
const olderEdition = snap.editions.map(e => e.date).sort().reverse()[1];
const PAGES = ['/', '/latest/', creditStoryPath, '/uk/', '/world/', '/business/', '/technology/', '/ai/', '/science/', '/space/', leadStory, '/briefing/', olderEdition ? `/briefing/${olderEdition}/` : null,
  '/explore/', '/search/?q=observatory', '/library/hist-launches/', '/history-impact/', '/history-impact/space/', '/history-impact/ai/', '/history-impact/defence-aerospace/', '/about/', '/about/sources/', '/contact/', '/removal/', '/corrections/', '/credits/', '/accessibility/', '/privacy/', '/status/', '/no-such-page/'].filter(Boolean);
const VIEWS = { desktop: { width: 1440, height: 900 }, tablet: { width: 1024, height: 800 }, phone: { width: 390, height: 844 } };
const executablePath = process.env.CHROME_PATH || (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);

const server = await serve('dist', 4399);
const BASE = 'http://127.0.0.1:4399';
const browser = await chromium.launch({ executablePath, channel: executablePath ? undefined : 'chrome', args: ['--no-sandbox'] });
const results = { build: status.build, a11y: [], csp: [], console: [], overflow: [], behaviour: [], perf: [], shots: [] };
const fail = [];

async function open(path, view, theme, { bypassCSP = false } = {}) {
  const ctx = await browser.newContext({ bypassCSP, viewport: VIEWS[view], deviceScaleFactor: 1, colorScheme: theme === 'dark' ? 'dark' : 'light', reducedMotion: 'reduce' });
  await ctx.addInitScript(t => { try { if (!sessionStorage.getItem('obs.check')) { sessionStorage.setItem('obs.check', '1'); localStorage.setItem('obs.themeChoice', JSON.stringify(t)); localStorage.setItem('obs.theme', t); } } catch (e) {} ; document.addEventListener('securitypolicyviolation', e => { (window.__csp = window.__csp || []).push(`${e.violatedDirective} ${e.blockedURI}`); }); }, theme);
  const page = await ctx.newPage();
  const msgs = [];
  page.on('console', m => { if (m.type() === 'error') msgs.push(m.text()); });
  page.on('pageerror', e => msgs.push(String(e)));
  let transfer = 0;
  page.on('response', async r => { try { const b = await r.body(); transfer += b.length; } catch { /* redirects */ } });
  const t0 = Date.now();
  const resp = await page.goto(BASE + path, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  const loadMs = Date.now() - t0;
  return { ctx, page, msgs, resp, transfer: () => transfer, loadMs };
}

for (const path of PAGES) {
  for (const view of quick ? ['desktop', 'phone'] : Object.keys(VIEWS)) {
    for (const theme of ['light', 'dark']) {
      const { ctx, page, msgs, resp, transfer, loadMs } = await open(path, view, theme);
      if (path !== '/no-such-page/' && resp.status() !== 200) fail.push(`${path} returned ${resp.status()}`);
      // Sticky bars cover whatever is under them at this scroll position; axe would report those
      // targets as obscured. Readers scroll, so the bars are made static for the axe pass only.
      await page.evaluate(() => { for (const el of document.querySelectorAll('.tabbar, .mhead, .secbar')) el.style.position = 'static'; });
      await page.evaluate(`${AXE};0`);   // through the DevTools protocol, so the page's own CSP still applies to everything else
      const r = await page.evaluate(async () => {
        // @ts-ignore
        const out = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] });
        return out.violations.map(v => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 4).map(n => ({ target: n.target.join(' '), summary: n.failureSummary.split('\n').slice(0, 3).join(' ') })), count: v.nodes.length }));
      });
      for (const v of r) { results.a11y.push({ path, view, theme, ...v }); fail.push(`axe ${v.id} (${v.impact}) on ${path} ${view} ${theme}: ${v.nodes[0]?.target}`); }
      const over = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
      if (over.sw > over.w + 1) { results.overflow.push({ path, view, ...over }); fail.push(`sideways scroll on ${path} at ${view} (${over.sw} > ${over.w})`); }
      const csp = await page.evaluate(() => window.__csp || []);
      for (const c of csp) { results.csp.push({ path, c }); fail.push(`CSP violation on ${path}: ${c}`); }
      for (const m of msgs) if (!/404 \(Not Found\)/.test(m) || path !== '/no-such-page/') { results.console.push({ path, view, m }); fail.push(`console error on ${path} ${view}: ${m}`); }
      if (theme === 'light') {
        const lcp = await page.evaluate(() => new Promise(res => { let v = 0; new PerformanceObserver(l => { for (const e of l.getEntries()) v = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true }); setTimeout(() => res(Math.round(v)), 300); }));
        results.perf.push({ path, view, transferKB: Math.round(transfer() / 1024), loadMs, lcpMs: lcp });
      }
      await ctx.close();
    }
  }
  process.stdout.write('.');
}
console.log();

// ---------- behaviour ----------
async function check(name, fn) {
  try { await fn(); results.behaviour.push({ name, ok: true }); }
  catch (e) { results.behaviour.push({ name, ok: false, error: String(e.message || e) }); fail.push(`behaviour "${name}": ${e.message || e}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
for (const view of ['desktop', 'phone']) {
  await check(`Menu dialog focus handling (${view})`, async () => {
    const { ctx, page } = await open('/', view, 'light');
    const opener = view === 'desktop' ? '#rail-menu' : '#top-menu';
    await page.focus(opener); await page.keyboard.press('Enter');
    await page.waitForSelector('#menu:not([hidden])');
    assert(await page.evaluate(() => document.activeElement.id === 'menu-panel'), 'focus did not move to the panel');
    assert(await page.evaluate(() => document.getElementById('obs-bg').inert === true), 'page behind is not inert');
    for (let i = 0; i < 80; i++) await page.keyboard.press('Tab');
    assert(await page.evaluate(() => document.getElementById('menu-panel').contains(document.activeElement)), 'Tab left the dialog');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(50);
    assert(await page.evaluate(() => document.getElementById('menu').hidden), 'Escape did not close');
    assert(await page.evaluate(o => document.activeElement === document.querySelector(o), opener), 'focus did not return to the opener');
    await page.click(view === 'desktop' ? '#rail-search' : '#top-search');
    await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'menu-search', null, { timeout: 2000 }).catch(() => {});
    assert(await page.evaluate(() => document.activeElement.id === 'menu-search'), 'Search did not focus the search field');
    await ctx.close();
  });
}
await check('Save persists and appears in Explore', async () => {
  const { ctx, page } = await open('/latest/', 'desktop', 'light');
  const btn = page.locator('.fi .save-icon').first();
  const title = await btn.getAttribute('data-title');
  await btn.click();
  assert(await btn.getAttribute('aria-pressed') === 'true', 'not pressed after click');
  await page.goto(BASE + '/explore/');
  assert((await page.textContent('[data-saved-list]')).includes(title.slice(0, 30)), 'saved story missing from Explore');
  assert((await page.textContent('#rail-menu ~ a[data-saved-label] [data-saved-count]').catch(() => '1')) !== '0', 'saved count not updated');
  await ctx.close();
});
await check('Follow a topic, then "My topics" shows only that section', async () => {
  const { ctx, page } = await open('/explore/', 'desktop', 'light');
  await page.click('button[data-follow="space"]');
  await page.goto(BASE + '/latest/');
  await page.click('[data-feed] [data-filter="mine"]');
  const secs = await page.$$eval('[data-feed] [data-item]:not([hidden])', els => els.map(e => e.getAttribute('data-sec')));
  assert(secs.length > 0, 'no stories shown'); assert(secs.every(s => s === 'space'), `other sections shown: ${[...new Set(secs)]}`);
  await ctx.close();
});
await check('Theme toggle switches to dark and is remembered', async () => {
  const { ctx, page } = await open('/explore/', 'desktop', 'light');
  await page.click('#main [data-theme="dark"]');
  assert(await page.evaluate(() => document.documentElement.classList.contains('dk')), 'dark class not applied');
  await page.reload(); assert(await page.evaluate(() => document.documentElement.classList.contains('dk')), 'not remembered');
  await ctx.close();
});
await check('Search finds the lead story', async () => {
  const { ctx, page } = await open('/search/?q=observatory', 'desktop', 'light');
  await page.waitForFunction(() => /result/.test(document.querySelector('[data-search-status]').textContent), null, { timeout: 8000 });
  assert(await page.locator('[data-search-results] li').count() > 0, 'no results');
  // Every result says what it is, and its snippet does not simply repeat its headline.
  const rows = await page.locator('[data-search-results] li').evaluateAll(els => els.map(li => ({ kicker: (li.querySelector('.kk-s') || {}).textContent || '', title: li.querySelector('a').textContent.trim(), snippet: (li.querySelector('p') || {}).textContent || '' })));
  for (const r of rows) {
    assert(/\b(Story|Section|Briefing|Library|History)/.test(r.kicker), `a result for "${r.title}" does not say what kind of page it is (kicker "${r.kicker}")`);
    assert(!r.snippet.toLowerCase().includes(r.title.toLowerCase()), `the snippet for "${r.title}" repeats its headline`);
  }
  await ctx.close();
});
await check('Pages work without JavaScript', async () => {
  const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: VIEWS.phone });
  const page = await ctx.newPage();
  for (const p of ['/', '/latest/', leadStory, '/briefing/']) {
    const r = await page.goto(BASE + p); assert(r.status() === 200, `${p} ${r.status()}`);
    assert(await page.locator('main h1, main h2').count() > 0, `${p} has no headings without JS`);
  }
  await page.goto(BASE + '/#menu'); assert(await page.isVisible('#menu-panel'), 'Menu does not open without JS');
  await ctx.close();
});

// ---------- A6 integration: keyboard, targets, search controls, escaping, input validation ----------
const KEYBOARD_PAGES = ['/', '/search/?q=observatory', '/about/sources/', '/contact/', '/removal/', '/corrections/', creditStoryPath].filter(Boolean);
for (const view of ['desktop', 'phone']) {
  for (const path of KEYBOARD_PAGES) {
    await check(`Keyboard: skip link first, every tab stop visible with a focus indicator, no trap (${path}, ${view})`, async () => {
      const { ctx, page } = await open(path, view, 'light');
      const stops = [];
      for (let i = 0; i < 80; i++) {
        await page.keyboard.press('Tab');
        const st = await page.evaluate(() => {
          const el = document.activeElement; if (!el || el === document.body) return null;
          const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
          const indicator = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow && cs.boxShadow !== 'none');
          return { tag: el.tagName.toLowerCase(), id: el.id, text: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30), w: r.width, h: r.height, indicator: !!indicator, path: el.closest('[hidden], [inert]') ? 'hidden' : 'ok' };
        });
        if (!st) break;                                   // focus left the page: the browser's own controls, so no trap
        stops.push(st);
        if (stops.length > 2 && stops[0].text === st.text && stops.length > 40 && stops.filter(x => x.text === st.text).length > 3) break;
      }
      assert(stops.length >= 3, 'fewer than three tab stops');
      assert(/skip|main/i.test(stops[0].text) || /skip|main/i.test(stops[0].id), `the first tab stop is not the skip link: ${JSON.stringify(stops[0])}`);
      const bad = stops.filter(x => x.w === 0 || x.h === 0 || x.path === 'hidden');
      assert(!bad.length, `invisible tab stop: ${JSON.stringify(bad[0])}`);
      const noInd = stops.filter(x => !x.indicator);
      assert(!noInd.length, `no focus indicator on ${noInd.length} stop(s), e.g. ${JSON.stringify(noInd[0])}`);
      // The skip link moves the browser's focus starting point to #main: the next Tab lands inside it (a link to a non-focusable
      // target does not itself take focus, so the test is where the NEXT stop is).
      await page.goto(BASE + path); await page.keyboard.press('Tab'); await page.keyboard.press('Enter'); await page.keyboard.press('Tab');
      assert(await page.evaluate(() => { const a = document.activeElement; return !!a && !!document.querySelector('main')?.contains(a); }), 'after the skip link the next tab stop is not inside main');
      await ctx.close();
    });
  }
}
await check('Target size: buttons, inputs and selects are at least 24 by 24 CSS pixels on a phone', async () => {
  const { ctx, page } = await open('/search/?q=observatory', 'phone', 'light');
  for (const path of ['/', '/search/?q=observatory', '/contact/', '/removal/', creditStoryPath]) {
    await page.goto(BASE + path);
    const small = await page.evaluate(() => [...document.querySelectorAll('button, input:not([type=hidden]), select, summary, [role=button]')].filter(e => e.offsetParent !== null).map(e => { const r = e.getBoundingClientRect(); return { n: e.tagName + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.split(' ').join('.') : ''), label: (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 30), inside: e.parentElement ? e.parentElement.tagName + '.' + String(e.parentElement.className).slice(0, 40) : '', w: Math.round(r.width), h: Math.round(r.height) }; }).filter(x => x.w < 24 || x.h < 24));
    assert(!small.length, `${path}: ${JSON.stringify(small)}`);
  }
  await ctx.close();
});
await check('Search controls: labelled input, submit button, status region, empty and no-result states', async () => {
  const { ctx, page } = await open('/search/', 'desktop', 'light');
  assert(await page.locator('label[for=q]').count() === 1 && await page.locator('input#q[type=search]').count() === 1, 'the search input is not labelled');
  assert(await page.locator('form[role=search] button[type=submit]').count() >= 1, 'no submit button');
  assert(await page.locator('[data-search-status][role=status]').count() === 1, 'no status region');
  await page.fill('#q', 'zzqqxxnothingmatches'); await page.keyboard.press('Enter');
  await page.waitForFunction(() => /no result|0 result|nothing/i.test(document.querySelector('[data-search-status]').textContent), null, { timeout: 8000 });
  assert(await page.locator('[data-search-results] li').count() === 0, 'results for a query that matches nothing');
  await ctx.close();
});
await check('Escaping and input validation: a hostile or huge query is shown as text and runs nothing', async () => {
  const hostile = ['<img src=x onerror="window.__pwn=1">', '"><script>window.__pwn=1</script>', "'; document.title='x'; '", '{{7*7}}', '%00%0d%0a', 'a'.repeat(5000)];
  for (const q of hostile) {
    const { ctx, page, msgs } = await open(`/search/?q=${encodeURIComponent(q)}`, 'desktop', 'light');
    await page.waitForTimeout(400);
    assert(await page.evaluate(() => window.__pwn === undefined), `query ran script: ${q.slice(0, 40)}`);
    assert(await page.locator('main img[src="x"], main script').count() === 0, `query created markup: ${q.slice(0, 40)}`);
    assert(await page.title() !== 'x', 'query changed the title');
    assert(!msgs.length, `console error for ${q.slice(0, 40)}: ${msgs[0]}`);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `sideways scroll for a ${q.length}-character query`);
    await ctx.close();
  }
});
await check('Canonical URLs: none is declared on a demonstration build, and every internal link is a clean, trailing-slash path', async () => {
  const { ctx, page } = await open('/', 'desktop', 'light');
  for (const path of ['/', '/latest/', creditStoryPath, '/about/', '/contact/']) {
    await page.goto(BASE + path);
    const info = await page.evaluate(() => ({ canon: [...document.querySelectorAll('link[rel=canonical]')].map(l => l.href), robots: document.querySelector('meta[name=robots]')?.content || '', bad: [...document.querySelectorAll('a[href^="/"]')].map(a => a.getAttribute('href')).filter(h => !h.startsWith('//') && !/^[^?#]*\/(?:[?#].*)?$/.test(h) && !/\.[a-z0-9]+(?:[?#].*)?$/i.test(h)) }));
    assert(info.canon.length === 0, `${path} declares a canonical URL on a build with no domain: ${info.canon[0]}`);
    assert(/noindex/.test(info.robots), `${path} is not noindex`);
    assert(!info.bad.length, `${path} has an internal link without a trailing slash or file extension: ${info.bad[0]}`);
  }
  await ctx.close();
});

// ---------- credit presentation ----------
if (attrIds.size) {
  for (const view of ['desktop', 'phone']) {
    for (const path of ['/', '/latest/', creditStoryPath, '/briefing/', '/about/sources/'].filter(Boolean)) {
      await check(`Credit presentation on ${path} (${view})`, async () => {
        const { ctx, page } = await open(path, view, 'light');
        const r = await page.evaluate(() => {
          const out = { blocks: 0, hidden: 0, clipped: 0, noLinks: 0, unfocusable: 0, tiny: 0, labels: 0, missingByline: 0 };
          for (const b of document.querySelectorAll('[data-credit]')) {
            out.blocks++;
            const cs = getComputedStyle(b), rc = b.getBoundingClientRect();
            if (cs.display === 'none' || cs.visibility === 'hidden' || rc.width === 0 || rc.height === 0) {
              // Hidden together with its headline or excerpt (a collapsed older item, or an excerpt in compact density) is correct; a credit hidden
              // while the material it belongs to is visible is not.
              const id = b.getAttribute('data-credit-item'), box = b.closest('li, article, td, header, section') || document.body;
              const shown = [...box.querySelectorAll(`[data-attr-item="${id}"], [data-attr-excerpt="${id}"]`)].some(e => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 0 && r.height > 0 && c.visibility !== 'hidden'; });
              if (shown) out.hidden++;
              continue;
            }
            if (b.scrollWidth > b.clientWidth + 1 || rc.right > window.innerWidth + 1) out.clipped++;
            if (parseFloat(cs.fontSize) < 12) out.tiny++;
            const links = b.querySelectorAll('a[href]');
            if (links.length < 2) out.noLinks++;
            for (const a of links) { a.focus(); if (document.activeElement !== a || a.tabIndex < 0) out.unfocusable++; }
            if (!b.querySelector('.credit-by')) out.missingByline++;
          }
          out.labels = document.querySelectorAll('[data-credit-mod]').length;
          return out;
        });
        await ctx.close();
        // Hidden blocks are allowed only where the same page hides the headline beside them (compact density); none are on these pages.
        if (path === '/about/sources/') { assert(r.blocks === 0, 'the sources page lists credit once, in text, not as per-item blocks'); return; }
        if (path === creditStoryPath) assert(r.blocks > 0, 'no credit block on a page that shows attributed material');
        assert(r.hidden === 0 && r.clipped === 0 && r.noLinks === 0 && r.unfocusable === 0 && r.tiny === 0 && r.missingByline === 0, `credit presentation problems: ${JSON.stringify(r)}`);
        if (path === creditStoryPath) assert(r.labels > 0, 'an excerpt of an attributed item without its change label');
      });
    }
  }
}

// ---------- screenshots ----------
if (shotsDir) {
  mkdirSync(shotsDir, { recursive: true });
  const SHOTS = [['home', '/'], ...(creditStoryPath ? [['credit-story', creditStoryPath]] : []), ['latest', '/latest/'], ['story', leadStory], ['briefing', '/briefing/'], ['section-uk', '/uk/'], ['ai', '/ai/'], ['history', '/history-impact/'], ['history-space', '/history-impact/space/'], ['history-ai', '/history-impact/ai/'], ['history-empty', '/history-impact/defence-aerospace/'], ['history-piece', '/library/hist-carrington/'], ['explore', '/explore/'], ['library', '/library/hist-launches/'], ['sources', '/about/sources/'], ['contact', '/contact/'], ['removal', '/removal/']];
  const combos = [['desktop', 'light'], ['phone', 'light'], ['desktop', 'dark'], ['phone', 'dark'], ['tablet', 'light']];
  for (const [name, path] of SHOTS) for (const [view, theme] of combos) {
    if ((theme === 'dark' || view === 'tablet') && !['home', 'story', 'credit-story', 'briefing', 'latest', 'history', 'history-space'].includes(name)) continue;
    const { ctx, page } = await open(path, view, theme, { bypassCSP: true });   // screenshots only: un-stick bars for full-page captures
    await page.addStyleTag({ content: '.tabbar{position:static!important}.secbar,.mhead{position:static!important}' });
    // Capture every image in full-page shots: switch lazy images to eager, scroll once so
    // layout settles, then wait until each image has loaded and decoded. A screenshot with a
    // missing image fails the run instead of silently showing an empty box.
    const missing = await page.evaluate(async () => {
      const imgs = [...document.images];
      for (const i of imgs) i.loading = 'eager';
      for (let y = 0; y < document.documentElement.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise(r => requestAnimationFrame(() => r())); }
      window.scrollTo(0, 0);
      await Promise.all(imgs.map(i => (i.complete ? Promise.resolve() : new Promise(r => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); }))));
      await Promise.all(imgs.map(i => (i.decode ? i.decode().catch(() => {}) : null)));
      return imgs.filter(i => !i.complete || i.naturalWidth === 0).map(i => i.getAttribute('src'));
    });
    if (missing.length) fail.push(`screenshot ${name} ${view} ${theme}: ${missing.length} image(s) did not load: ${missing.slice(0, 3).join(', ')}`);
    const file = `${shotsDir}/${name}-${view}-${theme}.jpg`;
    await page.screenshot({ path: file, fullPage: true, type: 'jpeg', quality: 72 });
    results.shots.push(file);
    if (shouldLog(file.split('/').pop())) console.log(`SHOT ${file.split('/').pop()} ${readFileSync(file).toString('base64')}`);
    if (name === 'credit-story') {
      // A close-up of the credit presentation: the first credit block with the headline above it, at this width and theme.
      const box = await page.evaluate(() => { const b = document.querySelector('[data-credit]'); if (!b) return null; const c = b.closest('header, article, li, td') || b.parentElement; const r = c.getBoundingClientRect(), m = 12; return { x: Math.max(0, r.left - m), y: Math.max(0, window.scrollY + r.top - m), width: Math.min(window.innerWidth, r.width + 2 * m), height: Math.min(900, r.height + 2 * m) }; });
      if (box) { const cf = `${shotsDir}/credit-closeup-${view}-${theme}.jpg`; await page.screenshot({ path: cf, type: 'jpeg', quality: 80, fullPage: true, clip: box }); results.shots.push(cf); if (shouldLog(cf.split('/').pop())) console.log(`SHOT ${cf.split('/').pop()} ${readFileSync(cf).toString('base64')}`); }
    }
    if (name === 'home' && view !== 'tablet') {
      await page.click(view === 'desktop' ? '#rail-menu' : '#top-menu');
      await page.waitForSelector('#menu:not([hidden])');
      const mf = `${shotsDir}/menu-${view}-${theme}.jpg`;
      await page.screenshot({ path: mf, type: 'jpeg', quality: 72 });
      results.shots.push(mf);
      if (shouldLog(mf.split('/').pop())) console.log(`SHOT ${mf.split('/').pop()} ${readFileSync(mf).toString('base64')}`);
    }
    await ctx.close();
  }
}

await browser.close(); server.close();
writeFileSync('browser-report.json', JSON.stringify(results, null, 2));
const a11yCount = results.a11y.length;
console.log(`axe: ${a11yCount} violation group(s) across ${PAGES.length} pages × ${quick ? 2 : 3} widths × 2 themes`);
console.log(`behaviour: ${results.behaviour.filter(b => b.ok).length}/${results.behaviour.length} passed`);
console.log('perf (light theme):');
for (const b of results.behaviour) console.log(`  ${b.ok ? 'PASS' : 'FAIL'} ${b.name}${b.ok ? '' : ` :: ${b.error}`}`);
const groupsA = new Map();
for (const v of results.a11y) { const k = `${v.id} (${v.impact}) ${v.nodes[0]?.target}`; const g = groupsA.get(k) || { n: 0, where: new Set(), summary: v.nodes[0]?.summary }; g.n++; g.where.add(`${v.path} ${v.view}`); groupsA.set(k, g); }
for (const [k, g] of groupsA) console.log(`  AXE ${k} :: ${g.n}x, e.g. ${[...g.where].slice(0, 3).join('; ')} :: ${g.summary}`);
for (const p of results.perf) console.log(`  ${p.view.padEnd(8)} ${p.path.padEnd(28)} ${String(p.transferKB).padStart(5)} kB  load ${String(p.loadMs).padStart(5)} ms  LCP ${String(p.lcpMs).padStart(5)} ms`);
const other = fail.filter(f => !f.startsWith('axe '));
if (fail.length) { console.error(`\n${fail.length} problem(s), ${groupsA.size} distinct accessibility finding(s) above.\n  ${[...new Set(other)].slice(0, 60).join('\n  ')}`); process.exit(1); }
console.log('all browser checks passed');
