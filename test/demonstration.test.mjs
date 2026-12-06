// The fictional demonstration artifact: banner, status wording, contact and removal routes, search directives, strict
// separation from real collection, content provenance, and measurement. Uses small built-to-order dist directories.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { gzipSync } from 'node:zlib';
import { checkDemonstration, contactReadiness, validateConfig, realPublisherMarkers, HOST_LIMITS } from '../src/site/demonstration.mjs';

const CONFIG = JSON.parse(readFileSync(new URL('../config/demonstration.json', import.meta.url), 'utf8'));
const REGISTER = JSON.parse(readFileSync(new URL('../config/sources.json', import.meta.url), 'utf8'));
const SNAP = { synthetic: true, buildId: 'abc123def456', items: [{ id: 'a', url: 'https://example-wire.example/a' }], sources: [{ id: 'example-wire', homepage: 'https://example-wire.example/' }] };
const TODAY = '2026-12-02';
const BANNER = '<div class="demo-banner" role="region"><strong class="demo-tag">Demonstration</strong><span>Fictional content only. Observable is in development: this site collects no real news, and no publisher has partnered with or endorsed it.</span><a href="/contact/">Contact</a><a href="/removal/">Removal requests</a></div>';
const FOOT = '<footer><a href="/contact/">Contact</a><a href="/removal/">Removal requests</a></footer>';
const page = (body = '') => `<!doctype html><html lang="en-GB"><head><meta name="robots" content="noindex, nofollow"><title>t</title></head><body>${BANNER}<main id="main">${body}</main>${FOOT}</body></html>`;
const REMOVAL = '<ol><li>Stopping future collection.</li><li>Removing material that is displayed.</li><li>Cached or derived content.</li><li>Acknowledging correspondence.</li></ol><p>A publisher’s silence is never permission.</p>';
const ABOUT = '<p>This demonstration contains fictional material only and collects no real news. Nothing implies a partnership with, or an endorsement by, any publisher.</p>';

function makeDist(over = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'demo-'));
  const put = (rel, content) => { const p = join(dir, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, content); };
  put('index.html', page('<h1>Sample: A fictional headline</h1><a href="https://example-wire.example/a" rel="noopener">Example Wire</a>'));
  put('about/index.html', page(ABOUT)); put('contact/index.html', page('<p>No monitored contact address has been set up yet.</p>')); put('removal/index.html', page(REMOVAL));
  put('404.html', page('<p>Not found</p>'));
  put('_headers', "/*\n  Content-Security-Policy: default-src 'self'\n  X-Robots-Tag: noindex, nofollow\n");
  put('robots.txt', 'User-agent: *\nDisallow: /\n');
  put('status.json', JSON.stringify({ build: SNAP.buildId, synthetic: true }));
  put('pagefind/pagefind-entry.json', '{}'); put('pagefind/fragment/x.pf_fragment', gzipSync(Buffer.from('Sample: A fictional headline')));
  for (const [rel, c] of Object.entries(over)) { if (c === null) continue; put(rel, c); }
  return dir;
}
const run = (dir, extra = {}) => checkDemonstration({ dir, config: CONFIG, register: REGISTER, snapshot: SNAP, regenerated: SNAP, today: TODAY, ...extra });
const has = (r, re) => r.errors.some(e => re.test(e));

test('D1 a complete demonstration artifact passes and is measured', () => {
  const r = run(makeDist());
  assert.deepEqual(r.errors, []);
  assert.equal(r.report.htmlPages, 5);
  assert.ok(r.report.files >= 9 && r.report.totalBytes > 0 && r.report.largestAsset.path);
  assert.equal(r.report.host.files.limit, 20000); assert.equal(r.report.host.headerRules.limit, 100);
  assert.equal(r.report.host.noWorkerScript, true);
  assert.equal(HOST_LIMITS.fileBytes, 25 * 1024 * 1024);
});

test('D2 a page without the banner, the status wording or the footer links fails', () => {
  assert.ok(has(run(makeDist({ 'extra/index.html': '<html lang="en-GB"><head><meta name="robots" content="noindex, nofollow"></head><body><main id="main">x</main></body></html>' })), /extra\/index.html: no demonstration banner/));
  assert.ok(has(run(makeDist({ 'extra/index.html': page().replace('collects no real news', 'is fine') })), /development-status wording/));
  assert.ok(has(run(makeDist({ 'extra/index.html': page().replace(FOOT, '') })), /both the banner and the footer/));
});

test('D3 search directives: noindex everywhere, X-Robots-Tag, robots.txt, no sitemap or canonical; and they are not described as access control', () => {
  assert.ok(has(run(makeDist({ 'x/index.html': page().replace('<meta name="robots" content="noindex, nofollow">', '') })), /no noindex/));
  assert.ok(has(run(makeDist({ '_headers': "/*\n  Content-Security-Policy: default-src 'self'\n" })), /X-Robots-Tag/));
  assert.ok(has(run(makeDist({ 'robots.txt': 'User-agent: *\nAllow: /\n' })), /Disallow/));
  assert.ok(has(run(makeDist({ 'sitemap.xml': '<urlset/>' })), /sitemap/));
  assert.ok(has(run(makeDist({ 'x/index.html': page().replace('</head>', '<link rel="canonical" href="https://x.example/"></head>') })), /canonical/));
});

test('D4 with no monitored address recorded, there is no mailto link, and a placeholder cannot be approved', () => {
  assert.equal(CONFIG.contact.address, null);
  assert.ok(has(run(makeDist({ 'contact/index.html': page('<a href="mailto:contact@example.org">mail</a>') })), /mailto/));
  const c = contactReadiness(CONFIG, TODAY);
  assert.equal(c.ready, false); assert.ok(c.why.length >= 2);
  for (const bad of ['placeholder@observable.invalid', 'contact@example.com', 'todo@x.org', 'not an address', 'me@localhost'])
    assert.equal(contactReadiness({ contact: { address: bad, monitoredConfirmedBy: 'Dream', monitoredConfirmedAt: '2026-12-01' } }, TODAY).ready, false, bad);
  assert.equal(contactReadiness({ contact: { address: 'news@observable-real.org', monitoredConfirmedBy: 'Dream', monitoredConfirmedAt: '2026-12-01' } }, TODAY).ready, true);
  assert.equal(contactReadiness({ contact: { address: 'news@observable-real.org', monitoredConfirmedBy: '', monitoredConfirmedAt: '2026-12-01' } }, TODAY).ready, false);
  assert.equal(contactReadiness({ contact: { address: 'news@observable-real.org', monitoredConfirmedBy: 'Dream', monitoredConfirmedAt: '2027-01-01' } }, TODAY).ready, false);
});

test('D5 a confirmed address may appear as a mailto link, and only that address', () => {
  const cfg = { ...CONFIG, contact: { address: 'news@observable-real.org', monitoredConfirmedBy: 'Dream', monitoredConfirmedAt: '2026-12-01' } };
  assert.deepEqual(run(makeDist({ 'contact/index.html': page('<a href="mailto:news@observable-real.org">mail</a>') }), { config: cfg }).errors, []);
  assert.ok(has(run(makeDist({ 'contact/index.html': page('<a href="mailto:other@observable-real.org">mail</a>') }), { config: cfg }), /not the confirmed/));
});

test('D6 no unapproved deadline is stated, and approving one needs a reviewed config change', () => {
  assert.ok(has(run(makeDist({ 'removal/index.html': page(REMOVAL + '<p>We will respond within 7 days.</p>') })), /deadline/));
  assert.ok(has(run(makeDist({ 'contact/index.html': page('<p>We will acknowledge within two working days.</p>') })), /deadline/));
  assert.ok(validateConfig({ ...CONFIG, deadlines: { acknowledgement: 7, removal: null } }).some(e => /no deadline has been approved/.test(e)));
  assert.deepEqual(validateConfig(CONFIG), []);
});

test('D7 the removal page distinguishes the four things and says silence is not permission', () => {
  assert.ok(has(run(makeDist({ 'removal/index.html': page('<p>Remove it.</p>') })), /\/removal\/: missing/));
  assert.deepEqual(run(makeDist({ 'removal/index.html': page(REMOVAL) })).errors, []);
});

test('D8 the about page carries the accurate status wording and does not claim "no permissions from any publisher"', () => {
  assert.ok(has(run(makeDist({ 'about/index.html': page('<p>Fiction.</p>') })), /development-status statement/));
  assert.ok(has(run(makeDist({ 'x/index.html': page('<p>Observable has no permissions from any publisher.</p>') })), /no permissions from any publisher/));
});

test('D9 a real register publisher (name, host or feed) outside the methodology pages fails; on a methodology page it is allowed', () => {
  const real = REGISTER.sources.find(s => s.id === 'global-voices') || REGISTER.sources[0];
  const host = new URL(real.homepage).hostname;
  assert.ok(has(run(makeDist({ 'story/x/index.html': page(`<p>${real.name}</p>`) })), /real register publisher/));
  assert.ok(has(run(makeDist({ 'story/x/index.html': page(`<a href="https://${host}/a" rel="noopener">x</a>`) })), /real publisher host|link to a real host/));
  assert.deepEqual(run(makeDist({ 'about/sources/index.html': page(`${ABOUT}<p>${real.name} publishes under a Creative Commons licence (<a href="https://${host}/terms" rel="noopener">terms</a>).</p>`) })).errors, []);
  const m = realPublisherMarkers(REGISTER);
  assert.ok(m.names.length > 3 && m.hosts.length > 3);
});

test('D10 a real publisher inside the compressed search index fails', () => {
  const real = REGISTER.sources[0];
  assert.ok(has(run(makeDist({ 'pagefind/fragment/y.pf_fragment': gzipSync(Buffer.from(`headline from ${real.name}`)) })), /search index names a real register publisher/));
});

test('D11 credentials, desk or outreach material and evaluation material fail wherever they appear', () => {
  const fake = 'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6';
  assert.ok(has(run(makeDist({ 'assets/app.js': `const t="${fake}"` })), /GitHub token/));
  assert.ok(has(run(makeDist({ 'a/index.html': page('-----BEGIN ' + 'PRIVATE KEY-----') })), /private key/));
  assert.ok(has(run(makeDist({ 'about/index.html': page(ABOUT + '<p>see DIPR-CrownCopyrightLicensing</p>') })), /MOD correspondence/));
  assert.ok(has(run(makeDist({ 'about/index.html': page(ABOUT + '<p>observable-news-desk</p>') })), /private desk/));
  assert.ok(has(run(makeDist({ 'about/index.html': page(ABOUT + '<p>gold label set, eval-pilot</p>') })), /evaluation material/));
});

test('D12 only pages and assets: no maps, archives, keys, workers, functions, redirects, or markdown', () => {
  for (const f of ['x.js.map', 'notes.md', 'id_rsa', 'secret.pem', 'backup.zip', 'data.sqlite', '_worker.js', '_redirects', 'config.yaml']) assert.ok(has(run(makeDist({ [f]: 'x' })), /must never be in the artifact|assets only/), f);
  assert.ok(has(run(makeDist({ 'functions/api.js': 'x' })), /must never|assets only/));
  assert.ok(has(run(makeDist({ 'thing.exe': 'x' })), /unexpected file type/));
});

test('D12b the installable-app manifest is an allowed asset type', () => {
  assert.ok(!has(run(makeDist({ 'manifest.webmanifest': '{}' })), /unexpected file type/));
});

test('D13 links to real hosts and items outside the reserved .example domain fail provenance', () => {
  assert.ok(has(run(makeDist({ 'story/x/index.html': page('<a href="https://www.bbc.co.uk/news" rel="noopener">x</a>') })), /link to a real host/));
  assert.ok(has(run(makeDist(), { snapshot: { ...SNAP, items: [{ id: 'a', url: 'https://news.real.org/a' }] } }), /outside the reserved .example/));
  assert.ok(has(run(makeDist(), { snapshot: { ...SNAP, synthetic: false } }), /not marked synthetic/));
  assert.ok(has(run(makeDist(), { regenerated: { ...SNAP, buildId: 'zzz' } }), /differs from the one regenerated/));
  assert.ok(has(run(makeDist({ 'status.json': JSON.stringify({ build: 'other', synthetic: true }) })), /built from snapshot other/));
});

test('D14 host compatibility is measured against documented limits, and a Worker script fails', () => {
  const rules = Array.from({ length: 101 }, (_, i) => `/p${i}\n  X-A: b`).join('\n');
  const r = run(makeDist({ '_headers': `${rules}\n/*\n  X-Robots-Tag: noindex, nofollow\n` }));
  assert.ok(has(r, /headerRules is over its limit/));
  assert.ok(has(run(makeDist({ '_headers': "/*\n  X-Robots-Tag: noindex, nofollow\n  X-Long: " + 'a'.repeat(2100) + '\n' })), /longestHeaderLine is over/));
});

test('D15 the committed config records no address and no deadline, and the readiness command refuses', () => {
  assert.equal(CONFIG.contact.address, null); assert.equal(CONFIG.contact.monitoredConfirmedBy, null);
  assert.equal(CONFIG.deadlines.acknowledgement, null); assert.equal(CONFIG.deadlines.removal, null);
  assert.equal(contactReadiness(CONFIG).ready, false);
});

test('D16 no deployment: nothing in the repository deploys the demonstration, schedules it, or holds a Cloudflare credential', () => {
  for (const f of readdirSync(new URL('../.github/workflows/', import.meta.url))) {
    const s = readFileSync(new URL(`../.github/workflows/${f}`, import.meta.url), 'utf8');
    assert.ok(!/wrangler|CLOUDFLARE_|pages deploy|workers\/scripts|cloudflare\/wrangler-action/i.test(s), `${f} must not deploy to Cloudflare`);
  }
});

test('D17 a Bigger Picture assessment without its fictional-editorial label fails; with it, passes', () => {
  const bp = label => `<aside class="bp cr"><h2 id="bp-h" class="bp-h">The Bigger Picture</h2>${label}<ol><li>Fictional answer</li></ol></aside>`;
  assert.ok(has(run(makeDist({ 'story/g1/index.html': page(bp('')) })), /Bigger Picture assessment without its "Fictional editorial example" label/));
  assert.deepEqual(run(makeDist({ 'story/g1/index.html': page(bp('<p><span class="demo">Fictional editorial example</span>: written for this demonstration.</p>')) })).errors, []);
});

test('D18 the Daily Briefing has no feed: no feed file, no autodiscovery link, no link to one', () => {
  assert.ok(has(run(makeDist({ 'briefing/feed.xml': '<feed xmlns="http://www.w3.org/2005/Atom"/>' })), /a feed file is present/));
  assert.ok(has(run(makeDist({ 'briefing/index.html': page('<a href="/briefing/feed.xml">Briefing feed</a>') })), /links to a feed/));
  const head = page().replace('<title>t</title>', '<title>t</title><link rel="alternate" type="application/atom+xml" href="/x">');
  assert.ok(has(run(makeDist({ 'briefing/index.html': head })), /links to a feed/));
});

test('D19 the artifact records the exact tested source: commit, tree, pull request commits and a manifest of every dist file', async () => {
  const { provenanceRecord, distManifest } = await import('../src/site/provenance.mjs');
  const dir = makeDist();
  const m = distManifest(dir);
  assert.equal(m.files, readdirSyncDeep(dir).length);
  assert.match(m.sha256, /^[0-9a-f]{64}$/);
  assert.equal(distManifest(dir).sha256, m.sha256, 'the manifest is deterministic');
  const env = { GITHUB_SHA: 'a'.repeat(40), GITHUB_EVENT_NAME: 'pull_request', GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '1', PR_NUMBER: '27', PR_HEAD_SHA: 'b'.repeat(40), PR_BASE_SHA: 'c'.repeat(40) };
  const rec = provenanceRecord({ env, treeSha: 'd'.repeat(40), manifest: m });
  assert.deepEqual([rec.testedCommit, rec.testedTree, rec.pullRequest.number, rec.pullRequest.headCommit, rec.dist.files], ['a'.repeat(40), 'd'.repeat(40), 27, 'b'.repeat(40), m.files]);
  assert.match(rec.note, /temporary merge commit/, 'a pull request run says its commit is not the final merge commit');
  assert.equal(provenanceRecord({ env: { ...env, GITHUB_EVENT_NAME: 'workflow_dispatch' }, treeSha: 'd'.repeat(40), manifest: m }).pullRequest, undefined);
  assert.throws(() => provenanceRecord({ env: { GITHUB_SHA: 'x' }, treeSha: 'd'.repeat(40), manifest: m }), /commit id/);
  assert.throws(() => provenanceRecord({ env, treeSha: 'nope', manifest: m }), /tree id/);
  const flat = JSON.stringify(rec); assert.ok(!/token|secret|password/i.test(flat), 'no credential-like field');
  const text = readFileSync(new URL('../.github/workflows/site.yml', import.meta.url), 'utf8');
  assert.match(text, /record-provenance\.mjs/); assert.match(text, /site\/provenance\.json/); assert.match(text, /site\/dist-manifest\.sha256/);
});
function readdirSyncDeep(d) { return readdirSync(d, { recursive: true, withFileTypes: true }).filter(e => e.isFile()); }
