// U1 evidence (CI only; needs the Personal workspace's playwright-core and a Chrome): screenshots of the Personal frame at fixed widths in light and dark,
// at 320 px and at 200% zoom, with layout measurements taken in the page: where the content starts, where the first headline is, the height of the
// phone header and of the Personal bar, whether Refresh is on screen without opening the menu, sideways scrolling, and how many Tab presses reach Refresh.
// Fictional content only. Usage as a script:
//   node scripts/personal-frame-shots.mjs --url http://127.0.0.1:PORT --workspace DIR --out DIR --label NAME [--pages /,/latest/]
// or import frameShots() with a browser of your own.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const WIDTHS = [320, 360, 390, 768, 1024, 1280, 1440];
// The run's artifact is the full set. A chosen few are also printed into the job log (base64, in numbered pieces) when the PR asks for screenshots in
// the log (the existing 'log-screenshots' label sets LOG_SHOTS), so they can be read without downloading the artifact.
export function logShot(file, name) { const b = readFileSync(file).toString('base64'); const n = Math.ceil(b.length / 1500); for (let i = 0; i < n; i++) console.log(`FRAMESHOT ${name}.jpg ${i + 1}/${n} ${b.slice(i * 1500, (i + 1) * 1500)}`); }
const LOGGED = name => /-home-(360|390|768|1024|1280|1440)-(light|dark)$|-home-320-light$|-live-(390|1280)-light$|-home-zoom200-light$|-keyboard-refresh-/.test(name);
const HEIGHT = w => (w <= 420 ? 844 : w <= 800 ? 1024 : 900);
const slug = p => (p === '/' ? 'home' : p.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, ''));

// Measured in the page, not scrolled. Content-free: positions, sizes and counts only.
const MEASURE = () => {
  const vis = e => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const top = e => (vis(e) ? Math.round(e.getBoundingClientRect().top + scrollY) : null), height = e => (vis(e) ? Math.round(e.getBoundingClientRect().height) : null);
  const main = document.querySelector('main');
  const heads = main ? [...main.querySelectorAll('h1, h2, h3, .hA, .hB, .hC, .hD, .hE')].filter(vis) : [];
  const refresh = [...document.querySelectorAll('[data-personal-refresh]')].filter(vis).map(e => e.getBoundingClientRect());
  const r = refresh[0] || null;
  return {
    contentTop: top(main), firstHeadlineTop: heads.length ? top(heads[0]) : null, firstHeadline: heads.length ? heads[0].tagName.toLowerCase() + (heads[0].className ? `.${String(heads[0].className).split(' ')[0]}` : '') : null,
    phoneHeader: height(document.querySelector('.mhead')), personalBar: height(document.querySelector('.pbar')), sectionGrid: height(document.querySelector('.msec')),
    refreshVisible: !!r && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth + 1, refreshSize: r ? [Math.round(r.width), Math.round(r.height)] : null,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    today: (document.querySelector('[data-obs="today"]') || document.querySelector('[data-obs="today-short"]') || {}).textContent || null,
    barLine: (document.querySelector('.pbar [data-obs="short"]') || {}).textContent || null,
  };
};

export async function frameShots({ browser, base, out, label, pages = ['/', '/latest/', '/live/', '/sources/', '/no-such-page/'], widths = WIDTHS, themes = ['light', 'dark'], log = () => {}, logShots = !!process.env.LOG_SHOTS }) {
  mkdirSync(out, { recursive: true });
  const rows = [], fail = [];
  const view = async (path, vp, theme, extra = {}) => {
    const ctx = await browser.newContext({ viewport: vp, colorScheme: theme, reducedMotion: 'reduce', ...extra });
    await ctx.route(u => !String(u).startsWith(base), r => r.abort());   // nothing leaves this computer
    try {
      const page = await ctx.newPage(), external = [];
      page.on('request', q => { if (!q.url().startsWith(base) && !q.url().startsWith('data:')) external.push(q.url()); });
      const resp = await page.goto(base + path, { waitUntil: 'load' }); await page.evaluate(() => document.fonts.ready);
      const m = await page.evaluate(MEASURE);
      return { page, ctx, m: { ...m, status: resp.status(), external: external.length } };
    } catch (e) { await ctx.close(); throw e; }
  };
  for (const path of pages) for (const w of widths) for (const theme of themes) {
    const { page, ctx, m } = await view(path, { width: w, height: HEIGHT(w) }, theme);
    const name = `${label}-${slug(path)}-${w}-${theme}`;
    await page.screenshot({ path: join(out, `${name}.jpg`), type: 'jpeg', quality: 70, fullPage: false });
    if (logShots && LOGGED(name)) logShot(join(out, `${name}.jpg`), name);
    rows.push({ name, path, width: w, theme, ...m });
    if (m.overflow > 1) fail.push(`${name}: sideways scrolling ${m.overflow}px`);
    if (m.external) fail.push(`${name}: ${m.external} request(s) outside this computer`);
    await ctx.close();
  }
  // 200% zoom: a 1280 x 900 window at 200% lays out at 640 x 450 CSS pixels with two device pixels each.
  for (const path of pages.slice(0, 3)) {
    const { page, ctx, m } = await view(path, { width: 640, height: 450 }, 'light', { deviceScaleFactor: 2 });
    const name = `${label}-${slug(path)}-zoom200-light`;
    await page.screenshot({ path: join(out, `${name}.jpg`), type: 'jpeg', quality: 70, fullPage: false });
    if (logShots && LOGGED(name)) logShot(join(out, `${name}.jpg`), name);
    rows.push({ name, path, width: '1280@200%', theme: 'light', ...m }); if (m.overflow > 1) fail.push(`${name}: sideways scrolling ${m.overflow}px`);
    await ctx.close();
  }
  // Keyboard: how many Tab presses from the top of the page reach Refresh, and the focus is visible there (a screenshot of it).
  for (const w of [1280, 390]) {
    const { page, ctx } = await view('/', { width: w, height: HEIGHT(w) }, 'light');
    let n = 0, on = false;
    for (; n < 40 && !on; n++) { await page.keyboard.press('Tab'); on = await page.evaluate(() => !!document.activeElement && document.activeElement.matches('[data-personal-refresh]')); }
    const focus = on ? await page.evaluate(() => { const s = getComputedStyle(document.activeElement); return `${s.outlineStyle} ${s.outlineWidth}`; }) : null;
    const name = `${label}-keyboard-refresh-${w}`;
    await page.screenshot({ path: join(out, `${name}.jpg`), type: 'jpeg', quality: 70, fullPage: false });
    if (logShots && LOGGED(name)) logShot(join(out, `${name}.jpg`), name);
    rows.push({ name, path: '/', width: w, theme: 'light', tabsToRefresh: on ? n : null, focusOutline: focus });
    await ctx.close();
  }
  writeFileSync(join(out, `${label}-frame-metrics.json`), JSON.stringify({ label, rows, failures: fail }, null, 1));
  // A compact table in the log: the numbers the review compares before and after.
  for (const r of rows.filter(x => x.theme === 'light' && x.contentTop !== undefined)) log(`FRAME ${label} ${r.path} ${r.width}: content ${r.contentTop}, first headline ${r.firstHeadlineTop} (${r.firstHeadline}), phone header ${r.phoneHeader}, bar ${r.personalBar}, sections ${r.sectionGrid}, Refresh on screen ${r.refreshVisible}${r.refreshSize ? ` ${r.refreshSize.join('x')}` : ''}, overflow ${r.overflow}`);
  for (const r of rows.filter(x => x.tabsToRefresh !== undefined)) log(`FRAME ${label} keyboard ${r.width}: Refresh reached after ${r.tabsToRefresh} Tab presses, focus outline ${r.focusOutline}`);
  return { rows, fail };
}

// U1 refinement (14 December): the slim bar in each status state, in a real browser. `states` is [{ name, set, open }], where `set()` puts the session
// in that state (a test seam on the running session) and `open` opens Details first. Each state is taken at 1280 px and 390 px in light and dark, at
// 320 px, and at 200% zoom (1280 x 900 at 200% = 640 x 450 CSS px), from the top of the page, with what the bar says, its height, where the first
// heading of the content starts, whether anything in the bar is clipped, and the live regions on the page.
export const STATUS_VIEWS = [[1280, 'light'], [1280, 'dark'], [390, 'light'], [390, 'dark'], [320, 'light'], ['zoom200', 'light']];
export async function statusShots({ browser, base, out, label, states, log = () => {}, logShots = !!process.env.LOG_SHOTS, views = STATUS_VIEWS }) {
  mkdirSync(out, { recursive: true }); const rows = [];
  for (const st of states) {
    await st.set();
    for (const [w, theme] of views) {
      const zoom = w === 'zoom200', vp = zoom ? { width: 640, height: 450 } : { width: w, height: HEIGHT(w) };
      const ctx = await browser.newContext({ viewport: vp, colorScheme: theme, reducedMotion: 'reduce', ...(zoom ? { deviceScaleFactor: 2 } : {}) });
      await ctx.route(u => !String(u).startsWith(base), r => r.abort());
      try {
        const page = await ctx.newPage(); await page.goto(base + (st.path || '/'), { waitUntil: 'load' }); await page.evaluate(() => document.fonts.ready);
        if (st.open) { await page.locator('.pbar [data-obs="more"] summary').click(); await page.waitForTimeout(50); }
        const m = await page.evaluate(() => {
          const bar = document.querySelector('.pbar'), q = k => bar.querySelector(`[data-obs="${k}"]`), shown = e => !!e && !e.hidden && e.getClientRects().length > 0;
          // Clipped or overlapping: any part of the row that runs off the screen, or whose boxes (every line of an inline element) cross another part's.
          const row = bar.querySelector('.pbar-in'), parts = [...row.querySelectorAll('.pbar-short,.pbar-flag,summary,[data-personal-refresh]')].filter(shown);
          const boxes = e => [...e.getClientRects()], cross = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
          const clipped = parts.filter((e, i) => boxes(e).some(r => r.right > innerWidth + 1 || r.left < -1) || parts.some((f, j) => j !== i && !e.contains(f) && !f.contains(e) && boxes(e).some(r => boxes(f).some(t => cross(r, t))))).length;
          const main = document.querySelector('main'), heads = main ? [...main.querySelectorAll('h1, h2, h3, .hA, .hB, .hC, .hD, .hE')].filter(e => e.getClientRects().length) : [];
          const head = document.querySelector('.mhead'), d = q('more'), panel = bar.querySelector('.pbar-panel');
          return { bar: Math.round(bar.getBoundingClientRect().height), header: Math.round((main ? main.getBoundingClientRect().top + scrollY : 0)), phoneHeader: shown(head) ? Math.round(head.getBoundingClientRect().height) : null,
            short: (q('short') || {}).textContent, flag: shown(q('flag')) ? q('flag').textContent : '', flagLevel: shown(q('flag')) ? q('flag').getAttribute('data-level') : '', flagOnScreen: shown(q('flag')) ? q('flag').getBoundingClientRect().bottom <= innerHeight : null,
            detailsOpen: !!(d && d.open), panel: d && d.open ? panel.textContent.replace(/\s+/g, ' ').trim() : '', panelOnScreen: d && d.open ? panel.getBoundingClientRect().right <= innerWidth + 1 && panel.getBoundingClientRect().left >= -1 : null,
            busy: (document.querySelector('.pbar [data-personal-refresh]') || {}).getAttribute ? document.querySelector('.pbar [data-personal-refresh]').getAttribute('aria-disabled') : null,
            clipped, firstHeading: heads.length ? Math.round(heads[0].getBoundingClientRect().top + scrollY) : null, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            live: [...document.querySelectorAll('[role="status"],[role="alert"],[aria-live]')].map(e => `${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}[${e.getAttribute('role') || ''}${e.getAttribute('aria-live') ? ` live=${e.getAttribute('aria-live')}` : ''}]${e.closest('.pbar') ? ' in-bar' : ''}`) };
        });
        const name = `${label}-status-${st.name}-${w}-${theme}`;
        const clipH = Math.min(vp.height, Math.max(220, (m.detailsOpen ? 330 : 0) + m.bar + (vp.width <= 420 ? 200 : 170)));
        await page.screenshot({ path: join(out, `${name}.jpg`), type: 'jpeg', quality: 70, clip: { x: 0, y: 0, width: vp.width, height: clipH } });
        if (logShots) logShot(join(out, `${name}.jpg`), name);
        rows.push({ name, state: st.name, width: w, theme, ...m }); log(`FRAMESTATE ${name}: ${JSON.stringify(m)}`);
      } finally { await ctx.close(); }
    }
  }
  writeFileSync(join(out, `${label}-status-states.json`), JSON.stringify(rows, null, 1));
  return rows;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const A = process.argv.slice(2), arg = n => (A.includes('--' + n) ? A[A.indexOf('--' + n) + 1] : null);
  const req = createRequire(join(arg('workspace'), 'package.json')), { chromium } = req('playwright-core');
  const executablePath = process.env.CHROME_PATH || (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);
  const browser = await chromium.launch({ executablePath, channel: executablePath ? undefined : 'chrome', args: ['--no-sandbox'] });
  try {
    const r = await frameShots({ browser, base: arg('url'), out: arg('out'), label: arg('label') || 'frame', pages: arg('pages') ? arg('pages').split(',') : undefined, log: s => console.log(s) });
    console.log(`personal frame shots: ${r.rows.length} views, ${r.fail.length} failure(s)`); for (const f of r.fail) console.log('FAIL ' + f);
    process.exitCode = r.fail.length ? 1 : 0;
  } finally { await browser.close(); }
}

// U2 evidence (CI only): Read now on the home page, Reading now's layout, Latest, Search, the Menu and Saved, in a real browser, with measurements
// taken in the page. Content-free: sizes, positions, counts and fixed interface wording only. `fail` lists what breaks an acceptance criterion.
export const U2_VIEWS = [[1280, 'light'], [1280, 'dark'], [900, 'light'], [390, 'light'], [390, 'dark'], [320, 'light']];
const U2_MEASURE = () => {
  const vis = e => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none';
  const px = (e, p) => (e ? parseFloat(getComputedStyle(e)[p]) : null), box = e => e.getBoundingClientRect();
  const heads = [...document.querySelectorAll('.ro-h, .rf-h')].filter(vis), metas = [...document.querySelectorAll('.ro-meta, .rf-meta')].filter(vis);   // .rf-: the home front page (17 December 2026)
  const grid = document.querySelector('.grid.g-84'), feed = document.querySelector('.latest-main'), aside = grid ? grid.querySelector('aside') : null;
  const panel = document.querySelector('[data-ro-panel]'), side = document.querySelector('.ro-side'), col = document.querySelector('.ro-main'), slot = document.querySelector('[data-ro-slot]');
  const text = document.body.innerText, h1 = document.querySelector('main h1');
  return {
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, h1: h1 ? h1.textContent.trim() : null,
    slot: slot ? slot.getAttribute('data-ro-slot') : null, stories: [...document.querySelectorAll('[data-ro-item]')].filter(vis).length,
    headlinePx: heads.slice(0, 3).map(h => px(h, 'fontSize')), metaPx: metas.length ? px(metas[0], 'fontSize') : null,
    // Counted in the page text, closed Details included: the home front page states it once, in its "About these headlines" Details.
    readingOnlyStatements: (document.body.textContent.match(/Read, not kept: gone when Observable Personal closes|From your reading-only sources · not kept/g) || []).length,
    feedWidth: feed && vis(feed) ? Math.round(box(feed).width) : null, asideWidth: aside && vis(aside) ? Math.round(box(aside).width) : null,
    panelOpen: panel ? panel.open : null, panelBeside: side && col && vis(side) ? box(side).left >= box(col).right - 1 : null, panelAbove: side && col && vis(side) ? box(side).bottom <= box(col).top + 1 : null,
    readingWidth: col ? Math.round(box(col).width) : null, sideWidth: side && vis(side) ? Math.round(box(side).width) : null,
    saveTargets: [...document.querySelectorAll('.ro-save')].filter(vis).slice(0, 2).map(b => [Math.round(box(b).width), Math.round(box(b).height)]),
    oldEmpty: /No stories to show yet/.test(text), liveWords: /Live feed|as it arrives/i.test(text), linkOnly: /Only the link is saved\. Publisher wording is not retained\./.test(text),
  };
};
export async function u2Shots({ browser, base, out, label, pages = ['/', '/live/', '/latest/', '/search/', '/saved/'], views = U2_VIEWS, log = () => {}, logShots = !!process.env.LOG_SHOTS }) {
  mkdirSync(out, { recursive: true }); const rows = [], fail = [];
  const open = async (w, theme) => { const ctx = await browser.newContext({ viewport: { width: w, height: HEIGHT(w) }, colorScheme: theme, reducedMotion: 'reduce' }); await ctx.route(u => !String(u).startsWith(base), r => r.abort()); const page = await ctx.newPage(), warnings = []; page.on('console', m => { if (!['log', 'info', 'debug'].includes(m.type())) warnings.push(`${m.type()}: ${m.text().slice(0, 200)}`); }); page.on('pageerror', e => warnings.push(`error: ${String(e).slice(0, 200)}`)); return { ctx, page, warnings }; };
  const keep = async (page, name) => { await page.screenshot({ path: join(out, `${name}.jpg`), type: 'jpeg', quality: 70, fullPage: false }); if (logShots) logShot(join(out, `${name}.jpg`), name); };
  for (const path of pages) for (const [w, theme] of views) {
    const { ctx, page, warnings } = await open(w, theme);
    try {
      await page.goto(base + path, { waitUntil: 'load' }); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(150);
      const m = await page.evaluate(U2_MEASURE), name = `${label}-u2-${slug(path)}-${w}-${theme}`;
      await keep(page, name); rows.push({ name, path, width: w, theme, ...m, warnings }); log(`U2STATE ${name}: ${JSON.stringify({ ...m, warnings })}`);
      if (m.overflow > 1) fail.push(`${name}: sideways scrolling ${m.overflow}px`);
      if (warnings.length) fail.push(`${name}: console ${warnings.join(' | ')}`);
      if (m.oldEmpty || m.liveWords) fail.push(`${name}: earlier wording ("No stories to show yet" or "live feed")`);
      if (m.stories && m.headlinePx.some(p => p < (w <= 640 ? 20 : 22))) fail.push(`${name}: headline under ${w <= 640 ? 20 : 22}px (${m.headlinePx})`);
      if (m.stories && m.metaPx > 14) fail.push(`${name}: metadata over 14px (${m.metaPx})`);
      if (m.stories && m.saveTargets.some(([a, b]) => a < 44 || b < 44)) fail.push(`${name}: a Save target under 44px (${JSON.stringify(m.saveTargets)})`);
      if (m.stories && m.readingOnlyStatements !== 1) fail.push(`${name}: "reading only" stated ${m.readingOnlyStatements} times (once expected)`);
      if (path === '/latest/' && w >= 1200 && !(m.feedWidth > 1.5 * m.asideWidth)) fail.push(`${name}: the feed is not the wide column (${m.feedWidth} vs ${m.asideWidth})`);
      if (path === '/live/' && w >= 1200 && !(m.panelOpen && m.panelBeside && m.readingWidth <= 721)) fail.push(`${name}: panel not open beside a 720px column (${JSON.stringify(m)})`);
      if (path === '/live/' && w < 1200 && !(m.panelOpen === false && m.panelAbove)) fail.push(`${name}: panel not one line above the list (${JSON.stringify(m)})`);
    } finally { await ctx.close(); }
  }
  // Phone: the Menu tab opens the dialog with the focus inside it, the page behind inert and no console warning (finding 3, opened from Saved as
  // Dream did, and from the home page); Escape returns the focus; the Search tab opens the Search page, not the Menu (finding 2).
  for (const from of ['/saved/', '/']) {
    const { ctx, page, warnings } = await open(390, 'light');
    try {
      await page.goto(base + from, { waitUntil: 'load' }); await page.evaluate(() => document.fonts.ready);
      await page.locator('nav.tabbar [data-menu-open="panel"]').click(); await page.waitForTimeout(200);
      const menu = await page.evaluate(() => { const bg = document.getElementById('obs-bg'); return { open: !document.querySelector('[data-menu]').hidden, focusInside: document.getElementById('menu-panel').contains(document.activeElement), bgInert: bg ? bg.inert : null, bgAriaHidden: bg ? bg.getAttribute('aria-hidden') : null, searchBox: !!document.querySelector('#menu input[type="search"]'), groups: [...document.querySelectorAll('#menu .gh')].map(h => h.textContent.trim()) }; });
      const mname = `${label}-u2-menu-from-${slug(from)}-390-light`; await keep(page, mname);
      await page.keyboard.press('Escape'); await page.waitForTimeout(150);
      const back = await page.evaluate(() => !!document.activeElement && document.activeElement.matches('nav.tabbar [data-menu-open="panel"]'));
      await Promise.all([page.waitForURL(u => new URL(u).pathname === '/search/'), page.locator('nav.tabbar a[href="/search/"]').click()]); await page.waitForTimeout(150);
      const search = await page.evaluate(() => ({ dialogOpen: !document.querySelector('[data-menu]').hidden, focusOnInput: !!document.activeElement && document.activeElement.id === 'q', current: !!document.querySelector('nav.tabbar a[href="/search/"][aria-current="page"]'), note: /cannot be searched, because they are not kept/.test(document.body.innerText) }));
      const sname = `${label}-u2-search-tab-from-${slug(from)}-390-light`; await keep(page, sname);
      const row = { name: mname, from, menu, focusBack: back, search, warnings }; rows.push(row); log(`U2STATE ${mname}: ${JSON.stringify(row)}`);
      if (!menu.open || !menu.focusInside || menu.bgInert !== true || menu.bgAriaHidden !== null) fail.push(`${mname}: dialog focus and inert (${JSON.stringify(menu)})`);
      if (menu.searchBox) fail.push(`${mname}: the Menu still has a search box`);
      if (!back) fail.push(`${mname}: Escape did not return the focus to Menu`);
      if (search.dialogOpen || !search.focusOnInput || !search.current || !search.note) fail.push(`${sname}: Search is not its own page (${JSON.stringify(search)})`);
      if (warnings.length) fail.push(`${mname}: console ${warnings.join(' | ')}`);
    } finally { await ctx.close(); }
  }
  writeFileSync(join(out, `${label}-u2-metrics.json`), JSON.stringify({ label, rows, failures: fail }, null, 1));
  return { rows, fail };
}
