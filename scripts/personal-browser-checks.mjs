// P3 browser checks against the running Personal application (CI only; needs the Personal workspace's playwright-core and axe-core).
// Usage: node scripts/personal-browser-checks.mjs --url http://127.0.0.1:PORT --workspace DIR --shots DIR [--log-shots name|name]
// Pages × (desktop, tablet, phone) × (light, dark): axe WCAG 2.x A/AA, no CSP violations, no console errors, no sideways scrolling.
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
const A = process.argv.slice(2), arg = n => (A.includes('--' + n) ? A[A.indexOf('--' + n) + 1] : null);
const BASE = arg('url'), WS = arg('workspace'), SHOTS = arg('shots'), LOG = (arg('log-shots') || '').split('|').filter(Boolean);
const req = createRequire(join(WS, 'package.json'));
const pw = req('playwright-core'), chromium = pw.chromium;
const AXE = readFileSync(req.resolve('axe-core/axe.min.js'), 'utf8');
const PAGES = ['/', '/latest/', '/uk/', '/world/', '/science/', '/defence/', '/search/?q=fictional', '/history-impact/', '/live/', '/explore/', '/saved/', '/preferences/', '/briefing/', '/history/', '/subscriptions/', '/sources/', '/no-such-page/'];
const VIEWS = { desktop: { width: 1440, height: 900 }, tablet: { width: 1024, height: 800 }, phone: { width: 390, height: 844 } };
const executablePath = process.env.CHROME_PATH || (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);
const browser = await chromium.launch({ executablePath, channel: executablePath ? undefined : 'chrome', args: ['--no-sandbox'] });
const fail = [], report = { pages: [], shots: [] };
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
for (const path of PAGES) for (const [view, vp] of Object.entries(VIEWS)) for (const theme of ['light', 'dark']) {
  const ctx = await browser.newContext({ viewport: vp, colorScheme: theme, reducedMotion: 'reduce' });
  await ctx.addInitScript(t => { try { localStorage.setItem('obs.themeChoice', JSON.stringify(t)); localStorage.setItem('obs.theme', t); } catch (e) {} document.addEventListener('securitypolicyviolation', e => { (window.__csp = window.__csp || []).push(`${e.violatedDirective} ${e.blockedURI}`); }); }, theme);
  const page = await ctx.newPage(), msgs = [], external = [];
  page.on('console', m => { if (m.type() === 'error') msgs.push(m.text()); }); page.on('pageerror', e => msgs.push(String(e)));
  page.on('request', r => { if (!r.url().startsWith(BASE)) external.push(r.url()); });
  const resp = await page.goto(BASE + path, { waitUntil: 'load' }); await page.evaluate(() => document.fonts.ready);
  if (path === '/search/?q=fictional') await page.waitForTimeout(800);
  const tag = `${path} ${view} ${theme}`;
  if (path !== '/no-such-page/' && resp.status() !== 200) fail.push(`${tag} returned ${resp.status()}`);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); if (over > 1) fail.push(`sideways scrolling on ${tag}: ${over}px`);
  const name = `${path === '/' ? 'home' : path.replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '')}-${view}-${theme}`;
  if (SHOTS && (view !== 'tablet' || theme === 'light')) { const f = join(SHOTS, `${name}.jpg`); await page.screenshot({ path: f, type: 'jpeg', quality: 62, fullPage: false }); report.shots.push(f); if (LOG.some(x => name.startsWith(x))) { const b = readFileSync(f).toString('base64'); for (let o = 0, n = 0; o < b.length; o += 3000, n++) console.log(`SHOT ${name}.jpg ${n} ${b.slice(o, o + 3000)}`); console.log(`SHOTEND ${name}.jpg ${b.length}`); } }
  await page.evaluate(() => { const sh = new CSSStyleSheet(); sh.replaceSync('*{position:static !important}'); document.adoptedStyleSheets = [...document.adoptedStyleSheets, sh]; });   // a constructable sheet is not an inline style, so the CSP stays in force
  await page.evaluate(AXE);
  const v = await page.evaluate(async () => (await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] })).violations.map(x => ({ id: x.id, impact: x.impact, target: x.nodes[0] && x.nodes[0].target.join(' ') })));
  for (const x of v) fail.push(`axe ${x.id} (${x.impact}) on ${tag}: ${x.target}`);
  const csp = await page.evaluate(() => window.__csp || []); if (csp.length) fail.push(`CSP violation on ${tag}: ${csp[0]}`);
  const errs = msgs.filter(m => !/404/.test(m) || path !== '/no-such-page/'); if (errs.length) fail.push(`console error on ${tag}: ${errs[0]}`);
  if (external.length) fail.push(`request outside this computer on ${tag}: ${external[0]}`);
  report.pages.push({ tag, status: resp.status(), axe: v.length, overflow: over });
  await ctx.close();
}
await browser.close();
if (SHOTS) writeFileSync(join(SHOTS, 'personal-browser-report.json'), JSON.stringify({ ...report, failures: fail }, null, 1));
console.log(`personal browser checks: ${report.pages.length} page views, ${fail.length} failure(s)`);
for (const f of fail) console.log('FAIL ' + f);
process.exit(fail.length ? 1 : 0);
