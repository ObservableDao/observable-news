// Checks for the fictional DEMONSTRATION build (docs/site/DEMONSTRATION-AND-REMOVAL-PLAN.md). Pure functions over a built
// `dist` directory and the repository's config; no network. It refuses an artifact that:
//   * is missing the demonstration banner, footer links, contact or removal page, or search-engine directives;
//   * carries anything that is not a page, asset or search-index file (maps, archives, keys, databases, workers, functions);
//   * shows a real register publisher (name, host or feed) outside the methodology pages, or any link or host not fictional;
//   * contains a credential-shaped string, desk or outreach material, or evaluation material;
//   * states a response or removal deadline no one approved, or a mailto link when no monitored address is confirmed;
//   * was not produced from the repository's fixtures at this commit (content provenance, not just publisher names).
// And it measures the artifact for the proposed static host. It never contacts anything and never deploys anything.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, extname, basename } from 'node:path';
import { gzipSync, gunzipSync, brotliCompressSync } from 'node:zlib';

export const HOST_LIMITS = Object.freeze({ files: 20_000, fileBytes: 25 * 1024 * 1024, headerRules: 100, headerLineChars: 2000, basis: 'Cloudflare Workers static assets, free plan; documentation read 1 December 2026' });
// Pages where a real organisation or licensing authority may be named as METHODOLOGY (how sources are chosen, licences, contact).
export const METHODOLOGY_PAGES = new Set(['/about/index.html', '/about/sources/index.html', '/about/bigger-picture/index.html', '/contact/index.html', '/removal/index.html', '/corrections/index.html', '/privacy/index.html', '/accessibility/index.html', '/credits/index.html', '/status/index.html']);
const TEXT_EXT = new Set(['.html', '.css', '.js', '.json', '.xml', '.txt', '.svg']);
const ALLOWED_EXT = new Set(['.html', '.css', '.js', '.json', '.xml', '.txt', '.svg', '.webp', '.woff2', '.woff', '.wasm', '.ico', '.png', '.webmanifest', '']);
const FORBIDDEN_NAME = /(^|\/)(\.env|\.git|\.npmrc|id_rsa|credentials|secrets?)([./]|$)|\.(map|md|pem|key|crt|log|zip|tar|gz|db|sqlite|ya?ml|toml|ts|mjs|cjs)$|(^|\/)(_worker\.js|_routes\.json|_redirects|functions|node_modules|wrangler)(\/|$|\.)/i;
const PAGEFIND_FILE = /^\/pagefind\/.+\.(pf_meta|pf_index|pf_fragment|pagefind|js|css|wasm|json)$|^\/pagefind\//;
const SECRET = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'a private key block'], [/\bgh[pousr]_[A-Za-z0-9]{20,}/, 'a GitHub token'], [/\bgithub_pat_[A-Za-z0-9_]{20,}/, 'a GitHub token'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'an AWS access key id'], [/\bxox[baprs]-[A-Za-z0-9-]{10,}/, 'a Slack token'], [/\bsk-[A-Za-z0-9]{20,}/, 'an API key'], [/Authorization:\s*Bearer\s+\S{12,}/i, 'a bearer credential'],
  [/\bCLOUDFLARE_API_TOKEN\b|\bCF_API_TOKEN\b|\bNPM_TOKEN\b/, 'a credential variable name'],
];
const PRIVATE = [
  [/observable-news-desk/i, 'the private desk repository'], [/\bDIPR-[A-Za-z]/, 'MOD correspondence addressing'], [/@mod\.gov\.uk/i, 'a MOD address'], [/\boutreach\//i, 'outreach drafts'],
  [/verification-runs|verify-feeds|inspect-feed-structure/i, 'verification tooling output'], [/eval-pilot|pilot-score|gold[- ]label|\blabeller\b|inter-?annotator/i, 'evaluation material'],
];
const DEADLINE = /\bwithin\s+(?:\d+|one|two|three|four|five|seven|ten|fourteen|a|\w+-\w+)\s+(?:working\s+|business\s+)?(?:hours?|days?|weeks?)\b|\b\d+\s*(?:working\s+|business\s+)?(?:hours?|days?)\s+(?:to|for)\s+(?:respond|reply|acknowledge|remove)|\bwe will (?:respond|reply|remove|acknowledge)[^.]{0,40}\b(?:by|within|before)\b/i;
const BAD_ADDRESS = /(^|[^a-z])(placeholder|your[-_.]?name|todo|changeme|example|invalid|test)([^a-z]|$)|\.(invalid|test|example|localhost)$|^[^@]*@(localhost|127\.)/i;
export const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

export function validateConfig(c) {
  const e = [];
  if (!c || typeof c !== 'object') return ['config/demonstration.json is not an object'];
  const ct = c.contact || {};
  for (const k of Object.keys(ct)) if (!['address', 'monitoredConfirmedBy', 'monitoredConfirmedAt'].includes(k)) e.push(`contact.${k} is not a known field`);
  if (ct.address != null && typeof ct.address !== 'string') e.push('contact.address must be null or a string');
  const d = c.deadlines || {};
  for (const k of ['acknowledgement', 'removal']) if (d[k] != null) e.push(`deadlines.${k} is set; no deadline has been approved (null means none is stated)`);
  return e;
}

// Deployment readiness of the contact route. Not ready is the normal state until Dream records a real monitored address.
export function contactReadiness(c, today = new Date().toISOString().slice(0, 10)) {
  const why = []; const ct = (c && c.contact) || {};
  if (!ct.address) why.push('no contact address has been recorded (config/demonstration.json contact.address is null)');
  else {
    if (!EMAIL.test(ct.address)) why.push('contact.address is not a valid email address');
    if (BAD_ADDRESS.test(ct.address)) why.push('contact.address looks like a placeholder or a reserved test address');
  }
  if (!ct.monitoredConfirmedBy || typeof ct.monitoredConfirmedBy !== 'string') why.push('nobody has confirmed that the address is monitored (contact.monitoredConfirmedBy)');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ct.monitoredConfirmedAt || '') || Number.isNaN(Date.parse(ct.monitoredConfirmedAt))) why.push('contact.monitoredConfirmedAt must be a real YYYY-MM-DD date');
  else if (ct.monitoredConfirmedAt > today) why.push('contact.monitoredConfirmedAt is in the future');
  return { ready: why.length === 0, why };
}

const walk = d => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.ceil(p / 100 * s.length) - 1)] : 0; };
const hostOf = u => { try { return new URL(u).hostname.toLowerCase(); } catch { return null; } };

// Real register publishers, reduced to what could appear in a page: full names (5+ characters), hosts, feed hosts and urls.
export function realPublisherMarkers(register) {
  const names = new Set(), hosts = new Set();
  for (const s of register.sources || []) {
    if (s.name && s.name.length >= 5) names.add(s.name);
    for (const u of [s.homepage, s.termsUrl, ...(s.feeds || []).map(f => f && f.url)]) { const h = hostOf(u); if (h) { hosts.add(h); hosts.add(h.replace(/^www\./, '')); } }
  }
  return { names: [...names], hosts: [...hosts].filter(h => h.includes('.')) };
}

export function checkDemonstration({ dir, config, register, snapshot = null, regenerated = null, today }) {
  const errors = [], warnings = [];
  const files = walk(dir);
  const rel = p => '/' + relative(dir, p).split('\\').join('/');
  errors.push(...validateConfig(config).map(x => `config: ${x}`));
  const htmlFiles = files.filter(f => f.endsWith('.html') && !rel(f).startsWith('/pagefind/'));
  const marks = realPublisherMarkers(register);
  const confirmed = contactReadiness(config, today).ready ? config.contact.address : null;
  let mailtos = 0, brotliMax = 0;

  // 1. Artifact contents.
  for (const f of files) {
    const r = rel(f), ext = extname(f).toLowerCase();
    if (rel(f) === '/_headers') continue;
    if (FORBIDDEN_NAME.test(r) && !PAGEFIND_FILE.test(r)) errors.push(`${r}: a file type that must never be in the artifact`);
    else if (!ALLOWED_EXT.has(ext) && !PAGEFIND_FILE.test(r)) errors.push(`${r}: unexpected file type ${ext || '(none)'}`);
  }
  for (const f of files) if (/(^|\/)(feed|atom|rss)[^/]*\.(xml|rss|atom)$/i.test(rel(f)) || /\/feed\.xml$/i.test(rel(f))) errors.push(`${rel(f)}: a feed file is present; the demonstration offers no feed`);
  for (const n of ['_worker.js', '_routes.json', '_redirects', 'functions', 'wrangler.toml', 'wrangler.json']) if (existsSync(join(dir, n))) errors.push(`${n} is present: the demonstration is assets only, with no Worker script, Functions or redirects`);

  // 2. Per page: banner, footer links, directives, deadlines, mailto, markers.
  for (const f of htmlFiles) {
    const s = readFileSync(f, 'utf8'), r = rel(f);
    if (!/class="demo-banner"/.test(s) || !/>Demonstration</.test(s)) errors.push(`${r}: no demonstration banner`);
    if (!/collects no real news/.test(s)) errors.push(`${r}: the banner lacks the development-status wording`);
    if ((s.match(/href="\/contact\/"/g) || []).length < 2 || (s.match(/href="\/removal\/"/g) || []).length < 2) errors.push(`${r}: contact and removal links must be in both the banner and the footer`);
    if (!/name="robots" content="noindex, nofollow"/.test(s)) errors.push(`${r}: no noindex directive`);
    if (/rel="canonical"|rel="sitemap"/.test(s)) errors.push(`${r}: a canonical or sitemap link invites indexing`);
    // Bigger Picture assessments, wherever shown, must say that they are fictional editorial examples.
    if (/class="bp[ "]|id="bpf-h"|id="bp-h"/.test(s) && !/Fictional editorial example/.test(s)) errors.push(`${r}: a Bigger Picture assessment without its "Fictional editorial example" label`);
    // No feed: a subscribable Daily Briefing would imply a live news service.
    if (/application\/atom\+xml|application\/rss\+xml|href="[^"]*feed\.xml"/i.test(s)) errors.push(`${r}: links to a feed; the demonstration offers none`);
    if (/no permissions? from any publisher/i.test(s)) errors.push(`${r}: says there are no permissions from any publisher; some sources have recorded open-licence permissions`);
    if ((r === '/contact/index.html' || r === '/removal/index.html') && DEADLINE.test(s.replace(/<[^>]+>/g, ' ')) && !config?.deadlines?.acknowledgement && !config?.deadlines?.removal) errors.push(`${r}: states a response or removal deadline that has not been approved`);
    for (const m of s.matchAll(/href="mailto:([^"]*)"/g)) { mailtos++; if (!confirmed || m[1] !== confirmed) errors.push(`${r}: a mailto link to an address that is not the confirmed monitored address`); }
    gzipSync(s); brotliMax = Math.max(brotliMax, brotliCompressSync(Buffer.from(s)).length);
  }
  for (const p of ['/contact/index.html', '/removal/index.html']) if (!existsSync(join(dir, p))) errors.push(`${p}: page missing`);
  if (!confirmed && mailtos) errors.push('a mailto link exists but no monitored address is confirmed');
  const removal = existsSync(join(dir, 'removal/index.html')) ? readFileSync(join(dir, 'removal/index.html'), 'utf8') : '';
  for (const need of ['Stopping future collection', 'Removing material that is displayed', 'Cached or derived content', 'Acknowledging correspondence', 'silence']) if (removal && !removal.includes(need)) errors.push(`/removal/: missing "${need}"`);
  const about = existsSync(join(dir, 'about/index.html')) ? readFileSync(join(dir, 'about/index.html'), 'utf8') : '';
  if (about && !/contains fictional material only and collects no real news/.test(about)) errors.push('/about/: the development-status statement is missing');
  if (about && !/endorsement by, any publisher/.test(about)) errors.push('/about/: the no-partnership-or-endorsement statement is missing');
  if (!existsSync(join(dir, '_headers')) || !/X-Robots-Tag: noindex, nofollow/.test(readFileSync(join(dir, '_headers'), 'utf8'))) errors.push('_headers: X-Robots-Tag noindex is missing');
  if (!existsSync(join(dir, 'robots.txt')) || !/Disallow:\s*\/\s*$/m.test(readFileSync(join(dir, 'robots.txt'), 'utf8'))) errors.push('robots.txt: "Disallow: /" is missing');
  if (existsSync(join(dir, 'sitemap.xml')) || files.some(f => /sitemap.*\.xml$/i.test(f))) errors.push('a sitemap exists: the demonstration must not invite crawling');

  // 3. Text scan: credentials, private material, real publishers outside methodology pages.
  for (const f of files) {
    const r = rel(f);
    if (!TEXT_EXT.has(extname(f).toLowerCase()) && r !== '/_headers') continue;
    const s = readFileSync(f, 'utf8');
    for (const [re, what] of SECRET) if (re.test(s)) errors.push(`${r}: contains ${what}`);
    for (const [re, what] of PRIVATE) if (re.test(s)) errors.push(`${r}: contains ${what}`);
    if (METHODOLOGY_PAGES.has(r)) continue;
    const low = s.toLowerCase();
    for (const h of marks.hosts) if (low.includes(h)) { errors.push(`${r}: names a real publisher host (${h}) outside the methodology pages`); break; }
    for (const n of marks.names) if (low.includes(n.toLowerCase())) { errors.push(`${r}: names a real register publisher (${n}) outside the methodology pages`); break; }
  }
  // The search index is compressed: look inside it too, for real publishers, credentials and private material.
  let indexLeak = false;
  for (const f of files) {
    const r = rel(f);
    if (!r.startsWith('/pagefind/') || !/\.pf_(fragment|index|meta)$/.test(r)) continue;
    let b = readFileSync(f); try { b = gunzipSync(b); } catch { /* not gzip */ }
    const low = b.toString('utf8').toLowerCase();
    for (const h of marks.hosts) if (low.includes(h)) { errors.push(`${r}: the search index names a real publisher host (${h})`); indexLeak = true; break; }
    for (const n of marks.names) if (low.includes(n.toLowerCase())) { errors.push(`${r}: the search index names a real register publisher (${n})`); indexLeak = true; break; }
    for (const [re, what] of [...SECRET, ...PRIVATE]) if (re.test(b.toString('utf8'))) { errors.push(`${r}: the search index contains ${what}`); indexLeak = true; }
  }
  // Every external link must be fictional (.example), a Creative Commons licence, or on a methodology page.
  for (const f of htmlFiles) {
    const r = rel(f);
    for (const m of readFileSync(f, 'utf8').matchAll(/<a\b[^>]*\bhref="(https?:[^"]*)"/g)) {
      const h = hostOf(m[1]);
      if (!h || h.endsWith('.example') || h === 'creativecommons.org') continue;
      if (!METHODOLOGY_PAGES.has(r)) errors.push(`${r}: link to a real host (${h}) outside the methodology pages`);
    }
  }

  // 4. Provenance: the snapshot is the fixture world, regenerated here, and the artifact was built from it.
  if (!snapshot) errors.push('provenance: no snapshot to check');
  else {
    if (snapshot.synthetic !== true) errors.push('provenance: the snapshot is not marked synthetic');
    if (regenerated && JSON.stringify(regenerated) !== JSON.stringify(snapshot)) errors.push('provenance: the snapshot differs from the one regenerated from fixtures/site at this commit');
    const bad = (snapshot.items || []).filter(i => { const h = hostOf(i.url); return !h || !h.endsWith('.example'); });
    if (bad.length) errors.push(`provenance: ${bad.length} item(s) link outside the reserved .example domain`);
    const badSrc = (snapshot.sources || []).filter(s => { const h = hostOf(s.homepage); return !h || !h.endsWith('.example'); });
    if (badSrc.length) errors.push(`provenance: ${badSrc.length} source(s) have a homepage outside the reserved .example domain`);
    const st = existsSync(join(dir, 'status.json')) ? JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')) : null;
    if (!st) errors.push('provenance: status.json missing from the artifact');
    else if (st.build !== snapshot.buildId) errors.push(`provenance: the artifact was built from snapshot ${st.build}, not ${snapshot.buildId}`);
  }

  // 5. Measurements.
  const sizes = files.map(f => ({ path: rel(f), bytes: statSync(f).size }));
  const gz = htmlFiles.map(f => ({ path: rel(f), gzip: gzipSync(readFileSync(f)).length }));
  const largest = sizes.reduce((a, b) => (b.bytes > a.bytes ? b : a), { path: '', bytes: 0 });
  const headerLines = existsSync(join(dir, '_headers')) ? readFileSync(join(dir, '_headers'), 'utf8').split('\n') : [];
  const headerRules = headerLines.filter(l => l && !/^\s/.test(l) && !l.startsWith('#')).length;
  const longestHeaderLine = Math.max(0, ...headerLines.map(l => l.length));
  const pf = sizes.filter(x => x.path.startsWith('/pagefind/'));
  const entry = existsSync(join(dir, 'pagefind/pagefind-entry.json')) ? JSON.parse(readFileSync(join(dir, 'pagefind/pagefind-entry.json'), 'utf8')) : null;
  const host = {
    basis: HOST_LIMITS.basis,
    files: { count: files.length, limit: HOST_LIMITS.files, ok: files.length < HOST_LIMITS.files },
    largestFile: { ...largest, limit: HOST_LIMITS.fileBytes, ok: largest.bytes < HOST_LIMITS.fileBytes },
    headerRules: { count: headerRules, limit: HOST_LIMITS.headerRules, ok: headerRules <= HOST_LIMITS.headerRules },
    longestHeaderLine: { chars: longestHeaderLine, limit: HOST_LIMITS.headerLineChars, ok: longestHeaderLine <= HOST_LIMITS.headerLineChars },
    noWorkerScript: !['_worker.js', 'functions', '_routes.json'].some(n => existsSync(join(dir, n))),
    note: 'These are the documented limits. That the _headers rules actually apply on the host is checked at the hosted-testing gate, not here.',
  };
  for (const [k, v] of Object.entries(host)) if (v && v.ok === false) errors.push(`host compatibility: ${k} is over its limit`);
  const report = {
    files: files.length, htmlPages: htmlFiles.length, totalBytes: sizes.reduce((n, x) => n + x.bytes, 0), largestAsset: largest,
    byType: Object.fromEntries([...new Set(sizes.map(x => extname(x.path) || 'other'))].map(t => { const l = sizes.filter(x => (extname(x.path) || 'other') === t); return [t, { files: l.length, bytes: l.reduce((n, x) => n + x.bytes, 0) }]; })),
    compressedPages: { gzipMax: Math.max(0, ...gz.map(x => x.gzip)), gzipP95: pct(gz.map(x => x.gzip), 95), gzipMedian: pct(gz.map(x => x.gzip), 50), brotliMax, largestPage: gz.reduce((a, b) => (b.gzip > (a.gzip || 0) ? b : a), {}) },
    searchIndex: { files: pf.length, bytes: pf.reduce((n, x) => n + x.bytes, 0), pageFragments: pf.filter(x => x.path.endsWith('.pf_fragment')).length, entryFilePresent: !!entry, realPublisherOrPrivateContentFound: indexLeak },
    host, contact: contactReadiness(config, today), provenance: { snapshotBuild: snapshot?.buildId ?? null, regeneratedMatches: regenerated ? JSON.stringify(regenerated) === JSON.stringify(snapshot) : null },
  };
  return { errors, warnings, report };
}
