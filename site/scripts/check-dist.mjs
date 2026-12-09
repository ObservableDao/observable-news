// Checks the built site (dist/) before anything else uses it. Fails on any problem.
//  * rights: no canary text (items without display rights, or excluded by the item-level policy) anywhere,
//    Pagefind index included
//  * CSP: no inline <script>, <style> or style="" attributes; scripts only from this site
//  * links: every internal link and asset resolves; external links carry rel="noopener"
//  * pages: lang, title, a skip link, one <main id="main">, alt text on every image
//  * synthetic preview: every page carries the sample label and noindex
//  * wording: History & Impact and library pages never claim their (undated) news
//    selections are "today's"; they say "recent reporting"
//  * counts wording (D2): Observable's own copy never uses the retired count phrases; publisher-owned text
//    (elements marked data-pub) is exempt. Unbalanced data-pub markup fails the check.
//  * story pages (D3): the comparison table has exactly one owner heading per publisher counted, and the count
//    in the page header agrees with it
//  * credit (A6/#39): every page that shows an attributed source's headline, excerpt or original link carries that item's credit (author or
//    credit line, publisher, original link, licence name and link, notices, no-endorsement, and the excerpt change label), kept out of the
//    search index; no page title repeats an attributed headline; items left out for want of credit appear nowhere (scripts/credit-checks.mjs)
//  * size: file count under the architecture's 15,000 CI limit; page and asset budgets
// Usage: node scripts/check-dist.mjs [dist] [--json report.json]
import { readFileSync, readdirSync, statSync, existsSync, writeFileSync } from 'node:fs';
import { join, relative, extname, dirname } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { checkCredit, checkIndex } from './credit-checks.mjs';
import { checkSearchPage, checkSearchFragments } from './search-checks.mjs';
import { findRetiredPhrases, findCorrectionPromises, checkStoryCount, findUnapprovedCorrectionWording, checkCorrectionLabels } from '../../src/site/wording.mjs';
import { snapshotBoundaryProblems } from '../src/lib/boundary.mjs';

const dir = process.argv[2] || 'dist';
const jsonOut = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null;
const CANARY = 'CANARY-NO-DISPLAY-RIGHTS';
// A4: text of items the item-level permission policy excludes. Same rule: nowhere in the site or its search index.
const ITEM_CANARY = 'CANARY-ITEM-EXCLUDED';
// A3: an earlier headline of an item whose source has no headline-history right. Same rule: nowhere in the site or its index.
const HISTORY_CANARY = '[NH-XQ]';   // two-letter parts: invisible to the grouping tokeniser (fixtures/site/world.mjs)
// The news beside History & Impact pieces is chosen with no date filter (any
// retained story), so these pages must not call it today's or current news.
const NOT_TODAY = /today[’']s (?:reporting|coverage|headlines|news on)|In the news now|Current reporting|current reporting|Nothing current/;
const MAX_FILES = 15000, MAX_HTML = 500_000, MAX_HTML_GZ = 80_000, MAX_JS = 40_000, MAX_CSS = 60_000;
const errs = [], warn = [];
const walk = d => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
// Pagefind writes its index files gzip-compressed, and the decompressed bytes begin with a short marker ("pagefind_dcd"); read them
// whichever way round a version puts the two, or neither.
const MARKER = Buffer.from('pagefind_dcd');
const unmark = b => (b.subarray(0, MARKER.length).equals(MARKER) ? b.subarray(MARKER.length) : b);
const unpack = buf => {
  let b = unmark(buf);
  try { b = gunzipSync(b); } catch { /* not gzip */ }
  return unmark(b);
};
const files = walk(dir);
const rel = p => '/' + relative(dir, p).split('\\').join('/');
const exists = new Set(files.map(rel));
const html = files.filter(f => f.endsWith('.html'));
let bytes = 0; const byType = {};
for (const f of files) { const s = statSync(f).size; bytes += s; const t = extname(f) || 'other'; byType[t] = (byType[t] || { n: 0, bytes: 0 }); byType[t].n++; byType[t].bytes += s; }

if (files.length >= MAX_FILES) errs.push(`file count ${files.length} reaches the ${MAX_FILES} limit`);
// Canary: text files, plus Pagefind's compressed index.
for (const f of files) {
  let buf = readFileSync(f);
  if (f.includes(`${'/'}pagefind${'/'}`) && /\.pf_/.test(f)) { buf = unpack(buf); }
  if (buf.includes(CANARY)) errs.push(`canary found in ${rel(f)}`);
  if (buf.includes(ITEM_CANARY)) errs.push(`item-policy canary found in ${rel(f)}`);
  if (buf.includes(HISTORY_CANARY)) errs.push(`history canary found in ${rel(f)}`);
}
const synthetic = existsSync(join(dir, 'status.json')) && JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')).synthetic;
// Attribution context from the snapshot the site was built from (absent only if the site was built some other way).
const SNAP_PATH = new URL('../src/data/snapshot.json', import.meta.url);
const SNAP = existsSync(SNAP_PATH) ? JSON.parse(readFileSync(SNAP_PATH, 'utf8')) : null;
// The final boundary, checked again on what the site was built from: a Public build must come from a Public-sealed snapshot with no Personal metadata.
if (SNAP) { const bp = snapshotBoundaryProblems(SNAP, 'public'); if (bp.length) errs.push(`snapshot boundary: ${bp.join('; ')}`); }
const CREDIT = SNAP ? {
  attribution: SNAP.attribution || {},
  items: new Map(SNAP.items.filter(i => (SNAP.attribution || {})[i.src]).map(i => [i.id, i])),
  groups: new Map(SNAP.groups.map(g => [g.id, { first: g.first, items: g.items }])),
  all: new Map(SNAP.items.map(i => [i.id, { id: i.id, title: i.title }])),
} : null;
const creditStats = { sources: CREDIT ? Object.keys(CREDIT.attribution).length : 0, items: CREDIT ? CREDIT.items.size : 0, blocks: 0, pagesWithCredit: 0, excerptLabels: 0 };
// Items the snapshot left out because their credit could not be complete (no author, or only an address): their links appear nowhere.
let creditExcluded = [];
if (synthetic) { const W = await import('../../fixtures/site/world.mjs'); creditExcluded = W.feedItems().filter(i => i.sourceId === 'open-ledger' && (i.story === 'coast' || i.story === 'quake')).map(i => i.link); }
for (const f of files) {
  if (!creditExcluded.length) break;
  let buf = readFileSync(f);
  if (f.includes(`${'/'}pagefind${'/'}`) && /\.pf_/.test(f)) { buf = unpack(buf); }
  for (const u of creditExcluded) if (buf.includes(u)) errs.push(`an item left out for want of credit appears in ${rel(f)}: ${u}`);
}
// The search index never holds attributed text: author names and notices are words that appear only in credit blocks. A control word
// that must be indexed proves the method can see the index.
if (CREDIT && CREDIT.items.size) {
  const texts = files.filter(f => f.includes(`${'/'}pagefind${'/'}`) && /\.pf_/.test(f)).map(f => unpack(readFileSync(f)).toString('utf8'));
  const forbidden = [...new Set([...CREDIT.items.values()].map(i => i.credit?.by).filter(Boolean))].map(b => b.split(/\s*&\s*/)[0]).concat(Object.values(CREDIT.attribution).flatMap(a => a.notices));
  for (const e of checkIndex(texts, { forbidden, control: 'observatory' })) errs.push(e);
}
// The search index: every indexed page says what kind it is, has a title, and holds no interface wording (search-checks.mjs).
{
  const frags = files.filter(f => f.includes(`${'/'}pagefind${'/'}fragment${'/'}`)).map(f => unpack(readFileSync(f)).toString('utf8'));
  for (const e of checkSearchFragments(frags)) errs.push(`search index: ${e}`);
}
const resolveLink = (from, href) => {
  const u = new URL(href, 'http://site' + rel(from).replace(/index\.html$/, ''));
  let p = decodeURIComponent(u.pathname);
  if (p.endsWith('/')) p += 'index.html';
  return { p, host: u.host };
};
const titles = new Map();
let maxGz = 0;
for (const f of html) {
  const s = readFileSync(f, 'utf8'), r = rel(f);
  if (s.length > MAX_HTML) errs.push(`${r}: ${s.length} bytes of HTML over ${MAX_HTML}`);
  const gz = gzipSync(s).length; if (gz > MAX_HTML_GZ) errs.push(`${r}: ${gz} bytes of compressed HTML over ${MAX_HTML_GZ}`);
  maxGz = Math.max(maxGz, gz);
  if (!/<html lang="en-GB"/.test(s)) errs.push(`${r}: missing lang`);
  const t = (s.match(/<title>([^<]*)<\/title>/) || [])[1];
  if (!t) errs.push(`${r}: missing title`); else titles.set(t, (titles.get(t) || []).concat(r));
  if (!s.includes('href="#main"') || (s.match(/<main\b/g) || []).length !== 1 || !/<main id="main"/.test(s)) errs.push(`${r}: skip link or single <main id="main"> missing`);
  for (const m of s.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    if (!/\bsrc="/.test(m[1])) errs.push(`${r}: inline <script>`);
    else if (!/\bsrc="\//.test(m[1])) errs.push(`${r}: script from another origin`);
  }
  if (/<style\b/.test(s)) errs.push(`${r}: inline <style>`);
  if (/\sstyle="/.test(s)) errs.push(`${r}: style="" attribute`);
  if (/\son[a-z]+="/.test(s)) errs.push(`${r}: inline event handler`);
  if (!/<link rel="manifest" href="\/manifest\.webmanifest">/.test(s) && !/http-equiv="refresh"/.test(s)) errs.push(`${r}: the web app manifest is not linked`);
  for (const m of s.matchAll(/<img\b[^>]*>/g)) if (!/\balt="[^"]+"/.test(m[0])) errs.push(`${r}: image without alt text`);
  for (const m of s.matchAll(/<a\b([^>]*)>/g)) {
    const href = (m[1].match(/\bhref="([^"]*)"/) || [])[1];
    if (href === undefined || href.startsWith('#') || href.startsWith('mailto:')) continue;
    if (/^https?:/.test(href)) {
      if (!/\brel="[^"]*noopener/.test(m[1])) errs.push(`${r}: external link without rel="noopener": ${href}`);
      if (synthetic && !/^https:\/\/[a-z0-9.-]+\.example\//.test(href) && !/creativecommons\.org/.test(href)) errs.push(`${r}: synthetic preview links outside .example: ${href}`);
      continue;
    }
    const { p } = resolveLink(f, href);
    if (!exists.has(p) && !exists.has(p + '/index.html')) errs.push(`${r}: broken link ${href}`);
  }
  for (const m of s.matchAll(/\b(?:src|href)="(\/[^"]*\.(?:css|js|webp|svg|woff2|xml|json))(?:\?[^"]*)?"/g)) if (!exists.has(m[1])) errs.push(`${r}: missing asset ${m[1]}`);
  if (!r.startsWith('/pagefind/')) {
    try { for (const h of [...findRetiredPhrases(s), ...findCorrectionPromises(s)]) errs.push(`${r}: retired wording "${h.phrase}" (${h.why})`); }
    catch (e) { errs.push(`${r}: ${e.message}`); }
  }
  // A3: Observable's own copy asserts a correction, retraction or amendment only inside the two fixed label templates, and
  // earlier headlines never reach the search index. (The corrections page explains the policy in its own words.)
  if (!r.startsWith('/pagefind/') && r !== '/corrections/index.html') {
    try { for (const w of findUnapprovedCorrectionWording(s)) errs.push(`${r}: Observable's own copy says "${w}" outside the fixed correction-label templates`); }
    catch (e) { errs.push(`${r}: ${e.message}`); }
  }
  for (const e of checkCorrectionLabels(s)) errs.push(`${r}: ${e}`);
  for (const e of checkSearchPage(s)) errs.push(`${r}: ${e}`);
  if (CREDIT && !r.startsWith('/pagefind/')) {
    for (const e of checkCredit(s, CREDIT)) errs.push(`${r}: ${e}`);
    const nb = (s.match(/\bdata-credit-item=/g) || []).length; creditStats.blocks += nb; if (nb) creditStats.pagesWithCredit++; creditStats.excerptLabels += (s.match(/\bdata-credit-mod=/g) || []).length;
  }
  for (const m of s.matchAll(/<details\b[^>]*class="rev"[^>]*>/g)) if (!/data-pagefind-ignore/.test(m[0])) errs.push(`${r}: earlier-headline disclosure is not excluded from the search index`);
  if (/^\/story\/[^/]+\/index\.html$/.test(r)) {
    // D3 (src/site/wording.mjs): the header's own marked label must exist and agree with the owner headings.
    for (const e of checkStoryCount(s)) errs.push(`${r}: ${e}`);
    // E: the corrections statement is the conservative one: publisher-marked corrections only where the source's recorded
    // information supports them, and a headline change alone proves nothing. (The retired "at the next update" promise is
    // refused everywhere by findRetiredPhrases.)
    if (!/Observable displays publisher-marked corrections where supported by the source’s recorded information/.test(s) || !/a headline change alone does not establish that a correction has been made/.test(s)) errs.push(`${r}: the story page's corrections statement is missing or changed`);
  }
  if (/^\/(?:history-impact|library)\//.test(r)) { const m = s.match(NOT_TODAY); if (m) errs.push(`${r}: says "${m[0]}" but its news is recent, not filtered to today`); }
  if (synthetic) {
    if (!/name="robots" content="noindex, nofollow"/.test(s)) errs.push(`${r}: synthetic page without noindex`);
    // One consolidated label: the demonstration banner (Base.astro) states that the content is fictional on every page.
    if (!/class="demo-banner"[\s\S]*Fictional content only/.test(s)) errs.push(`${r}: synthetic page without its fictional-content banner`);
  }
}
for (const [t, list] of titles) if (list.length > 1 && !/^Page not found/.test(t)) warn.push(`duplicate title "${t}" on ${list.length} pages`);
for (const f of files) {
  const s = statSync(f).size, r = rel(f);
  if (r.endsWith('.js') && !r.startsWith('/pagefind/') && s > MAX_JS) errs.push(`${r}: ${s} bytes of JS over ${MAX_JS}`);
  if (r.endsWith('.css') && s > MAX_CSS) errs.push(`${r}: ${s} bytes of CSS over ${MAX_CSS}`);
}
// Installable web app (iPhone home screen), with no offline content cache: a manifest and icons, and NOTHING that could keep reading-only, expired or
// restricted publisher text on the device: no service worker file, no registration, no Cache Storage use.
{
  const mp = join(dir, 'manifest.webmanifest');
  if (!existsSync(mp)) errs.push('manifest.webmanifest is missing');
  else {
    let m = null; try { m = JSON.parse(readFileSync(mp, 'utf8')); } catch { errs.push('manifest.webmanifest is not valid JSON'); }
    if (m) {
      if (m.display !== 'standalone') errs.push('manifest: display must be standalone');
      if (m.start_url !== '/' || m.scope !== '/') errs.push('manifest: start_url and scope must be /');
      if (!m.name || !m.short_name) errs.push('manifest: name and short_name are required');
      for (const need of [192, 512]) if (!(m.icons || []).some(i => i.sizes === `${need}x${need}` && existsSync(join(dir, i.src.replace(/^\//, ''))))) errs.push(`manifest: a ${need}px icon that exists is required`);
    }
  }
  for (const f of ['icons/apple-touch-icon.png']) if (!existsSync(join(dir, f))) errs.push(`${f} is missing`);
  for (const f of files) if (/(^|\/)(sw|service-worker|serviceworker)[^/]*\.js$/i.test(f)) errs.push(`a service worker file is present: ${rel(f)}`);
  for (const f of files) if (/\.(?:html|js|mjs)$/.test(f) && !f.includes(`${'/'}pagefind${'/'}`)) { const t = readFileSync(f, 'utf8'); if (/navigator\s*\.\s*serviceWorker|\bcaches\s*\.\s*(?:open|put|add)\b/.test(t)) errs.push(`${rel(f)}: uses a service worker or Cache Storage (no offline content cache is allowed)`); }
}
if (!existsSync(join(dir, '_headers')) || !/Content-Security-Policy: default-src 'self'/.test(readFileSync(join(dir, '_headers'), 'utf8'))) errs.push('_headers with the Content-Security-Policy is missing');
const report = { maxHtmlGzip: maxGz, files: files.length, bytes, html: html.length, byType, errors: errs, warnings: warn, synthetic, credit: creditStats };
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(report, null, 2));
console.log(`dist: ${files.length} files, ${(bytes / 1e6).toFixed(2)} MB, ${html.length} HTML pages, largest page ${(maxGz / 1e3).toFixed(0)} kB compressed`);
for (const [t, v] of Object.entries(byType).sort((a, b) => b[1].n - a[1].n)) console.log(`  ${t.padEnd(14)} ${String(v.n).padStart(6)} files ${(v.bytes / 1e3).toFixed(0).padStart(8)} kB`);
if (CREDIT) console.log(`credit: ${creditStats.items} attributed items of ${creditStats.sources} sources; ${creditStats.blocks} credit blocks on ${creditStats.pagesWithCredit} pages; ${creditStats.excerptLabels} excerpt change labels`);
for (const w of warn) console.log(`warning: ${w}`);
if (errs.length) {
  // Distinct kinds first (identifiers and paths removed), so a long list of one problem does not hide the others.
  const kinds = new Map();
  for (const e of errs) { const k = e.replace(/^\/\S*: /, '').replace(/\b(?:g|it|u-it|s)[0-9a-z-]*\d[0-9a-z-]*\b/g, '#').replace(/\d+/g, 'N').slice(0, 140); kinds.set(k, (kinds.get(k) || 0) + 1); }
  console.error(`\n${errs.length} problem(s), ${kinds.size} kind(s):\n  ${[...kinds].slice(0, 30).map(([k, n]) => `${n} x ${k}`).join('\n  ')}\n\nfirst problems:\n  ${errs.slice(0, 40).join('\n  ')}`);
  process.exit(1);
}
console.log('all dist checks passed');
