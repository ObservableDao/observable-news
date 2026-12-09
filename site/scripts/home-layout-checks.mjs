// Homepage layout checks (refined direction C) against a built copy of the FICTIONAL site, one layout variant at a time.
// Usage: node scripts/home-layout-checks.mjs --dist <dir> --variant <name> [--shots <dir>] [--log-shots <filter>]
//   variant: default | no-imagery | no-bigger-picture | sparse   (built with OBS_HOME_VARIANT, see scripts/build-site-data.mjs)
// For each width (1440, 1024, 768, 390) and both themes it checks: the page loads, no console error and no Content-Security-Policy
// violation, no sideways scrolling, zero axe violations, one h1, each story once in the main selection, no empty block, the Bigger
// Picture directly beneath the lead, DOM order equal to the order on screen on a phone, the existing navigation kept, the briefing
// card free of story titles (and absent on a phone, where the banner stays), Latest keeping its attribution and time, and the
// lead image bounded so the headline stays high on a phone. Screenshots of the homepage region are kept for 1440 and 390 in both themes.
import { chromium } from 'playwright-core';
import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { serve } from './serve.mjs';

const args = process.argv.slice(2);
const opt = (n, d = null) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const dist = opt('--dist', 'dist'), variant = opt('--variant', 'default'), shotsDir = opt('--shots'), logShots = opt('--log-shots');
const shouldLog = f => logShots !== null && logShots !== undefined && logShots.split('|').some(x => x && f.includes(x));
const port = Number(opt('--port', '4411'));
const require = createRequire(import.meta.url);
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const snap = JSON.parse(readFileSync('src/data/snapshot.json', 'utf8'));
const hasImagery = variant === 'default' || variant === 'no-bigger-picture';
const hasBP = variant === 'default' || variant === 'no-imagery';
const hasBriefing = variant !== 'sparse';
const WIDTHS = { desktop: [1440, 900], laptop: [1024, 800], tablet: [768, 1024], phone: [390, 844] };
const executablePath = process.env.CHROME_PATH || (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);
const server = await serve(dist, port);
const BASE = `http://127.0.0.1:${port}`;
const browser = await chromium.launch({ executablePath, channel: executablePath ? undefined : 'chrome', args: ['--no-sandbox'] });
const problems = [], measured = [];
const note = (cond, msg) => { if (!cond) problems.push(msg); };

async function open(view, theme, bypassCSP = false) {
  const [width, height] = WIDTHS[view];
  const ctx = await browser.newContext({ bypassCSP, viewport: { width, height }, deviceScaleFactor: 1, colorScheme: theme, reducedMotion: 'reduce' });
  await ctx.addInitScript(t => { try { localStorage.setItem('obs.themeChoice', JSON.stringify(t)); localStorage.setItem('obs.theme', t); } catch (e) {} document.addEventListener('securitypolicyviolation', e => { (window.__csp = window.__csp || []).push(`${e.violatedDirective} ${e.blockedURI}`); }); }, theme);
  const page = await ctx.newPage(); const msgs = [];
  page.on('console', m => { if (m.type() === 'error') msgs.push(m.text()); });
  page.on('pageerror', e => msgs.push(String(e)));
  const resp = await page.goto(BASE + '/', { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  return { ctx, page, msgs, resp };
}

// Everything the layout checks need, read in one pass from the rendered page.
const READ = () => {
  const q = (s, r = document) => r.querySelector(s), qa = (s, r = document) => [...r.querySelectorAll(s)];
  const vis = el => { if (!el) return false; const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
  const top = el => Math.round(el.getBoundingClientRect().top + scrollY), bottom = el => Math.round(el.getBoundingClientRect().bottom + scrollY);
  const main = q('.home-main'), rail = q('.home-rail'), cols = q('.home-cols'), lead = q('.lead-c'), bp = q('.lead-c > .bp'), leadText = q('.lead-c > .lead-text');
  const card = q('.brief-card'), latest = q('#latest'), banner = q('.mbrief');
  const mainLinks = qa('.home-main h1 a.hl, .home-main h3 a.hl').map(a => a.getAttribute('href'));
  const emptyBlocks = [];
  for (const host of [main, rail]) if (host) for (const c of host.children) { const r = c.getBoundingClientRect(); if (vis(c) && !c.textContent.trim() && !c.querySelector('img,svg')) emptyBlocks.push(c.className || c.tagName); if (getComputedStyle(c).display !== 'none' && r.height === 0) emptyBlocks.push('zero-height ' + (c.className || c.tagName)); }
  const order = [lead, bp, q('.home-main section[aria-labelledby="top-h"]'), card, latest].filter(el => el && vis(el)).map(el => ({ n: el.id || el.className.split(' ')[0] || el.tagName, top: top(el) }));
  const li = qa('#latest li[data-item]').filter(vis).map(l => ({ time: !!q('time, .t', l), source: (q('.meta-s', l)?.textContent || '').trim().length > 3, link: !!q('a', l) }));
  const img = q('.lead-c .fig img');
  const nav = { rail: vis(q('.railcol')), tabbar: vis(q('.tabbar')), mast: !!q('.mast, .mhead, header') };
  const topRows = q('.home-main section[aria-labelledby="top-h"]');
  return {
    h1: qa('h1').length, leadH1: q('#lead-h')?.textContent.trim().slice(0, 60) || null, leadTop: lead ? top(q('#lead-h')) : null,
    cols: cols ? { w: Math.round(cols.getBoundingClientRect().width), mainW: main ? Math.round(main.getBoundingClientRect().width) : 0, railW: rail ? Math.round(rail.getBoundingClientRect().width) : 0, solo: cols.classList.contains('solo') } : null,
    mainLinks, dupes: mainLinks.length - new Set(mainLinks).size, emptyBlocks,
    bp: bp ? { gap: top(bp) - bottom(leadText), vis: vis(bp), inLead: bp.parentElement === lead, firstAfterText: leadText.nextElementSibling === bp } : null,
    img: img ? { h: Math.round(img.getBoundingClientRect().height), w: Math.round(img.getBoundingClientRect().width), bottom: bottom(img) } : null,
    card: card ? { vis: vis(card), links: qa('a', card).map(a => a.getAttribute('href')), headings: qa('h3, .hl, [data-attr-item]', card).length, text: card.textContent.replace(/\s+/g, ' ').trim().slice(0, 140) } : null,
    banner: banner ? vis(banner) : false, latest: latest ? { vis: vis(latest), rows: li } : null, order, nav,
    topCount: topRows ? qa('h3', topRows).length : 0, lowerBriefing: !!q('#briefing'), scrollW: document.documentElement.scrollWidth, innerW: innerWidth,
    bodyText: (q('.home-main')?.textContent || '').replace(/\s+/g, ' ').trim().length,
  };
};

for (const view of Object.keys(WIDTHS)) for (const theme of ['light', 'dark']) {
  const tag = `${variant} ${view} ${theme}`;
  const { ctx, page, msgs, resp } = await open(view, theme);
  note(resp.status() === 200, `${tag}: / returned ${resp.status()}`);
  const r = await page.evaluate(READ);
  const csp = await page.evaluate(() => window.__csp || []);
  note(msgs.length === 0, `${tag}: console errors: ${msgs.slice(0, 2).join(' | ')}`);
  note(csp.length === 0, `${tag}: Content-Security-Policy violations: ${csp.slice(0, 2).join(' | ')}`);
  note(r.scrollW <= r.innerW + 1, `${tag}: sideways scroll (${r.scrollW} > ${r.innerW})`);
  note(r.h1 === 1, `${tag}: expected exactly one h1, found ${r.h1}`);
  note(r.leadH1, `${tag}: no lead story is drawn`);
  note(r.dupes === 0, `${tag}: a story appears twice in the main selection`);
  note(r.emptyBlocks.length === 0, `${tag}: empty block(s): ${r.emptyBlocks.join(', ')}`);
  note(r.bodyText > 200, `${tag}: the main column is nearly empty`);
  note(r.nav.mast, `${tag}: the masthead is missing`);
  if (view === 'desktop') { note(r.nav.rail, `${tag}: the existing desktop sidebar is missing`); }
  if (view === 'phone') { note(r.nav.tabbar, `${tag}: the existing mobile tab bar is missing`); }
  // Bigger Picture: directly beneath its lead (inside the lead article, straight after the lead text), and absent when there is none.
  if (hasBP) {
    note(r.bp && r.bp.inLead && r.bp.firstAfterText, `${tag}: the Bigger Picture is not directly beneath the lead`);
    note(r.bp && r.bp.vis && r.bp.gap >= 0 && r.bp.gap < 80, `${tag}: the Bigger Picture is ${r.bp ? r.bp.gap : '?'} px from the lead text (limit 80)`);
  } else note(!r.bp, `${tag}: a Bigger Picture is drawn although none exists`);
  // Imagery: bounded height, and never required.
  if (hasImagery) {
    note(r.img, `${tag}: the lead image is missing`);
    if (r.img) { const cap = view === 'phone' ? 200 : 340; note(r.img.h <= cap + 1, `${tag}: the lead image is ${r.img.h} px tall (limit ${cap})`); }
    if (r.img && view === 'phone') note(r.leadTop < 0.85 * WIDTHS.phone[1], `${tag}: the lead headline starts ${r.leadTop} px down the page, outside the first screen (limit ${Math.round(0.85 * WIDTHS.phone[1])})`);
  } else note(!r.img, `${tag}: an image is drawn although the variant has none`);
  // Rail: Latest keeps attribution and time; the briefing card shows edition information and a link, no story titles; phone keeps its banner.
  note(r.cols && !r.cols.solo, `${tag}: the page has no rail`);
  if (r.latest) {
    note(r.latest.vis, `${tag}: Latest is not visible`);
    note(r.latest.rows.length >= 6 && r.latest.rows.every(x => x.time && x.source && x.link), `${tag}: a Latest entry lacks its publisher attribution or time`);
  }
  if (hasBriefing) {
    if (view === 'phone') { note(r.banner, `${tag}: the phone briefing banner is missing`); note(!r.card || !r.card.vis, `${tag}: the briefing card shows beside the phone banner`); }
    else { note(r.card && r.card.vis, `${tag}: the briefing card is missing`); if (r.card) { note(r.card.links.length === 1 && r.card.links[0] === '/briefing/', `${tag}: the briefing card must have exactly one link, to /briefing/ (${r.card.links.join(',')})`); note(r.card.headings === 0, `${tag}: the briefing card repeats story titles`); } }
    note(r.lowerBriefing, `${tag}: the lower Daily Briefing list is missing`);
  } else { note(!r.card && !r.banner && !r.lowerBriefing, `${tag}: briefing material is drawn although there is no edition`); }
  // Order: on a phone and when the rail is stacked, the DOM order is the order on screen.
  if (r.cols && r.cols.w === r.cols.mainW) { const tops = r.order.map(o => o.top); note(tops.every((t, i) => i === 0 || t >= tops[i - 1]), `${tag}: the order on screen differs from the page order: ${r.order.map(o => `${o.n}@${o.top}`).join(' ')}`); }
  // Desktop proportions: the main column is about 60% of the content region beside the rail.
  if (view === 'desktop' && r.cols && !r.cols.solo) { const f = r.cols.mainW / (r.cols.mainW + r.cols.railW); note(f > 0.55 && f < 0.65, `${tag}: the main column is ${(f * 100).toFixed(0)}% of the two zones (expected about 60%)`); }
  // Accessibility.
  await page.evaluate(() => { for (const el of document.querySelectorAll('.tabbar, .mhead, .secbar')) el.style.position = 'static'; });
  await page.evaluate(`${AXE};0`);
  const ax = await page.evaluate(async () => (await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] })).violations.map(v => `${v.id}: ${v.nodes[0]?.target.join(' ')}`));
  note(ax.length === 0, `${tag}: axe: ${ax.slice(0, 3).join('; ')}`);
  measured.push({ tag, cols: r.cols, bp: r.bp, img: r.img, leadTop: r.leadTop, top: r.topCount, latest: r.latest ? r.latest.rows.length : 0, card: r.card ? r.card.vis : false });
  await ctx.close();
}

// Screenshots: the homepage region at 1440 and 390, light and dark.
if (shotsDir) {
  mkdirSync(shotsDir, { recursive: true });
  for (const view of ['desktop', 'phone']) for (const theme of ['light', 'dark']) {
    const { ctx, page } = await open(view, theme, true);
    await page.addStyleTag({ content: '.tabbar{position:static!important}.secbar,.mhead{position:static!important}' });
    const missing = await page.evaluate(async () => {
      const imgs = [...document.images]; for (const i of imgs) i.loading = 'eager';
      for (let y = 0; y < document.documentElement.scrollHeight; y += 600) { scrollTo(0, y); await new Promise(r => requestAnimationFrame(() => r())); } scrollTo(0, 0);
      await Promise.all(imgs.map(i => (i.complete ? Promise.resolve() : new Promise(r => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); }))));
      return imgs.filter(i => !i.complete || i.naturalWidth === 0).map(i => i.getAttribute('src'));
    });
    note(missing.length === 0, `screenshot ${variant} ${view} ${theme}: ${missing.length} image(s) did not load`);
    const name = `home-${variant}-${view}-${theme}`, file = `${shotsDir}/${name}.jpg`;
    await page.locator('.home-cols').screenshot({ path: file, type: 'jpeg', quality: 60 });
    if (shouldLog(name)) { const b = readFileSync(file).toString('base64'); for (let o = 0, n = 0; o < b.length; o += 3000, n++) console.log(`SHOT ${name}.jpg ${n} ${b.slice(o, o + 3000)}`); console.log(`SHOTEND ${name}.jpg ${b.length}`); }
    await ctx.close();
  }
}

await browser.close(); server.close();
writeFileSync(`home-layout-${variant}.json`, JSON.stringify({ variant, problems, measured }, null, 1));
for (const m of measured.filter(m => /desktop|phone/.test(m.tag) && m.tag.endsWith('light'))) console.log(`MEASURED ${JSON.stringify(m)}`);
if (problems.length) { console.error(`\n${problems.length} problem(s) in the "${variant}" homepage variant:\n  ${[...new Set(problems)].slice(0, 60).join('\n  ')}`); process.exit(1); }
console.log(`homepage layout checks passed: ${variant}`);
