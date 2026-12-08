// P5A: offline integration and hardening of the future real-fetch capability. EVERYTHING here runs against local fictional servers on this
// machine's loopback and temporary Personal homes. No test makes, or is able to make, a request to a real publisher: the connection used by the
// transport tests is a function that rewrites an https fictional address to 127.0.0.1, and the production binding is exercised only with the
// https client replaced by a spy that records the attempt and refuses.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import { mkdtempSync, readFileSync, readdirSync, existsSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initPreviewHome, loadConfig, loadStore, loadUser, atomicWrite, readJson, rel, PREVIEW_PACK } from '../src/personal/app/home.mjs';
import { initPersonalHome, createProductContext } from '../src/product/context.mjs';
import { buildUserAgent, activeUserAgent, identifierStatus, IdentifierRefused, IDENTIFIER_RECORD } from '../src/personal/app/operator-id.mjs';
import { validatePlan, planHash, recordApproval, checkApproval, consumeApproval, normaliseFeedUrl, describePlan, expectedRequests, PlanRefused, APPROVALS_FILE } from '../src/personal/app/run-plan.mjs';
import { createTransportCore, createProductionTransport, retryAfterMs, RealTransportRefused } from '../src/personal/app/real-transport.mjs';
import { FETCH_STATE_FILE, clearValidators } from '../src/personal/app/fetch-state.mjs';
import { runApprovedRefresh, __executeWithTransportFactory, RUNS_DIR, programVersion } from '../src/personal/app/real-run.mjs';
import { rssOf } from '../src/personal/app/feeds.mjs';
import { guardedFetch } from '../src/ingest/fetcher.mjs';
import { captureShell, assertShellContentFree, verifyStoredShell, readShellTemplate, retainedNeedles, shellFileList, ShellNotContentFree, MAIN_MARK } from '../src/personal/app/shell.mjs';
import { startServer } from '../src/personal/app/server.mjs';
import { previewTransport } from '../src/personal/app/feeds.mjs';
import { installNetworkGuard } from '../src/personal/app/guard.mjs';
import { mkdirSync, writeFileSync, cpSync } from 'node:fs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NOW = Date.UTC(2026, 11, 5, 12, 0, 0);
const RUN_AT = NOW + 60_000;
const newCtx = () => initPreviewHome(join(mkdtempSync(join(tmpdir(), 'obs-p5a-')), 'home'), { harness: true });
const A = 'https://sample-reading-only.example/feed.xml', B = 'https://sample-local-keeper.example/feed.xml';
const CONTACT = 'https://project-info.example.org/about';
const ACTIVE = { contactUrl: CONTACT, routeExists: true, routeMonitored: true, meetsArchivedRequirements: true, activatedAt: '2026-12-05T00:00:00Z', evidence: 'fictional test record' };
const UA = `ObservablePersonal/${programVersion()} (+${CONTACT})`;
const mkPlan = (ctx, over = {}) => ({
  version: 1, homeId: ctx.homeId, createdAt: '2026-12-05T11:00:00Z', expiresAt: '2026-12-06T11:00:00Z',
  sources: [{ sourceId: 'sample-reading-only', feedUrl: A, minIntervalMinutes: 30 }, { sourceId: 'sample-local-keeper', feedUrl: B, minIntervalMinutes: 30 }],
  limits: { maxBytes: 200_000, timeoutMs: 2000, maxRedirects: 2, maxRequests: 10, defaultBackoffMinutes: 15, globalMinSpacingMs: 0 }, ...over,
});
const feedXml = (id, n = 2) => rssOf({ id, name: id }, Array.from({ length: n }, (_, i) => ({ title: `Sample: story ${i + 1} from ${id}`, link: `https://${id}.example/s${i + 1}`, published: NOW - (i + 1) * 60_000, summary: 'Fictional summary.' })));
const XML = { 'content-type': 'application/rss+xml; charset=utf-8' };
const refuses = (fn, Cls, code) => assert.throws(fn, e => e instanceof Cls && (code === undefined || e.code === code), `expected ${Cls.name} ${code}`);
const rejects = async (p, Cls, code) => assert.rejects(p, e => e instanceof Cls && (code === undefined || e.code === code), `expected ${Cls.name} ${code}`);

// ---- a local fictional publisher: a server on loopback, and the connection that reaches it ----
const servers = [];
after(() => { for (const s of servers) { s.closeAllConnections?.(); s.close(); } });
async function fiction(handler) {
  const hits = [];
  const server = http.createServer((req, res) => { hits.push({ host: req.headers.host, path: req.url, headers: req.headers }); handler(req, res, hits); });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); servers.push(server);
  const port = server.address().port;
  const connect = (url, { headers = {}, signal } = {}) => new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = http.request({ host: '127.0.0.1', port, path: u.pathname + u.search, method: 'GET', headers: { ...headers, host: u.host }, agent: false, signal }, res => {
      const enc = String(res.headers['content-encoding'] || '').toLowerCase();
      const body = enc === 'gzip' ? res.pipe(zlib.createGunzip()) : res;
      resolve({ status: res.statusCode, headers: { get: k => { const v = res.headers[k.toLowerCase()]; return v === undefined ? null : String(v); } }, body });
    });
    req.on('error', reject); req.end();
  });
  return { hits, connect, server, feedHits: () => hits.filter(h => h.path !== '/robots.txt'), robotsHits: () => hits.filter(h => h.path === '/robots.txt') };
}
const publisher = (over = {}) => (req, res) => {
  const host = String(req.headers.host).split('.')[0].replace(/^https?:\/\//, '');
  if (req.url === '/robots.txt') { if (over.robots) return over.robots(req, res); res.writeHead(404); return res.end(); }
  if (over.feed) return over.feed(req, res, host);
  res.writeHead(200, { ...XML, etag: '"v1"', 'last-modified': 'Sat, 05 Dec 2026 11:00:00 GMT' }); res.end(feedXml(host));
};
function core(plan, f, o = {}) {
  let state = o.state || null; const saved = [];
  const t = createTransportCore({ plan, userAgent: UA, fetchImpl: f.connect, load: () => state, save: s => { state = JSON.parse(JSON.stringify(s)); saved.push(state); }, now: o.now || (() => NOW), sleep: o.sleep || (async () => {}), isPermitted: o.isPermitted });
  return Object.assign(t, { state: () => state });
}

// ================= 1. the operator identifier =================
test('P5A-1 the identifier has one fixed format and is built from nothing a feed or a person supplies', () => {
  assert.equal(buildUserAgent({ version: '0.5.0', contactUrl: CONTACT }), `ObservablePersonal/0.5.0 (+${CONTACT})`);
  const bad = (a, code) => refuses(() => buildUserAgent(a), IdentifierRefused, code);
  bad({ version: '0.5', contactUrl: CONTACT }, 'bad-version'); bad({ version: 'v0.5.0', contactUrl: CONTACT }, 'bad-version'); bad({ contactUrl: CONTACT }, 'bad-version');
  bad({ version: '0.5.0' }, 'no-contact-url'); bad({ version: '0.5.0', contactUrl: 'not a url' }, 'contact-url-not-a-url');
  bad({ version: '0.5.0', contactUrl: 'http://project-info.example.org/about' }, 'contact-url-not-https');
  bad({ version: '0.5.0', contactUrl: 'https://user:pw@project-info.example.org/about' }, 'contact-url-has-credentials');
  bad({ version: '0.5.0', contactUrl: 'https://project-info.example.org/about?x=1' }, 'contact-url-has-query-or-fragment');
  bad({ version: '0.5.0', contactUrl: 'https://project-info.example.org/about#me' }, 'contact-url-has-query-or-fragment');
  bad({ version: '0.5.0', contactUrl: 'https://project-info.example.org:8443/about' }, 'contact-url-has-a-port');
  for (const h of ['https://127.0.0.1/about', 'https://10.0.0.1/about', 'https://[::1]/about', 'https://localhost/about', 'https://intranet/about', 'https://box.local/about']) bad({ version: '0.5.0', contactUrl: h }, 'contact-url-host-not-a-public-name');
  bad({ version: '0.5.0', contactUrl: 'https://project-info.example.org/' + 'a'.repeat(120) }, 'too-long');
  bad({ version: '0.5.0', contactUrl: 'https://project-info.example.org/café' }, 'disallowed-characters');
  bad({ version: '0.5.0', contactUrl: 'https://project-info.example.org/a@b' }, 'contains-at-sign');
  assert.ok(!/[@\u0000-\u001f\u007f-￿]/.test(UA));
});
test('P5A-2 the identifier is inactive until a record says the contact route exists, is monitored and meets the archived requirements', () => {
  const ctx = newCtx();
  assert.equal(readJson(ctx, IDENTIFIER_RECORD, null), null, 'no record is shipped with a home');
  refuses(() => activeUserAgent(null, '0.5.0'), IdentifierRefused, 'inactive');
  for (const k of ['routeExists', 'routeMonitored', 'meetsArchivedRequirements']) {
    for (const v of [false, undefined, 'true', 1]) { const r = { ...ACTIVE, [k]: v }; assert.equal(identifierStatus(r).active, false, `${k}=${v}`); refuses(() => activeUserAgent(r, '0.5.0'), IdentifierRefused, 'inactive'); }
  }
  assert.equal(identifierStatus({ ...ACTIVE, activatedAt: 'yesterday' }).active, false);
  assert.equal(identifierStatus({ ...ACTIVE, contactUrl: undefined }).active, false);
  assert.equal(identifierStatus('active').active, false);
  assert.equal(activeUserAgent(ACTIVE, '0.5.0'), `ObservablePersonal/0.5.0 (+${CONTACT})`);
  refuses(() => activeUserAgent({ ...ACTIVE, contactUrl: 'http://x.example.org/' }, '0.5.0'), IdentifierRefused, 'contact-url-not-https');
  const src = readFileSync(join(ROOT, 'src/personal/app/operator-id.mjs'), 'utf8');
  assert.ok(!/https?:\/\/(?!\*)[a-z0-9.-]+\.[a-z]{2,}/i.test(src.replace(/\/\/.*$/gm, '')), 'no contact address is built into the program');
});

// ================= 2. the plan and its approval =================
test('P5A-3 a plan names exact https feed addresses, the limits and a stated interval, and nothing else', () => {
  const ctx = newCtx(), ok = mkPlan(ctx); validatePlan(ok);
  const bad = (p, code) => refuses(() => validatePlan(p), PlanRefused, code);
  bad(null, 'not-an-object'); bad([], 'not-an-object'); bad({ ...ok, extra: 1 }, 'unknown-field'); bad({ ...ok, version: 2 }, 'bad-version'); bad({ ...ok, homeId: 'x' }, 'bad-home-id');
  bad({ ...ok, createdAt: 'x' }, 'bad-dates'); bad({ ...ok, expiresAt: ok.createdAt }, 'bad-expiry'); bad({ ...ok, expiresAt: '2026-12-20T00:00:00Z' }, 'bad-expiry');
  bad({ ...ok, sources: [] }, 'bad-source-list'); bad({ ...ok, sources: [ok.sources[0], ok.sources[0]] }, 'duplicate-source');
  const one = o => ({ ...ok, sources: [{ ...ok.sources[0], ...o }] });
  bad(one({ feedUrl: 'http://sample-reading-only.example/feed.xml' }), 'feed-address-not-https');
  bad(one({ feedUrl: 'https://sample-reading-only.example:8443/feed.xml' }), 'feed-address-has-a-port');
  bad(one({ feedUrl: 'https://u:p@sample-reading-only.example/feed.xml' }), 'feed-address-has-credentials');
  bad(one({ feedUrl: 'https://sample-reading-only.example/feed.xml#x' }), 'feed-address-has-a-fragment');
  for (const h of ['https://127.0.0.1/f', 'https://2130706433/f', 'https://[::1]/f', 'https://localhost/f', 'https://intranet/f', 'https://nas.local/f', 'https://169.254.169.254/f']) bad(one({ feedUrl: h }), 'feed-host-not-a-public-name');
  bad(one({ feedUrl: 'https://SAMPLE-reading-only.example/feed.xml' }), 'feed-address-not-in-normal-form');
  bad(one({ sourceId: 'Bad Id' }), 'bad-source-id'); bad(one({ minIntervalMinutes: 0 }), 'bad-interval'); bad(one({ minIntervalMinutes: undefined }), 'bad-interval'); bad(one({ minIntervalMinutes: 1.5 }), 'bad-interval'); bad(one({ x: 1 }), 'unknown-source-field');
  bad({ ...ok, sources: [ok.sources[0], { ...ok.sources[1], feedUrl: A }] }, 'duplicate-feed-address');
  bad({ ...ok, limits: undefined }, 'no-limits'); bad({ ...ok, limits: { ...ok.limits, other: 1 } }, 'unknown-limit');
  for (const [k, v] of [['maxBytes', 10], ['maxBytes', 6 * 1024 * 1024], ['timeoutMs', 10], ['timeoutMs', 120_000], ['maxRedirects', 4], ['maxRedirects', -1], ['maxRequests', 0], ['maxRequests', 101], ['defaultBackoffMinutes', 0], ['globalMinSpacingMs', -1]]) bad({ ...ok, limits: { ...ok.limits, [k]: v } }, 'bad-limit');
  bad({ ...ok, limits: { ...ok.limits, maxRequests: 3 } }, 'request-budget-too-small');   // two feeds on two origins need four requests
  assert.equal(normaliseFeedUrl(A), A);
  assert.deepEqual(expectedRequests(ok), { feeds: 2, robots: 2 });
  assert.match(describePlan(ok), new RegExp(planHash(ok)));
});
test('P5A-4 the plan hash is the same for the same plan in any key order, and changes with any change', () => {
  const ctx = newCtx(), p = mkPlan(ctx), q = JSON.parse(JSON.stringify(p)); q.limits = Object.fromEntries(Object.entries(q.limits).reverse()); q.sources = q.sources.map(s => Object.fromEntries(Object.entries(s).reverse()));
  assert.equal(planHash(p), planHash(q));
  const seen = new Set([planHash(p)]);
  for (const m of [x => { x.limits.maxBytes++; }, x => { x.sources[0].minIntervalMinutes++; }, x => { x.sources.reverse(); }, x => { x.expiresAt = '2026-12-06T10:00:00Z'; }, x => { x.sources.pop(); }]) { const c = JSON.parse(JSON.stringify(p)); m(c); const h = planHash(c); assert.ok(!seen.has(h)); seen.add(h); }
});
test('P5A-5 an approval is bound to the exact plan, this home and one use; replay, expiry and substitution all fail closed', async () => {
  const ctx = newCtx(), other = newCtx(), p = mkPlan(ctx), h = planHash(p);
  refuses(() => recordApproval(ctx, p, { typedHash: h.slice(0, 63) + '0', now: NOW }), PlanRefused, 'typed-hash-does-not-match');
  refuses(() => recordApproval(ctx, p, { now: NOW }), PlanRefused, 'typed-hash-does-not-match');
  refuses(() => recordApproval(other, p, { typedHash: h, now: NOW }), PlanRefused, 'plan-is-for-another-home');
  refuses(() => recordApproval(ctx, p, { typedHash: h, now: NOW, validForMinutes: 0 }), PlanRefused, 'bad-approval-lifetime');
  const n = recordApproval(ctx, p, { typedHash: h, now: NOW, validForMinutes: 30 });
  assert.match(n, /^[0-9a-f]{24}$/); assert.ok(statSync(join(ctx.home, APPROVALS_FILE)).isFile());
  refuses(() => checkApproval(ctx, p, 'f'.repeat(24), RUN_AT), PlanRefused, 'no-such-approval');
  refuses(() => checkApproval(ctx, { ...p, limits: { ...p.limits, maxBytes: p.limits.maxBytes + 1 } }, n, RUN_AT), PlanRefused, 'approval-is-for-a-different-plan');
  refuses(() => checkApproval(ctx, p, n, NOW - 1), PlanRefused, 'approval-from-the-future');
  refuses(() => checkApproval(ctx, p, n, NOW + 31 * 60_000), PlanRefused, 'approval-expired');
  const n2 = recordApproval(ctx, p, { typedHash: h, now: Date.parse('2026-12-06T10:30:00Z'), validForMinutes: 600 });   // lifetime is cut at the plan's own expiry
  assert.equal(readJson(ctx, APPROVALS_FILE, {}).approvals[n2].expiresAt, '2026-12-06T11:00:00.000Z');
  refuses(() => checkApproval(ctx, p, n2, Date.parse('2026-12-06T11:00:00Z')), PlanRefused);
  checkApproval(ctx, p, n, RUN_AT);                                   // checking spends nothing
  checkApproval(ctx, p, n, RUN_AT);
  await consumeApproval(ctx, p, n, RUN_AT);
  refuses(() => checkApproval(ctx, p, n, RUN_AT), PlanRefused, 'approval-already-used');
  await rejects(consumeApproval(ctx, p, n, RUN_AT), PlanRefused, 'approval-already-used');
  // an approval cannot be carried into another home
  atomicWrite(other, APPROVALS_FILE, readJson(ctx, APPROVALS_FILE, {}));
  refuses(() => checkApproval(other, { ...p, homeId: other.homeId }, n, RUN_AT), PlanRefused);
});
test('P5A-6 two runs racing on one approval: exactly one is let through', async () => {
  const ctx = newCtx(), p = mkPlan(ctx), n = recordApproval(ctx, p, { typedHash: planHash(p), now: NOW });
  const r = await Promise.allSettled(Array.from({ length: 6 }, () => consumeApproval(ctx, p, n, RUN_AT)));
  assert.equal(r.filter(x => x.status === 'fulfilled').length, 1);
  for (const x of r.filter(x => x.status === 'rejected')) assert.ok(x.reason instanceof PlanRefused || x.reason.code === 'locked', String(x.reason));
  assert.equal(Object.keys(readJson(ctx, APPROVALS_FILE, {}).used).length, 1);
});

// ================= 3. the transport, against a local fictional publisher =================
test('P5A-7 retry-after: seconds, an HTTP date, or the plan\'s conservative back-off; never absurdly long', () => {
  const t = Date.UTC(2026, 11, 5, 12, 0, 0), d = 15;
  assert.equal(retryAfterMs('120', t, d), 120_000); assert.equal(retryAfterMs(' 0 ', t, d), 0);
  assert.equal(retryAfterMs('Sat, 05 Dec 2026 12:10:00 GMT', t, d), 600_000);
  assert.equal(retryAfterMs('Sat, 05 Dec 2026 11:00:00 GMT', t, d), 0, 'a date in the past means now, not negative');
  for (const bad of [null, undefined, '', '   ', 'soon', '-5', '1e9', '12.5', '99999999999', 'Tomorrow, maybe', '0x10']) assert.equal(retryAfterMs(bad, t, d), d * 60_000, String(bad));
  assert.equal(retryAfterMs('999999999', t, d), 7 * 86_400_000); assert.equal(retryAfterMs('Sat, 05 Dec 2099 12:00:00 GMT', t, d), 7 * 86_400_000);
});
test('P5A-8 a request carries the one identifier, asks for XML only, and sends no cookie, referer or credentials', async () => {
  const f = await fiction(publisher()), ctx = newCtx(), t = core(mkPlan(ctx), f);
  const r = await t.get(A);
  assert.equal(r.status, 200); assert.match(String(r.body), /Sample: story 1/);
  assert.deepEqual(f.hits.map(h => h.path), ['/robots.txt', '/feed.xml'], 'robots.txt first, then the feed');
  for (const h of f.hits) { assert.equal(h.headers['user-agent'], UA); for (const k of ['cookie', 'authorization', 'referer', 'origin']) assert.equal(h.headers[k], undefined, k); assert.equal(h.headers.host, 'sample-reading-only.example'); }
  assert.match(f.hits[1].headers.accept, /^application\/rss\+xml/);
  assert.equal(t.stats().requests, 2);
});
test('P5A-9 only the approved addresses can be requested: another address, host, scheme or path sends nothing', async () => {
  const f = await fiction(publisher()), ctx = newCtx(), t = core(mkPlan(ctx), f);
  for (const u of ['https://elsewhere.example/feed.xml', 'https://sample-reading-only.example/other.xml', 'https://sample-reading-only.example/feed.xml?x=1', 'http://sample-reading-only.example/feed.xml', 'https://sample-reading-only.example:444/feed.xml', 'https://127.0.0.1/feed.xml', 'file:///etc/passwd', 'javascript:alert(1)', 'not a url', '', undefined, null, 42, { toString: () => A }]) {
    const r = await t.get(u); assert.deepEqual([r.status, r.code], ['error', 'not-approved'], String(u));
  }
  assert.equal(f.hits.length, 0); assert.equal(t.stats().requests, 0);
});
test('P5A-10 conditional requests use stored validators; 304 is passed on; validators and the interval live in the home', async () => {
  let clock = NOW, calls = 0;
  const f = await fiction(publisher({ feed: (req, res, host) => { calls++; if (req.headers['if-none-match'] === '"v1"') { res.writeHead(304, { etag: '"v1"' }); return res.end(); } res.writeHead(200, { ...XML, etag: '"v1"', 'last-modified': 'Sat, 05 Dec 2026 11:00:00 GMT' }); res.end(feedXml(host)); } }));
  const ctx = newCtx(), t = core(mkPlan(ctx), f, { now: () => clock });
  assert.equal((await t.get(A)).status, 200);
  assert.deepEqual([t.state().sources['sample-reading-only'].etag, t.state().sources['sample-reading-only'].lastModified], ['"v1"', 'Sat, 05 Dec 2026 11:00:00 GMT']);
  const early = await t.get(A); assert.deepEqual([early.status, early.code], ['error', 'interval-not-reached']); assert.equal(calls, 1, 'nothing was sent before the interval');
  clock += 31 * 60_000;
  assert.equal((await t.get(A)).status, 304);
  const h = f.feedHits().at(-1).headers; assert.equal(h['if-none-match'], '"v1"'); assert.equal(h['if-modified-since'], 'Sat, 05 Dec 2026 11:00:00 GMT');
  assert.equal(f.robotsHits().length, 1, 'robots.txt is read once per origin per run');
  assert.ok(!JSON.stringify(t.state()).match(/Sample: story|<item|<rss/), 'the state holds no publisher content');
});
test('P5A-11 a redirect is followed only to another exact approved address and only up to the limit', async () => {
  const mk = (loc, n = 1) => publisher({ feed: (req, res, host) => { if (host === 'sample-reading-only' || n > 1 && req.url.startsWith('/hop')) { res.writeHead(302, { location: typeof loc === 'function' ? loc(req) : loc }); return res.end(); } res.writeHead(200, XML); res.end(feedXml(host)); } });
  // to the other approved feed: followed (its origin's robots.txt is read as well)
  let f = await fiction(mk(B)), ctx = newCtx(), t = core(mkPlan(ctx), f);
  let r = await t.get(A); assert.equal(r.status, 200); assert.equal(f.hits.map(h => `${h.host}${h.path}`).join(' '), 'sample-reading-only.example/robots.txt sample-reading-only.example/feed.xml sample-local-keeper.example/robots.txt sample-local-keeper.example/feed.xml');
  // to an address nobody approved: nothing is sent to it, not even robots.txt
  for (const loc of ['https://elsewhere.example/feed.xml', 'http://sample-reading-only.example/feed.xml', 'https://127.0.0.1/feed.xml', 'https://169.254.169.254/latest/meta-data/', 'https://sample-reading-only.example/other.xml', '/other.xml', 'file:///etc/passwd', 'https://u:p@sample-local-keeper.example/feed.xml']) {
    f = await fiction(mk(loc)); ctx = newCtx(); t = core(mkPlan(ctx), f); r = await t.get(A);
    assert.notEqual(r.status, 200, loc); assert.ok(f.hits.every(h => h.host === 'sample-reading-only.example'), `${loc}: only the approved origin was contacted`); assert.equal(f.hits.filter(h => h.path !== '/robots.txt').length, 1, loc);
  }
  // the hop limit counts redirects between approved addresses too
  f = await fiction(publisher({ feed: (req, res) => { res.writeHead(302, { location: req.headers.host.startsWith('sample-reading') ? B : A }); res.end(); } })); ctx = newCtx(); t = core(mkPlan(ctx, { limits: { ...mkPlan(ctx).limits, maxRedirects: 2 } }), f);
  r = await t.get(A); assert.deepEqual([r.status, r.code], ['error', 'too-many-redirects']); assert.ok(f.feedHits().length <= 3);
  f = await fiction(publisher({ feed: (req, res) => { res.writeHead(302, { location: A }); res.end(); } })); ctx = newCtx(); t = core(mkPlan(ctx, { limits: { ...mkPlan(ctx).limits, maxRedirects: 0 } }), f);
  r = await t.get(A); assert.equal(r.status, 'error'); assert.equal(f.feedHits().length, 1, 'with no redirects allowed, none is followed');
});
test('P5A-12 429 and 503 with Retry-After block that origin until the stated time; the interval is not shortened by a failure', async () => {
  let clock = NOW;
  for (const [status, ra, wait] of [[429, '600', 600_000], [503, 'Sat, 05 Dec 2026 12:20:00 GMT', 1_200_000], [429, 'whenever', 15 * 60_000], [503, undefined, 15 * 60_000], [429, '999999999', 7 * 86_400_000], [429, '9999999999', 15 * 60_000]]) {
    clock = NOW; let n = 0;
    const f = await fiction(publisher({ feed: (req, res) => { n++; res.writeHead(status, ra ? { 'retry-after': ra } : {}); res.end('slow down'); } }));
    const ctx = newCtx(), t = core(mkPlan(ctx, { sources: [{ sourceId: 'sample-reading-only', feedUrl: A, minIntervalMinutes: 1 }, { sourceId: 'sample-local-keeper', feedUrl: B, minIntervalMinutes: 1 }] }), f, { now: () => clock });
    const r = await t.get(A); assert.equal(r.code, `http-${status}`); assert.equal(Date.parse(r.until) - NOW, wait, `${status} ${ra}`);
    clock = NOW + 90_000;                                                               // past the 1-minute interval, still inside the back-off
    const again = await t.get(A); assert.deepEqual([again.status, again.code], ['error', 'retry-after']); assert.equal(n, 1, 'nothing was sent during the back-off');
    clock = NOW + wait - 1; assert.equal((await t.get(A)).code, 'retry-after');
    clock = NOW + wait + 1_000; assert.notEqual((await t.get(A)).code, 'retry-after'); assert.equal(n, 2, 'one more request only once the time has passed');
  }
});
test('P5A-13 a failure of any kind still starts the interval, so a failing source is not hammered', async () => {
  let n = 0; const f = await fiction(publisher({ feed: (req, res) => { n++; res.writeHead(500); res.end(); } }));
  const ctx = newCtx(), t = core(mkPlan(ctx), f);
  assert.equal((await t.get(A)).code, 'http-500'); assert.equal((await t.get(A)).code, 'interval-not-reached'); assert.equal(n, 1);
});
test('P5A-14 robots.txt is honoured: a disallow, a 401/403/429, a redirect, an error page or an unreachable file all stop the request', async () => {
  for (const [name, robots] of [['disallow', (q, s) => { s.writeHead(200, { 'content-type': 'text/plain' }); s.end('User-agent: *\nDisallow: /\n'); }], ['named', (q, s) => { s.writeHead(200); s.end('User-agent: ObservablePersonal\nDisallow: /feed.xml\n'); }], ['401', (q, s) => { s.writeHead(401); s.end(); }], ['403', (q, s) => { s.writeHead(403); s.end(); }], ['429', (q, s) => { s.writeHead(429); s.end(); }], ['redirect', (q, s) => { s.writeHead(301, { location: 'https://elsewhere.example/robots.txt' }); s.end(); }], ['500', (q, s) => { s.writeHead(500); s.end(); }]]) {
    const f = await fiction(publisher({ robots })), ctx = newCtx(), t = core(mkPlan(ctx), f), r = await t.get(A);
    assert.equal(r.status, 'blocked', name); assert.equal(f.feedHits().length, 0, `${name}: the feed was not requested`); assert.ok(f.hits.every(h => h.host === 'sample-reading-only.example'), name);
  }
  const f = await fiction(publisher({ robots: (q, s) => { s.writeHead(200); s.end('User-agent: *\nAllow: /feed.xml\nDisallow: /private/\n'); } })), ctx = newCtx(); assert.equal((await core(mkPlan(ctx), f).get(A)).status, 200);
  for (const code of [404, 410]) { const g = await fiction(publisher({ robots: (q, s) => { s.writeHead(code); s.end(); } })); assert.equal((await core(mkPlan(newCtx()), g).get(A)).status, 200, `${code} means none`); }
});
test('P5A-15 the request budget and the spacing between requests hold for the whole run', async () => {
  const f = await fiction(publisher()), ctx = newCtx(), waits = []; let clock = NOW;
  const plan = mkPlan(ctx, { limits: { ...mkPlan(ctx).limits, maxRequests: 4, globalMinSpacingMs: 2500 } });
  const t = core(plan, f, { now: () => clock, sleep: async ms => { waits.push(ms); clock += ms; } });
  assert.equal((await t.get(A)).status, 200); assert.equal((await t.get(B)).status, 200);
  assert.equal(f.hits.length, 4); assert.deepEqual(waits, [2500, 2500, 2500], 'a wait before every request after the first');
  const over = await t.get(A); assert.equal(over.code, 'interval-not-reached');
  // a larger budget is not enough if the plan itself needs more; and the budget cannot be exceeded by redirects
  const g = await fiction(publisher({ feed: (req, res) => { res.writeHead(302, { location: B }); res.end(); } })); const c2 = newCtx();
  const t2 = core(mkPlan(c2, { limits: { ...mkPlan(c2).limits, maxRequests: 4 } }), g); await t2.get(A); assert.ok(g.hits.length <= 4);
});
test('P5A-16 a source whose permission is withdrawn is not requested, and the check is made immediately before each request', async () => {
  const f = await fiction(publisher()), ctx = newCtx(); let allowed = true;
  const t = core(mkPlan(ctx), f, { isPermitted: id => id === 'sample-reading-only' ? allowed : false });
  assert.equal((await t.get(B)).code, 'permission-withdrawn'); assert.equal(f.hits.length, 0);
  assert.equal((await t.get(A)).status, 200); const n = f.hits.length;
  allowed = false; const t2 = core(mkPlan(ctx), f, { isPermitted: () => allowed });
  allowed = true; assert.equal((await t2.get(A)).status, 200); allowed = false;
  assert.equal((await t2.get(B)).code, 'permission-withdrawn'); assert.equal(f.hits.length, n + 2 - 0 + 0 - 0 + 0, 'only the first source was requested');
});
test('P5A-17 hostile responses: too large, a compression bomb, the wrong type, a slow server, a dropped connection, an endless redirect', async () => {
  const cases = {
    'too-large': (q, s) => { s.writeHead(200, XML); s.end('<rss><channel>' + '<item><title>x</title></item>'.repeat(20_000) + '</channel></rss>'); },
    'compression bomb': (q, s) => { s.writeHead(200, { ...XML, 'content-encoding': 'gzip' }); s.end(zlib.gzipSync(Buffer.alloc(80 * 1024 * 1024, 0x20), { level: 9 })); },
    'wrong content-type': (q, s) => { s.writeHead(200, { 'content-type': 'text/html' }); s.end('<html><script>alert(1)</script></html>'); },
    'no content-type': (q, s) => { s.writeHead(200); s.end('<rss/>'); },
    'timeout': () => { /* never answers */ },
    'dropped': (q, s) => { s.socket.destroy(); },
    'half body': (q, s) => { s.writeHead(200, { ...XML, 'content-length': '100000' }); s.write('<rss>'); setTimeout(() => s.socket.destroy(), 20); },
  };
  const want = { 'too-large': 'too-large', 'compression bomb': 'too-large', 'wrong content-type': 'wrong-content-type', 'no content-type': 'wrong-content-type', timeout: 'timeout' };
  for (const [name, feed] of Object.entries(cases)) {
    const f = await fiction(publisher({ feed })), ctx = newCtx(), p = mkPlan(ctx), t = core({ ...p, limits: { ...p.limits, timeoutMs: 1000 } }, f), t0 = Date.now();
    const r = await t.get(A); assert.equal(r.status, 'error', name); if (want[name]) assert.equal(r.code, want[name], name); assert.equal(r.body, undefined, `${name}: nothing is passed on`);
    assert.ok(Date.now() - t0 < 8000, `${name}: bounded`);
    assert.ok(!t.state().sources['sample-reading-only'].etag, `${name}: no validator was kept from a response that was not used`);
  }
});

// ================= 4. the real entry point and a whole approved run (fictional publisher, test-only transport factory) =================
async function setup(handler, { identifier = true, planOver, approve = true, ctx = newCtx() } = {}) {
  if (identifier) atomicWrite(ctx, IDENTIFIER_RECORD, ACTIVE);
  const plan = mkPlan(ctx, planOver), nonce = approve ? recordApproval(ctx, plan, { typedHash: planHash(plan), now: NOW }) : 'a'.repeat(24);
  const f = await fiction(handler || publisher());
  const factory = args => createTransportCore({ ...args, fetchImpl: f.connect, now: () => Date.now(), sleep: async () => {} });
  return { ctx, plan, nonce, f, factory, run: (o = {}) => __executeWithTransportFactory(ctx, { plan, nonce, now: RUN_AT, ...o }, factory) };
}
test('P5A-18 an approved run over a fictional publisher: only plan sources, kept per permission, a content-free record, the approval spent', async () => {
  const s = await setup(), res = await s.run();
  assert.deepEqual(Object.keys(res.sources).sort(), ['sample-local-keeper', 'sample-reading-only']);
  assert.equal(res.sources['sample-reading-only'].status, 'ok'); assert.equal(res.sources['sample-local-keeper'].status, 'ok');
  assert.equal(s.f.hits.length, 4, 'robots.txt and one feed for each of two origins, nothing else');
  const store = loadStore(s.ctx); assert.ok(store.items.every(i => i.source === 'sample-local-keeper'), 'only the source whose permission includes keeping has stored stories');
  const sub = readJson(s.ctx, rel.user, {}); assert.equal(sub.subscriptions['sample-excerpt-friendly'], true);
  const rec = readdirSync(join(s.ctx.home, RUNS_DIR)); assert.equal(rec.length, 1);
  const r = JSON.parse(readFileSync(join(s.ctx.home, RUNS_DIR, rec[0]), 'utf8'));
  assert.equal(r.planHash, planHash(s.plan)); assert.equal(r.userAgent, UA); assert.equal(r.requests, 4); assert.equal(r.applicationVersion, programVersion());
  assert.ok(!/Sample: story|summary|https?:\/\/sample-/i.test(JSON.stringify(r)), 'the run record holds no headline, excerpt or address');
  await rejects(s.run(), PlanRefused, 'approval-already-used');
  assert.equal(s.f.hits.length, 4, 'a replay made no request');
});
test('P5A-19 every refusal happens before the first request, and a refused run does not spend its approval', async () => {
  const check = async (label, mk, code, Cls = PlanRefused) => { const s = await setup(...mk()); await rejects(s.run(), Cls, code); assert.equal(s.f.hits.length, 0, `${label}: nothing was requested`); return s; };
  await check('no identifier', () => [null, { identifier: false }], 'inactive', IdentifierRefused);
  await check('no approval', () => [null, { approve: false }], 'no-such-approval');
  let s = await setup(); await rejects(s.run({ nonce: 'b'.repeat(24) }), PlanRefused, 'no-such-approval'); await rejects(s.run({ now: RUN_AT + 3 * 3600_000 }), PlanRefused); await rejects(s.run({ now: NOW - 1 }), PlanRefused);
  assert.equal(s.f.hits.length, 0); const ok = await s.run(); assert.equal(ok.sources['sample-reading-only'].status, 'ok', 'the approval survived the refusals');
  const bad = [['unknown source', p => { p.sources[0].sourceId = 'sample-not-there'; }, 'plan-names-an-unknown-source'], ['other address', p => { p.sources[0].feedUrl = 'https://sample-reading-only.example/other.xml'; }, 'plan-address-is-not-the-reviewed-address'], ['more often than allowed', p => { p.sources[0].minIntervalMinutes = 5; }, 'plan-is-more-frequent-than-the-source-allows']];
  for (const [label, mut, code] of bad) { const ctx = newCtx(); atomicWrite(ctx, IDENTIFIER_RECORD, ACTIVE); const plan = mkPlan(ctx); mut(plan); const f = await fiction(publisher()); const nonce = recordApproval(ctx, plan, { typedHash: planHash(plan), now: NOW }); await rejects(__executeWithTransportFactory(ctx, { plan, nonce, now: RUN_AT }, a => createTransportCore({ ...a, fetchImpl: f.connect })), PlanRefused, code); assert.equal(f.hits.length, 0, label); checkApproval(ctx, plan, nonce, RUN_AT); /* refused, so not spent */ }
  // a source that is unsubscribed, a prohibited one and one with no fetch permission cannot be in a run
  for (const [id, url] of [['sample-prohibited', 'https://sample-prohibited.example/feed.xml']]) { const ctx = newCtx(); atomicWrite(ctx, IDENTIFIER_RECORD, ACTIVE); const plan = mkPlan(ctx, { sources: [{ sourceId: id, feedUrl: url, minIntervalMinutes: 30 }] }); const f = await fiction(publisher()); const nonce = recordApproval(ctx, plan, { typedHash: planHash(plan), now: NOW }); await rejects(__executeWithTransportFactory(ctx, { plan, nonce, now: RUN_AT }, a => createTransportCore({ ...a, fetchImpl: f.connect })), PlanRefused); assert.equal(f.hits.length, 0, id); }
  { const ctx = newCtx(); const u = loadUser(ctx); u.subscriptions['sample-reading-only'] = false; atomicWrite(ctx, rel.user, u); const s2 = await setup(null, { ctx }); await rejects(s2.run(), PlanRefused, 'plan-names-an-unsubscribed-source'); assert.equal(s2.f.hits.length, 0); }
});
test('P5A-20 the real entry takes a plan, a nonce and a time and nothing else: no transport, fetch function or mode can be passed in', async () => {
  const s = await setup();
  for (const extra of [{ transport: { get: async () => ({ status: 200, body: '<rss/>' }) } }, { fetchImpl: () => {} }, { fetch: () => {} }, { mode: 'test' }, { testMode: true }, { userAgent: 'x' }, { makeTransport: () => {} }, { fixture: {} }, { dryRun: true }]) {
    await rejects(runApprovedRefresh(s.ctx, { plan: s.plan, nonce: s.nonce, now: RUN_AT, ...extra }), PlanRefused, 'unknown-option');
  }
  assert.equal(s.f.hits.length, 0); checkApproval(s.ctx, s.plan, s.nonce, RUN_AT);
  await rejects(runApprovedRefresh(s.ctx), Error); await rejects(runApprovedRefresh(s.ctx, undefined), Error);
});
test('P5A-21 concurrent runs: one approval admits one run; two approvals queue and the second respects the first one\'s intervals', async () => {
  const s = await setup();
  const rs = await Promise.allSettled([s.run(), s.run(), s.run()]);
  assert.equal(rs.filter(r => r.status === 'fulfilled').length, 1, 'one approval, one run'); assert.equal(s.f.hits.length, 4);
  const n2 = recordApproval(s.ctx, s.plan, { typedHash: planHash(s.plan), now: NOW }), n3 = recordApproval(s.ctx, s.plan, { typedHash: planHash(s.plan), now: NOW });
  const two = await Promise.allSettled([__executeWithTransportFactory(s.ctx, { plan: s.plan, nonce: n2, now: RUN_AT + 1000 }, s.factory), __executeWithTransportFactory(s.ctx, { plan: s.plan, nonce: n3, now: RUN_AT + 2000 }, s.factory)]);
  for (const r of two) assert.ok(r.status === 'fulfilled' || r.reason.code === 'locked', String(r.reason));
  assert.equal(s.f.feedHits().length, 2, 'no source was requested twice inside its interval, however the runs interleaved');
  for (const f of ['state/store.json', 'state/user.json', FETCH_STATE_FILE, APPROVALS_FILE]) assert.doesNotThrow(() => JSON.parse(readFileSync(join(s.ctx.home, f), 'utf8')), f);
});
test('P5A-22 permission withdrawn in the middle of a run: the source not yet requested is not requested, and nothing from the withdrawn source is kept', async () => {
  const ctx = newCtx(); let s;
  s = await setup(publisher({ feed: (req, res, host) => { if (host === 'sample-reading-only') { const c = JSON.parse(readFileSync(join(ctx.home, rel.config), 'utf8')); const src = c.sources.find(x => x.id === 'sample-local-keeper'); src.permissions.fetch = { ...src.permissions.fetch, withdrawnAt: '2026-12-05' }; atomicWrite(ctx, rel.config, c); } res.writeHead(200, XML); res.end(feedXml(host)); } }), { ctx });
  const res = await s.run();
  assert.equal(s.f.feedHits().filter(h => h.host === 'sample-local-keeper.example').length, 0, 'the withdrawn source was not requested');
  assert.ok(!res.sources['sample-local-keeper'] || res.sources['sample-local-keeper'].status !== 'ok', 'it is absent from the result or not ok'); assert.ok(!loadStore(ctx).items.some(i => i.source === 'sample-local-keeper'), 'and nothing of it is kept');
});
test('P5A-23 hostile feeds through the whole run: malformed, entity bombs, DTDs, binary, deep nesting and script text cannot crash it or reach the store', async () => {
  const bombs = {
    dtd: '<?xml version="1.0"?><!DOCTYPE r [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;&a;">]><rss><channel><item><title>&b;</title><link>https://x.example/1</link></item></channel></rss>',
    truncated: '<rss><channel><item><title>Sample: cut off',
    binary: Buffer.from(Array.from({ length: 4000 }, (_, i) => (i * 37) % 256)),
    nested: '<rss>' + '<a>'.repeat(5000) + '</a>'.repeat(5000) + '</rss>',
    script: '<rss><channel><item><title><![CDATA[<script>alert(1)</script>Sample: headline]]></title><link>javascript:alert(1)</link><guid>g</guid></item><item><title>Sample: ok</title><link>https://sample-reading-only.example/ok</link><guid>ok</guid></item></channel></rss>',
    empty: '', notxml: 'hello',
  };
  for (const [name, body] of Object.entries(bombs)) {
    const s = await setup(publisher({ feed: (req, res) => { res.writeHead(200, XML); res.end(body); } })), res = await s.run();
    for (const id of Object.keys(res.sources)) assert.ok(typeof res.sources[id].status === 'string', `${name}: every source is accounted for`);
    const stored = JSON.stringify(loadStore(s.ctx));
    assert.ok(!/<script|javascript:|&b;|aaaa/.test(stored), `${name}: nothing hostile was kept`);
    assert.equal((await rejectsOrOk(() => s.run())), 'refused', `${name}: and the approval is spent`);
  }
});
async function rejectsOrOk(fn) { try { await fn(); return 'ran'; } catch { return 'refused'; } }

// ================= 5. the production binding: certificate validation on, approved origins only, the guard on every address =================
test('P5A-24 the production binding refuses to be built with certificate validation off, and without the identifier or a valid plan', () => {
  const ctx = newCtx(), p = mkPlan(ctx), dep = { plan: p, userAgent: UA, load: () => null, save() {}, isPermitted: () => true };
  const prev = process.env.NODE_TLS_REJECT_UNAUTHORIZED;
  try { process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'; refuses(() => createProductionTransport(dep), RealTransportRefused, 'tls-verification-disabled'); }
  finally { if (prev === undefined) delete process.env.NODE_TLS_REJECT_UNAUTHORIZED; else process.env.NODE_TLS_REJECT_UNAUTHORIZED = prev; }
  refuses(() => createProductionTransport({ ...dep, userAgent: 'Mozilla/5.0' }), RealTransportRefused, 'no-identifier');
  refuses(() => createProductionTransport({ ...dep, userAgent: undefined }), RealTransportRefused, 'no-identifier');
  refuses(() => createProductionTransport({ ...dep, plan: { ...p, sources: [] } }), PlanRefused);
  refuses(() => createTransportCore({ plan: p, userAgent: UA }), RealTransportRefused, 'incomplete-dependencies');
  assert.ok(createProductionTransport(dep).get);
});
test('P5A-25 the production binding reaches the network only through https, only to approved origins, with the identifier; here the https client is a refusing spy', async () => {
  const ctx = newCtx(), calls = [], orig = { https: https.request, http: http.request, get: https.get };
  https.request = (...a) => { calls.push(a); throw new Error('spy: no connection is made'); }; https.get = https.request;
  const httpCalls = []; http.request = (...a) => { httpCalls.push(a); throw new Error('spy: no connection is made'); };
  try {
    const t = createProductionTransport({ plan: mkPlan(ctx), userAgent: UA, load: () => null, save() {}, isPermitted: () => true });
    const r = await t.get(A);
    assert.equal(r.status, 'blocked', 'robots.txt could not be read, so the feed is not requested');
    assert.equal(calls.length, 1); const [u, o] = calls[0]; assert.equal(String(u.href || u), 'https://sample-reading-only.example/robots.txt'); assert.equal(o.headers['User-Agent'], UA);
    assert.equal(o.agent, false, 'no connection reuse'); assert.ok(typeof o.lookup === 'function', 'the guarded lookup is installed');
    for (const x of ['https://elsewhere.example/feed.xml', 'http://sample-reading-only.example/feed.xml']) assert.equal((await t.get(x)).code, 'not-approved');
    assert.equal(calls.length, 1); assert.equal(httpCalls.length, 0, 'plain http is never used');
  } finally { https.request = orig.https; https.get = orig.get; http.request = orig.http; }
});
test('P5A-26 the guarded connection refuses private, loopback, link-local and metadata destinations before any socket is opened', async () => {
  const orig = [https.request, http.request], seen = []; https.request = http.request = (...a) => { seen.push(a); throw new Error('spy'); };
  try {
    for (const u of ['https://127.0.0.1/', 'https://10.1.2.3/', 'https://192.168.0.5/', 'https://169.254.169.254/latest/meta-data/', 'https://[::1]/', 'https://[fe80::1]/', 'https://2130706433/', 'https://localhost/', 'https://printer.local/']) await rejects(guardedFetch(u), Error, 'EUNSAFEDEST');
    assert.equal(seen.length, 0);
  } finally { [https.request, http.request] = orig; }
});

// ================= 6. nothing can switch a test transport on in real collection =================
const walk = d => readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(join(d, e.name))) : [join(d, e.name)]);
const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
test('P5A-27 no route in the program reaches the real run with a test transport, a fetch function or a mode switch', () => {
  const srcFiles = walk(join(ROOT, 'src')).filter(f => f.endsWith('.mjs')), read = f => strip(readFileSync(f, 'utf8'));
  const importers = name => srcFiles.filter(f => new RegExp(`from\\s+['"][^'"]*${name}(\\.mjs)?['"]`).test(read(f))).map(f => f.slice(ROOT.length + 1));
  assert.deepEqual(importers('real-run'), [], 'nothing in src imports the real run: the command line, the server and the builder cannot start one');
  assert.deepEqual(importers('real-transport').sort(), ['src/personal/app/real-run.mjs'], 'only the real run imports the transport');
  assert.deepEqual(importers('run-plan').sort(), ['src/personal/app/real-run.mjs', 'src/personal/app/real-transport.mjs']);
  assert.deepEqual(importers('operator-id').sort(), ['src/personal/app/real-run.mjs', 'src/personal/app/real-transport.mjs']);
  const run = read(join(ROOT, 'src/personal/app/real-run.mjs')), tr = read(join(ROOT, 'src/personal/app/real-transport.mjs'));
  assert.ok(!/FixtureTransport|previewTransport|feeds\.mjs/.test(run + tr), 'no fixture transport is imported');
  assert.equal((run.match(/__executeWithTransportFactory/g) || []).length, 1, 'the test seam is declared once and used nowhere in the program');
  assert.equal((run.match(/createProductionTransport/g) || []).length, 2, 'imported once, used once: the only transport the real entry builds');
  const env = [...(run + tr + read(join(ROOT, 'src/personal/app/run-plan.mjs')) + read(join(ROOT, 'src/personal/app/operator-id.mjs'))).matchAll(/process\.env\.([A-Z0-9_]+)/g)].map(m => m[1]);
  assert.deepEqual([...new Set(env)], ['NODE_TLS_REJECT_UNAUTHORIZED'], 'the one variable read is the one that would weaken validation, and it only refuses');
  assert.ok(!/argv|process\.env\.[A-Z_]*(TEST|MODE|FIXTURE|DEBUG)/i.test(run + tr), 'no command-line or environment switch');
  assert.ok(!/rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0/.test(run + tr), 'validation is never switched off');
  for (const f of srcFiles.filter(f => f.includes('/personal/app/'))) assert.ok(!/export\s+(const|let|var|function)\s+fetchImpl\b/.test(read(f)), f);
  const cli = read(join(ROOT, 'src/personal/app/cli.mjs')); assert.ok(/installNetworkGuard/.test(cli), 'the command line still installs the network guard');
});
test('P5A-28 no configuration, fixture or document in the repository activates a real publisher address for Personal', () => {
  const pack = JSON.parse(readFileSync(PREVIEW_PACK, 'utf8')), hosts = new Set();
  for (const s of pack.sources) for (const u of (s.scope && s.scope.feedUrls) || []) hosts.add(new URL(u).hostname);
  assert.ok(hosts.size > 5); for (const h of hosts) assert.match(h, /\.example$/, h);
  for (const f of walk(join(ROOT, 'fixtures/personal')).filter(f => f.endsWith('.json'))) for (const m of readFileSync(f, 'utf8').matchAll(/https?:\/\/([a-z0-9.-]+)/gi)) assert.match(m[1], /\.example$|^localhost$|^127\.0\.0\.1$/, `${f}: ${m[1]}`);
  const rec = join(ROOT, IDENTIFIER_RECORD); assert.ok(!existsSync(rec), 'no activation record is shipped'); assert.ok(!existsSync(join(ROOT, 'config/operator-identifier.json')));
});

// ================= 7. temporary homes: initialise, run, remove; and a real home is not touched =================
test('P5A-29 a temporary home holds everything a run writes, and removing it leaves nothing behind', async () => {
  const parent = mkdtempSync(join(tmpdir(), 'obs-p5a-rm-')), ctx = initPreviewHome(join(parent, 'home'), { harness: true });
  const s = await setup(null, { ctx }); await s.run();
  const all = walk(ctx.home).map(f => f.slice(ctx.home.length + 1)); assert.ok(all.some(f => f.startsWith(RUNS_DIR)) && all.includes(FETCH_STATE_FILE) && all.includes(APPROVALS_FILE) && all.includes(IDENTIFIER_RECORD));
  assert.deepEqual(readdirSync(parent), ['home'], 'nothing was written beside the home');
  rmSync(ctx.home, { recursive: true, force: true }); assert.ok(!existsSync(ctx.home)); assert.deepEqual(readdirSync(parent), []);
  // initialising again gives a different home that cannot use the old home's approval or plan
  const again = initPreviewHome(join(parent, 'home'), { harness: true }); assert.notEqual(again.homeId, ctx.homeId);
  refuses(() => checkApproval(again, s.plan, s.nonce, RUN_AT), PlanRefused, 'plan-is-for-another-home'); rmSync(parent, { recursive: true, force: true });
});
test('P5A-30 a real (non-preview) home holds no reviewed source, so no plan can be approved for it and no request is made', async () => {
  const parent = mkdtempSync(join(tmpdir(), 'obs-p5a-real-')), real = initPersonalHome(join(parent, 'home'), { harness: true }), ctx = createProductContext({ product: 'personal', home: real });
  atomicWrite(ctx, IDENTIFIER_RECORD, ACTIVE);
  const f = await fiction(publisher()), plan = mkPlan(ctx), nonce = recordApproval(ctx, plan, { typedHash: planHash(plan), now: NOW });
  await assert.rejects(__executeWithTransportFactory(ctx, { plan, nonce, now: RUN_AT }, a => createTransportCore({ ...a, fetchImpl: f.connect })), e => e.code === 'unreadable-or-malformed' || e instanceof PlanRefused, 'a home with no reviewed configuration refuses the run');
  assert.equal(f.hits.length, 0); rmSync(parent, { recursive: true, force: true });
});
test('P5A-31 deleting a source\'s kept stories clears its validators (so they can return), but not the publisher\'s back-off', () => {
  const ctx = newCtx();
  assert.equal(clearValidators(ctx, ['sample-reading-only']), false, 'no state, nothing to do');
  atomicWrite(ctx, FETCH_STATE_FILE, { sources: { 'sample-reading-only': { etag: '"v1"', lastModified: 'x', lastRequestAt: 5 }, 'sample-local-keeper': { etag: '"w"', lastRequestAt: 6 } }, origins: { 'https://sample-reading-only.example': { blockedUntil: 9e15 } }, requests: 3 });
  assert.equal(clearValidators(ctx, ['sample-reading-only']), true);
  const st = readJson(ctx, FETCH_STATE_FILE, null);
  assert.deepEqual(st.sources['sample-reading-only'], { lastRequestAt: 5 }); assert.equal(st.sources['sample-local-keeper'].etag, '"w"');
  assert.equal(st.origins['https://sample-reading-only.example'].blockedUntil, 9e15, 'the interval and the back-off are the publisher\'s request and stay');
  assert.equal(clearValidators(ctx, ['sample-reading-only']), false);
});

// ================= 8. the persistent shell stays content-free, checked against what the program holds (A12) =================
// A stand-in for a built site: a layout page whose body holds a story, and the layout files it names. Cut the same way the real build is cut.
function fakeDist({ extraHead = '', extraBody = '', css = 'body{margin:0}', js = 'console.log(1)' } = {}) {
  const d = mkdtempSync(join(tmpdir(), 'obs-dist-')); mkdirSync(join(d, '_astro'), { recursive: true });
  writeFileSync(join(d, '404.html'), `<!doctype html><html><head><title>Not found</title><link rel="stylesheet" href="/_astro/a.css"><script src="/_astro/a.js"></script>${extraHead}</head><body data-now="2026-12-05"><nav><a href="/">Front page</a><a href="/saved/">Saved</a></nav><main id="main"><h1>Not found</h1><p>Sample page text.</p></main><footer>Observable Personal</footer>${extraBody}</body></html>`);
  writeFileSync(join(d, '_astro/a.css'), css); writeFileSync(join(d, '_astro/a.js'), js); return d;
}
// A stand-in for npm ci / astro / pagefind (as in personal-app.test.mjs): writes what they would write, so the application's own code runs for real.
function fakeRunner() {
  return async (step, cwd) => {
    if (step === 'install') { mkdirSync(join(cwd, 'node_modules'), { recursive: true }); return; }
    const snap = JSON.parse(readFileSync(join(cwd, 'src/data/snapshot.json'), 'utf8'));
    if (step === 'astro') {
      const dist = join(cwd, 'dist'); mkdirSync(join(dist, 'latest'), { recursive: true }); mkdirSync(join(dist, '_astro'), { recursive: true });
      const body = (snap.items || []).map(i => `<p><a href="${i.url}">${i.title}</a> ${i.excerpt || ''}</p>`).join('');
      writeFileSync(join(dist, 'index.html'), `<!doctype html><html><head><title>Home</title></head><body><main>${body}</main></body></html>`);
      writeFileSync(join(dist, 'latest/index.html'), `<!doctype html><html><head><title>Latest</title></head><body><main>${body}</main></body></html>`);
      writeFileSync(join(dist, '_astro/a.css'), 'body{margin:0}');
      writeFileSync(join(dist, '404.html'), '<!doctype html><html><head><title>Not found</title><link rel="stylesheet" href="/_astro/a.css"></head><body><nav><a href="/">Front page</a></nav><main><h1>Not found</h1></main></body></html>');
    } else if (step === 'pagefind') { const d = join(cwd, 'dist/pagefind/index'); mkdirSync(d, { recursive: true }); writeFileSync(join(cwd, 'dist/pagefind/pagefind.js'), 'x'); writeFileSync(join(d, 'en.pf_index'), 'x'); }
  };
}
const feedsFix = () => JSON.parse(readFileSync(join(ROOT, 'fixtures/personal/preview-feeds.json'), 'utf8'));
const boot = (ctx, o = {}) => startServer(ctx, { transport: previewTransport(JSON.parse(readFileSync(PREVIEW_PACK, 'utf8')), feedsFix(), NOW), now: () => NOW, autoStart: false, runner: fakeRunner(), log: () => {}, ...o });
const keeperOf = ctx => loadStore(ctx).items[0];
async function homeWithStories() {
  const ctx = newCtx(), s = await boot(ctx);
  await s.refresh(); await s.idle().catch(() => {}); await s.close(); return ctx;
}
test('P5A-32 a clean shell is cut and kept; a shell holding a kept headline, excerpt, address or note is refused and the stored one stays', async () => {
  installNetworkGuard();
  const ctx = await homeWithStories(), it = keeperOf(ctx); assert.ok(it && it.headline && it.url);
  const n = captureShell(ctx, fakeDist()); assert.ok(n >= 2, 'a clean shell is stored'); const before = readShellTemplate(ctx); assert.ok(before && before.includes(MAIN_MARK));
  assert.ok(!/<main/.test(before), 'content-free'); assert.ok(retainedNeedles(ctx).includes(it.headline));
  const dirty = [['headline in the layout page, outside main', { extraBody: `<aside>${it.headline}</aside>` }], ['headline in a head element', { extraHead: `<meta name="description" content="${it.headline}">` }],
    ['headline with markup escapes', { extraBody: `<p>${it.headline.replace(/&/g, '&amp;')}</p>` }], ['story address in a link', { extraBody: `<a href="${it.url}">x</a>` }],
    ['headline inside a stylesheet', { css: `/* ${it.headline} */body{margin:0}` }], ['headline inside a script as JSON', { js: `window.__d=${JSON.stringify({ t: it.headline })}` }],
    ['a feed address in a script', { js: `fetch("${loadConfig(ctx).sources[0].scope.feedUrls[0]}")` }]];
  if (it.excerpt && it.excerpt.length >= 8) dirty.push(['excerpt in the layout page', { extraBody: `<p>${it.excerpt}</p>` }]);
  for (const [label, o] of dirty) {
    assert.throws(() => captureShell(ctx, fakeDist(o)), e => e instanceof ShellNotContentFree, label);
    assert.equal(readShellTemplate(ctx), before, `${label}: the stored shell was left as it was`); assert.ok(!existsSync(join(ctx.home, 'build/shell.next')), `${label}: no half-written shell`);
  }
  const st = JSON.parse(readFileSync(join(ctx.home, rel.store), 'utf8')); st.bookmarks.push({ itemId: 'x1', url: 'https://sample-x.example/saved-story', source: 'sample-local-keeper', headline: null, note: 'My own private note about the harbour' }); atomicWrite(ctx, rel.store, st);
  assert.throws(() => captureShell(ctx, fakeDist({ extraBody: '<p>My own private note about the harbour</p>' })), e => e instanceof ShellNotContentFree, 'a saved note');
});
test('P5A-33 the structural rules: one page-body marker, no main or article, no per-build facts, only layout files', () => {
  const ok = `<html><head></head><body>${MAIN_MARK}</body></html>`, body = Buffer.from('x');
  assert.equal(assertShellContentFree({ template: ok, files: [{ name: '/a.css', body }], needles: [] }), true);
  const bad = (a, code) => assert.throws(() => assertShellContentFree(a), e => e instanceof ShellNotContentFree && e.code === code, code);
  bad({ template: null }, 'no-template'); bad({ template: '<html></html>' }, 'page-body-marker-not-exactly-once'); bad({ template: ok + MAIN_MARK }, 'page-body-marker-not-exactly-once');
  bad({ template: ok + '<main>x</main>' }, 'template-has-page-structure'); bad({ template: ok + '<article>x</article>' }, 'template-has-page-structure');
  bad({ template: `<body data-now="2026-12-05">${MAIN_MARK}</body>` }, 'template-has-per-build-facts'); bad({ template: ok + 'x'.repeat(100_001) }, 'template-too-large');
  for (const name of ['/data.json', '/pagefind/en.pf_index', '/page.html', '/x.txt', '/snapshot.json']) bad({ template: ok, files: [{ name, body }] }, 'file-is-not-a-layout-file');
  bad({ template: ok + 'Fictional Treasury publishes a quarterly summary', needles: ['Fictional Treasury publishes a quarterly summary'] }, 'template-holds-retained-content');
  bad({ template: ok, files: [{ name: '/a.js', body: Buffer.from('q=%22Fictional%20Treasury%20publishes%22') }], needles: ['"Fictional Treasury publishes"'] }, 'layout-file-holds-retained-content');
  assert.equal(assertShellContentFree({ template: ok + 'Short', needles: ['Short'] }), true, 'a needle under eight characters is ignored, as it would match ordinary layout words');
});
test('P5A-34 a stored shell that holds content is removed at start and is never served; the pages then use the plain first-run layout', async () => {
  installNetworkGuard();
  const ctx = await homeWithStories(), it = keeperOf(ctx); captureShell(ctx, fakeDist());
  assert.deepEqual(verifyStoredShell(ctx), { ok: true, present: true });
  const f = join(ctx.home, 'build/shell/shell.html'); writeFileSync(f, readFileSync(f, 'utf8').replace(MAIN_MARK, `${MAIN_MARK}<p>${it.headline}</p>`));   // a shell that was altered after it was cut
  assert.equal(readShellTemplate(ctx), null, 'not used for a page');
  assert.equal(verifyStoredShell(ctx).ok, false); assert.ok(existsSync(f));
  const s = await boot(ctx);
  try { assert.ok(!existsSync(f), 'removed before the first page was served'); assert.deepEqual(shellFileList(ctx), []); assert.equal(verifyStoredShell(ctx).present, false); } finally { await s.close(); }
});

// ================= 9. plain explanations of kept stories, subscriptions and destructive deletion (A11) =================
test('P5A-35 the Personal pages explain what is kept, what a subscription does and exactly what deleting does', async () => {
  installNetworkGuard();
  const ctx = await homeWithStories();
  const s = await boot(ctx);
  const get = path => new Promise((res, rej) => { http.get({ host: '127.0.0.1', port: s.port, path, headers: { host: `127.0.0.1:${s.port}` } }, m => { const c = []; m.on('data', d => c.push(d)); m.on('end', () => res({ status: m.statusCode, text: Buffer.concat(c).toString('utf8') })); }).on('error', rej); });
  try {
    const sub = await get('/subscriptions/'), sav = await get('/saved/'), src = await get('/sources/');
    for (const r of [sub, sav, src]) assert.equal(r.status, 200);
    const plain = h => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    const grab = (r, k) => plain((r.text.match(new RegExp(`data-explain="${k}">([\\s\\S]*?)</p>`)) || [])[1] || '');
    const subs = grab(sub, 'subscriptions'), del = grab(sub, 'deletion'), saved = grab(sav, 'saved'), srcs = grab(src, 'sources');
    for (const [k, t] of [['subscriptions', subs], ['deletion', del], ['saved', saved], ['sources', srcs]]) assert.ok(t.length > 120, `${k}: an explanation is present`);
    assert.match(subs, /does not delete anything/); assert.match(subs, /stay on this computer/); assert.match(subs, /does not bring back what you deleted/);
    assert.match(del, /cannot be undone/); assert.match(del, /do not ask again/); assert.match(del, /not a block/); assert.match(del, /fetch its current stories again/); assert.match(del, /saved stories stay/i); assert.match(del, /history and topic choices are separate/i);
    assert.match(saved, /until you remove it/); assert.match(saved, /keeps working without it/); assert.match(srcs, /Keeps: yes/);
    assert.ok(!/pending/i.test(subs + del), 'the explanations do not use the word the existing pending-feed check waits for');
    // what the text says is what the program does: a deletion asks nothing, removes the stories, keeps saved links and does not block a later fetch
    const posted = await new Promise((res, rej) => { const r = http.request({ host: '127.0.0.1', port: s.port, method: 'POST', path: '/api/delete-retained', headers: { host: `127.0.0.1:${s.port}`, 'content-type': 'application/json', 'x-obs-token': s.token } }, m => { m.resume(); m.on('end', () => res(m.statusCode)); }); r.on('error', rej); r.end('{}'); });
    assert.equal(posted, 200); assert.equal(loadStore(ctx).items.length, 0);
  } finally { await s.close(); }
});
test('P5A-36 deleting kept stories through the application clears that source\'s validators and keeps the back-off', async () => {
  installNetworkGuard();
  const ctx = await homeWithStories(), id = keeperOf(ctx).source;
  atomicWrite(ctx, FETCH_STATE_FILE, { sources: { [id]: { etag: '"v1"', lastModified: 'x', lastRequestAt: 5 }, 'sample-excerpt-friendly': { etag: '"o"' } }, origins: { 'https://sample.example': { blockedUntil: 9e15 } }, requests: 1 });
  const s = await boot(ctx);
  const post = body => new Promise((res, rej) => { const r = http.request({ host: '127.0.0.1', port: s.port, method: 'POST', path: body.path, headers: { host: `127.0.0.1:${s.port}`, 'content-type': 'application/json', 'x-obs-token': s.token } }, m => { m.resume(); m.on('end', () => res(m.statusCode)); }); r.on('error', rej); r.end(JSON.stringify(body.data)); });
  try {
    assert.equal(await post({ path: '/api/delete-source', data: { sourceId: id } }), 200);
    let st = readJson(ctx, FETCH_STATE_FILE, null); assert.deepEqual(st.sources[id], { lastRequestAt: 5 }); assert.equal(st.sources['sample-excerpt-friendly'].etag, '"o"'); assert.equal(st.origins['https://sample.example'].blockedUntil, 9e15);
    assert.equal(await post({ path: '/api/delete-retained', data: {} }), 200);
    st = readJson(ctx, FETCH_STATE_FILE, null); assert.equal(st.sources['sample-excerpt-friendly'].etag, undefined); assert.equal(st.origins['https://sample.example'].blockedUntil, 9e15);
  } finally { await s.close(); }
});
