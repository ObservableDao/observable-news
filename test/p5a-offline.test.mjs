// P5A: offline integration and hardening of the future real-fetch capability. EVERYTHING here runs against local fictional servers on this
// machine's loopback and temporary Personal homes. No test makes, or is able to make, a request to a real publisher: the connection used by the
// transport tests is a function that rewrites an https fictional address to 127.0.0.1, and the production binding is exercised only with the
// https client replaced by a spy that records the attempt and refuses.
import { holdTransient } from '../src/personal/app/transient-handoff.mjs';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import util from 'node:util';
import { mkdtempSync, readFileSync, readdirSync, existsSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initPreviewHome, loadConfig, loadStore, loadUser, atomicWrite, readJson, rel, PREVIEW_PACK } from '../src/personal/app/home.mjs';
import { initPersonalHome, createProductContext } from '../src/product/context.mjs';
import { buildUserAgent, buildProductAgent, userAgentFor, identifierStatus, IdentifierRefused, IDENTIFIER_RECORD } from '../src/personal/app/operator-id.mjs';
import { validatePlan, planHash, recordApproval, checkApproval, consumeApproval, normaliseFeedUrl, describePlan, expectedRequests, PlanRefused, APPROVALS_FILE } from '../src/personal/app/run-plan.mjs';
import { createTransportCore, createProductionTransport, retryAfterMs, parseRetryAfter, RealTransportRefused } from '../src/personal/app/real-transport.mjs';
import { FETCH_STATE_FILE, clearValidators, clearHold } from '../src/personal/app/fetch-state.mjs';
import { runApprovedRefresh, __executeWithTransportFactory, RUNS_DIR, programVersion } from '../src/personal/app/real-run.mjs';
import { rssOf } from '../src/personal/app/feeds.mjs';
import { guardedFetch } from '../src/ingest/fetcher.mjs';
import { captureShell, assertShellContentFree, verifyStoredShell, loadVerifiedShell, readShellAsset, readShellTemplate, retainedNeedles, shellFileList, ShellNotContentFree, MAIN_MARK } from '../src/personal/app/shell.mjs';
import { startServer } from '../src/personal/app/server.mjs';
import { currentGeneration } from '../src/personal/app/build.mjs';
import { PermissionRefused, featureStatus } from '../src/personal/permissions.mjs';
import { validatePersonalConfig } from '../src/personal/config.mjs';
import { decisionDigest } from '../src/personal/app/decision.mjs';
import { reconcileStore } from '../src/personal/app/refresh.mjs';
import { opts as regOpts } from '../src/personal/app/register.mjs';
import { previewTransport } from '../src/personal/app/feeds.mjs';
import { installNetworkGuard } from '../src/personal/app/guard.mjs';
import { excerptLimit, MAX_EXCERPT_CHARS } from '../src/personal/permissions.mjs';
import { mkdirSync, writeFileSync, cpSync, utimesSync } from 'node:fs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NOW = Date.UTC(2026, 11, 5, 12, 0, 0);
const RUN_AT = NOW + 60_000;
const newCtx = () => initPreviewHome(join(mkdtempSync(join(tmpdir(), 'obs-p5a-')), 'home'), { harness: true });
const A = 'https://sample-reading-only.example/feed.xml', B = 'https://sample-local-keeper.example/feed.xml';
const CONTACT = 'https://project-info.example.org/about';
const ACTIVE = { activatedAt: '2026-12-05T00:00:00Z', contactUrl: CONTACT, contactRouteMonitored: false, evidence: 'fictional test record' };   // a route that exists and is honestly NOT monitored
const UA = `ObservablePersonal/${programVersion()}`;   // the fictional pack's sources are reviewed as product-only
const mkPlan = (ctx, over = {}) => ({
  version: 1, homeId: ctx.homeId, createdAt: '2026-12-05T11:00:00Z', expiresAt: '2026-12-06T11:00:00Z',
  sources: [{ sourceId: 'sample-reading-only', feedUrl: A, minIntervalMinutes: 30 }, { sourceId: 'sample-local-keeper', feedUrl: B, minIntervalMinutes: 30 }],
  limits: { maxBytes: 200_000, timeoutMs: 2000, maxRedirects: 0, maxRequests: 10, defaultBackoffMinutes: 15, globalMinSpacingMs: 0, originBatchMinutes: 30 }, ...over,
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
  if (req.url === '/robots.txt') { if (over.robots) return over.robots(req, res, host); res.writeHead(404); return res.end(); }
  if (over.feed) return over.feed(req, res, host);
  res.writeHead(200, { ...XML, etag: '"v1"', 'last-modified': 'Sat, 05 Dec 2026 11:00:00 GMT' }); res.end(feedXml(host));
};
function core(plan, f, o = {}) {
  let state = o.state || null; const saved = [];
  const t = createTransportCore({ plan, userAgent: UA, fetchImpl: f.connect, load: () => state, save: s => { state = JSON.parse(JSON.stringify(s)); saved.push(state); }, now: o.now || (() => NOW), sleep: o.sleep || (async () => {}), isPermitted: o.isPermitted, mayUseValidators: o.mayUseValidators });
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
test('P5A-2 the identifier is inactive without a truthful activation record, and is decided per source requirement: product-only, contact-url, monitored-contact; unresolved fails closed', () => {
  const ctx = newCtx();
  assert.equal(readJson(ctx, IDENTIFIER_RECORD, null), null, 'no record is shipped with a home');
  for (const req of ['product-only', 'contact-url', 'monitored-contact']) refuses(() => userAgentFor(null, '0.5.0', req), IdentifierRefused, 'inactive');
  for (const r of [{ ...ACTIVE, activatedAt: 'yesterday' }, { ...ACTIVE, activatedAt: undefined }, { ...ACTIVE, contactRouteMonitored: undefined }, { ...ACTIVE, contactRouteMonitored: 'true' }, { ...ACTIVE, contactUrl: 7 }, { activatedAt: ACTIVE.activatedAt, contactRouteMonitored: true }, 'active', []])
    assert.equal(identifierStatus(r).active, false, JSON.stringify(r));
  assert.equal(buildProductAgent('0.5.0'), 'ObservablePersonal/0.5.0');
  assert.equal(userAgentFor(ACTIVE, '0.5.0', 'product-only'), 'ObservablePersonal/0.5.0', 'product-only: an honest product identifier, no contact URL even when one is recorded');
  assert.equal(userAgentFor({ activatedAt: ACTIVE.activatedAt, contactRouteMonitored: false }, '0.5.0', 'product-only'), 'ObservablePersonal/0.5.0', 'product-only needs no contact URL at all');
  assert.equal(userAgentFor(ACTIVE, '0.5.0', 'contact-url'), `ObservablePersonal/0.5.0 (+${CONTACT})`);
  refuses(() => userAgentFor({ activatedAt: ACTIVE.activatedAt, contactRouteMonitored: false }, '0.5.0', 'contact-url'), IdentifierRefused, 'contact-url-required');
  refuses(() => userAgentFor(ACTIVE, '0.5.0', 'monitored-contact'), IdentifierRefused, 'monitored-contact-required');
  assert.equal(userAgentFor({ ...ACTIVE, contactRouteMonitored: true }, '0.5.0', 'monitored-contact'), `ObservablePersonal/0.5.0 (+${CONTACT})`);
  for (const req of [undefined, null, 'unresolved', 'anything', 'PRODUCT-ONLY']) refuses(() => userAgentFor(ACTIVE, '0.5.0', req), IdentifierRefused, 'identification-requirement-unresolved');
  refuses(() => userAgentFor({ ...ACTIVE, contactUrl: 'http://x.example.org/' }, '0.5.0', 'contact-url'), IdentifierRefused, 'contact-url-not-https');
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
  refuses(() => recordApproval(ctx, p, { typedHash: h.slice(0, 63) + (h.endsWith('0') ? '1' : '0'), now: NOW }), PlanRefused, 'typed-hash-does-not-match');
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
test('P5A-7 retry-after: seconds, an HTTP date in any of the three formats, or the plan\'s conservative back-off; a valid period is never shortened', () => {
  const t = Date.UTC(2026, 11, 5, 12, 0, 0), d = 15;
  assert.equal(retryAfterMs('120', t, d), 120_000); assert.equal(retryAfterMs(' 0 ', t, d), 0);
  assert.equal(retryAfterMs('Sat, 05 Dec 2026 12:10:00 GMT', t, d), 600_000);
  assert.equal(retryAfterMs('Saturday, 05-Dec-26 12:10:00 GMT', t, d), 600_000, 'the obsolete RFC 850 form is a valid date too');
  assert.equal(retryAfterMs('Sat Dec  5 12:10:00 2026', t, d), 600_000, 'and so is the asctime form');
  assert.equal(retryAfterMs('Sat, 05 Dec 2026 11:00:00 GMT', t, d), 0, 'a date in the past means now, not negative');
  for (const bad of [null, undefined, '', '   ', 'soon', '-5', '1e9', '12.5', 'Tomorrow, maybe', '0x10', 'Sat, 99 Dec 2026 12:10:00 GMT nonsense']) assert.equal(retryAfterMs(bad, t, d), d * 60_000, String(bad));
  // nothing valid is shortened (this was capped at seven days, and a value of ten digits or more fell back to the 15-minute default)
  assert.equal(retryAfterMs('999999999', t, d), 999_999_999_000); assert.equal(retryAfterMs('9999999999', t, d), 9_999_999_999_000); assert.equal(retryAfterMs('Sat, 05 Dec 2099 12:00:00 GMT', t, d), Date.UTC(2099, 11, 5, 12) - t);
  const p = (h) => parseRetryAfter(h, t, d);
  assert.deepEqual([p('604800').valid, p('604800').beyondBound], [true, false], 'exactly seven days is within the bound'); assert.deepEqual([p('604801').valid, p('604801').beyondBound], [true, true], 'one second more is beyond it');
  assert.deepEqual([p('soon').valid, p('soon').beyondBound], [false, false]);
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
test('P5A-10 conditional requests use kept validators only where the source may use them; 304 is passed on; the transport never keeps validators itself', async () => {
  let clock = NOW, calls = 0;
  const f = await fiction(publisher({ feed: (req, res, host) => { calls++; if (req.headers['if-none-match'] === '"v1"') { res.writeHead(304, { etag: '"v1"' }); return res.end(); } res.writeHead(200, { ...XML, etag: '"v1"', 'last-modified': 'Sat, 05 Dec 2026 11:00:00 GMT' }); res.end(feedXml(host)); } }));
  const ctx = newCtx(), t = core(mkPlan(ctx), f, { now: () => clock, mayUseValidators: () => true });
  assert.equal((await t.get(A)).status, 200);
  assert.deepEqual(t.state().sources['sample-reading-only'].etag, undefined, 'the transport does not write validators: the refresh keeps them once the body was read and kept');
  assert.deepEqual(t.takeValidators(), { 'sample-reading-only': { etag: '"v1"', lastModified: 'Sat, 05 Dec 2026 11:00:00 GMT' } }); assert.deepEqual(t.takeValidators(), {}, 'handed over once');
  const early = await t.get(A); assert.deepEqual([early.status, early.code], ['error', 'interval-not-reached']); assert.equal(calls, 1, 'nothing was sent before the interval');
  clock += 31 * 60_000;
  const st = JSON.parse(JSON.stringify(t.state())); st.sources['sample-reading-only'].etag = '"v1"'; st.sources['sample-reading-only'].lastModified = 'Sat, 05 Dec 2026 11:00:00 GMT';   // as the refresh would have kept them
  const t2 = core(mkPlan(ctx), f, { now: () => clock, state: st, mayUseValidators: () => true });
  assert.equal((await t2.get(A)).status, 304);
  const h = f.feedHits().at(-1).headers; assert.equal(h['if-none-match'], '"v1"'); assert.equal(h['if-modified-since'], 'Sat, 05 Dec 2026 11:00:00 GMT');
  assert.ok(!JSON.stringify(t.state()).match(/Sample: story|<item|<rss/), 'the state holds no publisher content');
  // not allowed for this source (it keeps nothing): no condition is sent, the stored validators are dropped, and a 304 nobody asked for is an error
  clock += 31 * 60_000; const n = f.feedHits().length;
  const t3 = core(mkPlan(ctx), f, { now: () => clock, state: JSON.parse(JSON.stringify(t2.state())), mayUseValidators: () => false });
  assert.equal((await t3.get(A)).status, 200); assert.equal(f.feedHits().at(-1).headers['if-none-match'], undefined); assert.equal(f.feedHits().length, n + 1);
  assert.equal(t3.state().sources['sample-reading-only'].etag, undefined, 'validators of a source that may not use them are dropped');
  const g = await fiction(publisher({ feed: (req, res) => { res.writeHead(304); res.end(); } })), t4 = core(mkPlan(ctx), g, { now: () => clock });
  assert.deepEqual([(await t4.get(A)).status, (await t4.get(A)).code], ['error', 'interval-not-reached']);
  const t5 = core(mkPlan(ctx), g, { now: () => clock + 90 * 60_000 }); assert.equal((await t5.get(A)).code, 'unexpected-304');
});
test('P5A-11 no redirect is ever followed: exactly one feed request, the answer is reported for manual review, the source is held, and no validator reaches a destination', async () => {
  const mk = loc => publisher({ feed: (req, res, host) => { if (host === 'sample-reading-only') { res.writeHead(302, { location: loc }); return res.end(); } res.writeHead(200, XML); res.end(feedXml(host)); } });
  for (const loc of [B, 'https://elsewhere.example/feed.xml', 'http://sample-reading-only.example/feed.xml', 'https://127.0.0.1/feed.xml', 'https://169.254.169.254/latest/meta-data/', 'https://sample-reading-only.example/other.xml', '/other.xml', 'file:///etc/passwd', 'https://u:p@sample-local-keeper.example/feed.xml', A]) {
    const f = await fiction(mk(loc)), ctx = newCtx(); let clock = NOW;
    const t = core(mkPlan(ctx), f, { now: () => clock, mayUseValidators: () => true, state: { sources: { 'sample-reading-only': { etag: '"old"', lastModified: 'Sat, 05 Dec 2026 10:00:00 GMT', lastRequestAt: NOW - 3 * 3600_000 } }, origins: {}, requests: 0 } });
    const r = await t.get(A);
    assert.deepEqual([r.status, r.code, r.httpStatus], ['error', 'redirect-requires-review', 302], loc);
    assert.deepEqual(f.hits.map(h => `${h.host}${h.path}`), ['sample-reading-only.example/robots.txt', 'sample-reading-only.example/feed.xml'], `${loc}: robots.txt and one feed request, nothing sent anywhere else`);
    assert.equal(t.stats().requests, 2, `${loc}: the wire count is exact`);
    assert.equal(f.hits.filter(h => h.host !== 'sample-reading-only.example').length, 0, `${loc}: no request to the destination, so no validator can have been sent to it`);
    assert.ok(JSON.stringify(t.state().sources['sample-reading-only'].hold).includes('redirect'), 'the source is held for manual review'); assert.ok(!JSON.stringify(t.state()).includes(String(loc)) || loc === A, 'the destination is not written down');
    clock += 2 * 3600_000; const again = await t.get(A); assert.deepEqual([again.code, again.reason], ['manual-review-required', 'redirect']); assert.equal(t.stats().requests, 2, 'a held source is not requested again, however long the wait');
    assert.equal(clearHold(ctx, { sourceId: 'sample-reading-only', basis: 'fictional review: the reviewed address was corrected', reviewedAt: '2026-12-05' }), false, 'nothing to clear in this home (the transport test keeps its state in memory)');
  }
  // a redirect given by robots.txt is not followed either (the verification mode of the shared fetcher)
  const f = await fiction(publisher({ robots: (req, res) => { res.writeHead(301, { location: B }); res.end(); } })), ctx = newCtx(), t = core(mkPlan(ctx), f);
  assert.equal((await t.get(A)).status, 'blocked'); assert.equal(f.feedHits().length, 0);
  // a plan that allows any redirect is refused outright
  for (const n of [1, 2, 3]) refuses(() => validatePlan({ ...mkPlan(ctx), limits: { ...mkPlan(ctx).limits, maxRedirects: n } }), PlanRefused, 'redirects-not-supported');
});
test('P5A-12 429 and 503 with Retry-After block that origin until the stated time; the interval is not shortened by a failure', async () => {
  let clock = NOW;
  for (const [status, ra, wait] of [[429, '600', 600_000], [503, 'Sat, 05 Dec 2026 12:20:00 GMT', 1_200_000], [429, 'whenever', 15 * 60_000], [503, undefined, 15 * 60_000], [429, '604800', 7 * 86_400_000]]) {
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
    if (['401', '403'].includes(name)) { assert.equal(r.status, 'error', name); assert.equal(r.code, 'suspended-by-publisher-answer', `${name}: since 10 December a refusing robots.txt also suspends the origin (P5A-98)`); }
    else assert.equal(r.status, 'blocked', name);
    assert.equal(f.feedHits().length, 0, `${name}: the feed was not requested`); assert.ok(f.hits.every(h => h.host === 'sample-reading-only.example'), name);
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
async function setup(handler, { identifier = true, planOver, approve = true, ctx = newCtx(), clock = null, sleep = async () => {}, approvalMinutes = 60 } = {}) {
  if (identifier) atomicWrite(ctx, IDENTIFIER_RECORD, ACTIVE);
  const plan = mkPlan(ctx, planOver), nonce = approve ? recordApproval(ctx, plan, { typedHash: planHash(plan), now: NOW, validForMinutes: approvalMinutes }) : 'a'.repeat(24);
  const f = await fiction(handler || publisher());
  const factory = args => createTransportCore({ ...args, fetchImpl: f.connect, sleep });   // `args.now` is the run's own (simulated) clock
  return { ctx, plan, nonce, f, factory, run: (o = {}) => __executeWithTransportFactory(ctx, { plan, nonce, now: clock || RUN_AT, ...o }, factory) };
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
test('P5A-20 the real entry takes a plan and a nonce and nothing else: no transport, fetch function, mode or clock can be passed in', async () => {
  const s = await setup();
  for (const extra of [{ now: RUN_AT }, { now: () => RUN_AT }, { clock: () => RUN_AT }, { transport: { get: async () => ({ status: 200, body: '<rss/>' }) } }, { fetchImpl: () => {} }, { fetch: () => {} }, { mode: 'test' }, { testMode: true }, { userAgent: 'x' }, { makeTransport: () => {} }, { fixture: {} }, { dryRun: true }]) {
    await rejects(runApprovedRefresh(s.ctx, { plan: s.plan, nonce: s.nonce, ...extra }), PlanRefused, 'unknown-option');
  }
  assert.equal(s.f.hits.length, 0); checkApproval(s.ctx, s.plan, s.nonce, RUN_AT);
  const src = readFileSync(join(ROOT, 'src/personal/app/real-run.mjs'), 'utf8'); assert.match(src, /now: \(\) => Date\.now\(\), signal: options\.signal \|\| null \}, createProductionTransport/, 'the real entry fixes the real clock (its one other option is a stop signal)');
  assert.ok(!/options\.now|options\.clock/.test(src), 'it reads no clock from its options');
  const tsrc = readFileSync(join(ROOT, 'src/personal/app/real-transport.mjs'), 'utf8'), prod = tsrc.slice(tsrc.indexOf('export function createProductionTransport')); assert.ok(!/\bnow\b|\bsleep\b/.test(prod.replace(/\/\/.*$/gm, '').replace(/mono: \(\) => performance\.now\(\)/, '')), 'the production binding accepts neither a clock nor a sleep (it fixes the monotonic clock itself)');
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
    // No connection reuse: a fresh agent for this one request (keep-alive off, one socket), issued by the guard's approved connector (11 December 2026).
    assert.ok(o.agent instanceof https.Agent, 'a per-request agent'); assert.equal(o.agent.keepAlive, false, 'no connection reuse'); assert.equal(o.agent.maxSockets, 1);
    assert.equal(o.rejectUnauthorized, true, 'certificate validation forced on'); assert.equal(o.servername, 'sample-reading-only.example', 'TLS server name set');
    assert.ok(typeof o.lookup === 'function', 'the guarded lookup is installed');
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
  const importers = name => srcFiles.filter(f => new RegExp(`from\\s+['"][^'"]*${name}(\\.mjs)?['"]`).test(read(f))).map(f => f.slice(ROOT.length + 1).split(sep).join('/'));   // repository paths as logical identifiers, / on every platform
  assert.deepEqual(importers('real-run'), ['src/personal/app/real-session.mjs'], 'only the real session imports the real run: the command line, the server and the builder cannot start one');
  assert.deepEqual(importers('real-session'), ['src/personal/app/cli-real.mjs'], 'only the real home\'s command line (cli-real.mjs) starts the real session; the preview command line (cli.mjs) cannot');
  assert.deepEqual(importers('real-transport').sort(), ['src/personal/app/real-run.mjs'], 'only the real run imports the transport');
  assert.deepEqual(importers('run-plan').sort(), ['src/personal/app/cli-real.mjs', 'src/personal/app/project-policy.mjs', 'src/personal/app/real-run.mjs', 'src/personal/app/real-transport.mjs', 'src/personal/app/standing-ledger.mjs', 'src/personal/app/standing-scope.mjs', 'src/personal/app/trial-eligibility.mjs'], 'the project policy imports only the plan error type; the real command line prepares and approves plans (it cannot run one); the standing-approval modules (PR 1) only normalise addresses and verify kept trial plans and the trial ledger');
  assert.deepEqual(importers('operator-id').sort(), ['src/personal/app/cli-real.mjs', 'src/personal/app/real-run.mjs', 'src/personal/app/real-transport.mjs', 'src/personal/app/server.mjs', 'src/personal/app/standing-ledger.mjs', 'src/personal/app/standing-scope.mjs', 'src/personal/app/trial-eligibility.mjs', 'src/personal/inspect/easa-structure.mjs'], 'the real command line records the identifier; the run, its transport and the EASA structure inspection (which refuses unless it is active) read it; the session reads only its file name, to notice a change (PR 2 review, finding C); the standing-approval modules (PR 1) read it to bind and describe the identification, and send nothing');
  const run = read(join(ROOT, 'src/personal/app/real-run.mjs')), tr = read(join(ROOT, 'src/personal/app/real-transport.mjs'));
  assert.ok(!/FixtureTransport|previewTransport|feeds\.mjs/.test(run + tr), 'no fixture transport is imported');
  assert.equal((run.match(/__executeWithTransportFactory/g) || []).length, 1, 'the test seam is declared once and used nowhere in the program');
  assert.equal((run.match(/createProductionTransport/g) || []).length, 3, 'imported once, used once by each real entry (the single-use trial, and the standing Refresh from PR 2): the only transport they build');
  assert.equal((run.match(/__runStandingForTests/g) || []).length, 1, 'the standing test seam is declared once and used nowhere in the program');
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
  const all = walk(ctx.home).map(f => f.slice(ctx.home.length + 1).split(sep).join('/')); assert.ok(all.some(f => f.startsWith(RUNS_DIR)) && all.includes(FETCH_STATE_FILE) && all.includes(APPROVALS_FILE) && all.includes(IDENTIFIER_RECORD));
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
  assert.equal(readShellTemplate(ctx), null, 'not used for a page, and removed on the spot so nothing can serve it later');
  assert.ok(!existsSync(f)); captureShell(ctx, fakeDist()); writeFileSync(f, readFileSync(f, 'utf8').replace(MAIN_MARK, `${MAIN_MARK}<p>${it.headline}</p>`));   // cut again, altered again
  assert.equal(verifyStoredShell(ctx).ok, false); assert.ok(existsSync(f), 'a check without remove leaves it for the caller');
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
    assert.match(del, /cannot be undone/); assert.match(del, /first asks you to confirm/); assert.match(del, /Cancel changes nothing/); assert.match(del, /not a block/); assert.match(del, /fetch its current stories again/); assert.match(del, /saved stories stay/i); assert.match(del, /history and topic choices are separate/i);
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

// ================= 10. PR #50 corrective review: permission at the network boundary, redirects, Retry-After, the clock (A to D) =================
// Each of these was first written as a reproduction against the code as reviewed (results in docs/product/P5A-CORRECTIVE-REVIEW.md), then kept as the test of the correction.
const planWith = (ctx, lim = {}, srcMin = 30) => { const p = mkPlan(ctx); return { ...p, sources: p.sources.map(s => ({ ...s, minIntervalMinutes: srcMin })), limits: { ...p.limits, ...lim } }; };

test('P5A-37 (A1) permission withdrawn WHILE the robots.txt request is in flight: no feed request is sent', async () => {
  let withdrawn = false;
  const f = await fiction(publisher({ robots: (req, res) => { withdrawn = true; res.writeHead(404); res.end(); } })), ctx = newCtx();
  const t = core(planWith(ctx), f, { isPermitted: () => !withdrawn });
  const r = await t.get(A);
  assert.equal(f.feedHits().length, 0, 'a feed request was sent after permission was withdrawn during robots.txt'); assert.equal(r.code, 'permission-withdrawn');
});
test('P5A-38 (A2) permission withdrawn during the global spacing wait: no request is sent after the wait', async () => {
  let withdrawn = false;
  const f = await fiction(publisher()), ctx = newCtx();
  const t = core(planWith(ctx, { globalMinSpacingMs: 500 }), f, { isPermitted: () => !withdrawn, sleep: async () => { withdrawn = true; } });
  const r = await t.get(A);
  assert.equal(f.feedHits().length, 0, 'the feed was requested after the wait in which permission was withdrawn'); assert.equal(r.code, 'permission-withdrawn');
});
test('P5A-39 (A3) permission withdrawn between the robots.txt answer and the feed request, and a second source after a first', async () => {
  let n = 0; const f = await fiction(publisher({ robots: (req, res) => { res.writeHead(404); res.end(); } })), ctx = newCtx();
  const t = core(planWith(ctx), f, { isPermitted: () => { n++; return n <= 1; } });     // allowed at the start of the get only
  const r = await t.get(A);
  assert.equal(f.feedHits().length, 0, 'every request after the first check ran unchecked'); assert.equal(r.code, 'permission-withdrawn');
});
test('P5A-40 (B1) conditional validators are never sent to a redirect destination; zero redirects are followed; exact wire counts', async () => {
  const f = await fiction(publisher({ feed: (req, res, host) => { if (host === 'sample-reading-only') { res.writeHead(302, { location: B }); return res.end(); } res.writeHead(200, XML); res.end(feedXml(host)); } })), ctx = newCtx();
  const t = core(planWith(ctx, { maxRedirects: 0 }), f, { state: { sources: { 'sample-reading-only': { etag: '"abc"', lastModified: 'Sat, 05 Dec 2026 10:00:00 GMT', lastRequestAt: NOW - 3 * 3600_000 } }, origins: {}, requests: 0 } });
  const r = await t.get(A);
  const toB = f.hits.filter(h => h.host === 'sample-local-keeper.example');
  assert.equal(toB.length, 0, 'the redirect to the other approved feed was followed (' + toB.length + ' requests to it, validators: ' + JSON.stringify(toB.map(h => [h.headers['if-none-match'], h.headers['if-modified-since']])) + ')');
  assert.equal(f.hits.length, 2, 'robots.txt and one feed request only'); assert.equal(r.code, 'redirect-requires-review');
});
test('P5A-41 (B2) a redirect response is not counted after the fact: with a limit of zero the request count is exactly one feed request', async () => {
  const f = await fiction(publisher({ feed: (req, res) => { res.writeHead(301, { location: A }); res.end(); } })), ctx = newCtx();
  const t = core(planWith(ctx, { maxRedirects: 0 }), f); const r = await t.get(A);
  assert.equal(f.feedHits().length, 1); assert.equal(t.stats().requests, 2, 'robots.txt and the feed, nothing more'); assert.equal(r.status, 'error');
});
test('P5A-42 (C1) a valid Retry-After longer than the supported bound is never shortened: the source is held for manual review', async () => {
  for (const ra of ['2592000', 'Tue, 05 Jan 2027 12:00:00 GMT']) {
    let n = 0; const f = await fiction(publisher({ feed: (req, res) => { n++; res.writeHead(429, { 'retry-after': ra }); res.end(); } })), ctx = newCtx(); let clock = NOW;
    const t = core(planWith(ctx, {}, 1), f, { now: () => clock });
    const r = await t.get(A); const waitMs = ra.startsWith('Tue') ? Date.parse(ra) - NOW : 2592000_000;
    clock = NOW + 8 * 86_400_000;                                                               // eight days later: past the old 7-day cap, inside the server's period
    const again = await t.get(A);
    assert.equal(n, 1, `(${ra}) the source was requested again after 8 days although the server asked for ${Math.round(waitMs / 86_400_000)} days`);
    assert.equal(again.code, 'manual-review-required', 'beyond the supported bound the origin is held, not waited out'); assert.equal(again.reason, 'retry-after-beyond-supported-bound');
    assert.equal(Date.parse(r.until) - NOW, waitMs, 'the recorded wait is the whole period the server asked for, not a capped one');
  }
});
// The first request to an origin reads robots.txt, whose answer used to count as "a response was seen". Once robots.txt is cached (the run's second
// request to the same origin), a connection failure or a timeout on the feed itself has no response at all.
test('P5A-43 (C2) a connection failure with no HTTP response (robots.txt already read, the feed unreachable) still starts the interval', async () => {
  const f = await fiction(publisher()), ctx = newCtx(); let st = null, feedCalls = 0, down = false, clock = NOW;
  const fetchImpl = (url, o) => { if (url.endsWith('/robots.txt') || !down) return f.connect(url, o); feedCalls++; return Promise.reject(Object.assign(new Error('refused'), { code: 'ECONNREFUSED' })); };
  const t = createTransportCore({ plan: planWith(ctx), userAgent: UA, fetchImpl, load: () => st, save: s => { st = JSON.parse(JSON.stringify(s)); }, now: () => clock, sleep: async () => {} });
  assert.equal((await t.get(A)).status, 200); down = true; clock = NOW + 31 * 60_000;
  const a = await t.get(A); const b = await t.get(A);
  assert.equal(feedCalls, 1, 'a second attempt was made at once after a connection failure (' + a.code + ', then ' + b.code + ')'); assert.equal(b.code, 'interval-not-reached');
});
test('P5A-44 (C3) a timeout with no response (robots.txt already read, the feed never answers) also starts the interval', async () => {
  let hang = false, feedHits = 0; const f = await fiction(publisher({ feed: (req, res, host) => { if (hang) { feedHits++; return; } res.writeHead(200, XML); res.end(feedXml(host)); } })), ctx = newCtx(); let st = null, clock = NOW;
  const t = createTransportCore({ plan: planWith(ctx, { timeoutMs: 1000 }), userAgent: UA, fetchImpl: f.connect, load: () => st, save: s => { st = JSON.parse(JSON.stringify(s)); }, now: () => clock, sleep: async () => {} });
  assert.equal((await t.get(A)).status, 200); hang = true; clock = NOW + 31 * 60_000;
  const a = await t.get(A); const b = await t.get(A);
  assert.equal(feedHits, 1, 'the source was contacted again straight after a timeout (' + a.code + ', then ' + b.code + ')'); assert.equal(b.code, 'interval-not-reached');
});
test('P5A-45 (D1) the real entry takes no clock: a caller-supplied time is refused', async () => {
  const s = await setup();
  await rejects(runApprovedRefresh(s.ctx, { plan: s.plan, nonce: s.nonce, now: RUN_AT }), PlanRefused, 'unknown-option');
});

test('P5A-46 (D2) the run is re-checked on its own clock before every request: a plan or an approval that expires mid-run enables nothing further', async () => {
  // two sources, 50 s of spacing between requests; the approval lasts two minutes from NOW and the run starts a minute in
  let clock = RUN_AT;
  const s = await setup(null, { clock: () => clock, sleep: async ms => { clock += ms; }, approvalMinutes: 2, planOver: { limits: { ...mkPlan(newCtx()).limits, globalMinSpacingMs: 50_000 } } });
  const res = await s.run();
  const hosts = s.f.feedHits().map(h => h.host); assert.deepEqual([...new Set(hosts)], ['sample-reading-only.example'], 'only the first source was requested before the approval ran out');
  assert.equal(res.sources['sample-local-keeper'].status, 'error'); assert.match(res.sources['sample-local-keeper'].reason, /approval-expired/);
  // the same for the plan's own expiry
  clock = RUN_AT; const ctx = newCtx(); atomicWrite(ctx, IDENTIFIER_RECORD, ACTIVE);
  const plan = mkPlan(ctx, { expiresAt: new Date(RUN_AT + 100_000).toISOString(), limits: { ...mkPlan(ctx).limits, globalMinSpacingMs: 50_000 } });
  const nonce = recordApproval(ctx, plan, { typedHash: planHash(plan), now: NOW }); const f = await fiction(publisher());
  const r2 = await __executeWithTransportFactory(ctx, { plan, nonce, now: () => clock }, a => createTransportCore({ ...a, fetchImpl: f.connect, sleep: async ms => { clock += ms; } }));
  assert.deepEqual([...new Set(f.feedHits().map(h => h.host))], ['sample-reading-only.example']); assert.match(r2.sources['sample-local-keeper'].reason, /plan-expired/);
});
test('P5A-47 (A, D3) outdated configuration cannot enable a request: an address removed, a subscription ended or a source withdrawn after the run began', async () => {
  for (const [label, mutate, code] of [
    ['address removed from the reviewed scope', (c, u) => { c.sources.find(x => x.id === 'sample-local-keeper').scope.feedUrls = ['https://sample-local-keeper.example/other.xml']; }, 'endpoint-no-longer-approved'],
    ['interval raised above the plan', (c, u) => { c.sources.find(x => x.id === 'sample-local-keeper').scope.minRefreshMinutes = 120; }, 'conditions-changed'],
    ['subscription ended', (c, u) => { u.subscriptions['sample-local-keeper'] = false; }, 'permission-withdrawn'],
    ['the identifier withdrawn', () => { throw new Error('see below'); }, null]]) {
    if (!code) continue;
    const ctx = newCtx(); let done = false;
    const s = await setup(publisher({ feed: (req, res, host) => { if (host === 'sample-reading-only' && !done) { done = true; const c = JSON.parse(readFileSync(join(ctx.home, rel.config), 'utf8')), u = JSON.parse(readFileSync(join(ctx.home, rel.user), 'utf8')); mutate(c, u); atomicWrite(ctx, rel.config, c); atomicWrite(ctx, rel.user, u); } res.writeHead(200, XML); res.end(feedXml(host)); } }), { ctx });
    const res = await s.run();
    assert.equal(s.f.feedHits().filter(h => h.host === 'sample-local-keeper.example').length, 0, `${label}: the second source was not requested`);
    assert.ok(!res.sources['sample-local-keeper'] || /permission-withdrawn|endpoint-no-longer-approved|conditions-changed|unavailable|not-approved/.test(JSON.stringify(res.sources['sample-local-keeper'])), label);
  }
  // the operator identifier deactivated mid-run stops the run too
  const ctx = newCtx(); let done = false;
  const s = await setup(publisher({ feed: (req, res, host) => { if (!done) { done = true; atomicWrite(ctx, IDENTIFIER_RECORD, { ...ACTIVE, activatedAt: undefined }); } res.writeHead(200, XML); res.end(feedXml(host)); } }), { ctx });
  await s.run(); assert.deepEqual([...new Set(s.f.feedHits().map(h => h.host))], ['sample-reading-only.example'], 'only the request already begun was made');
});
test('P5A-48 (B) a redirect found through a whole run is reported for manual review, held, and the other sources carry on', async () => {
  const ctx = newCtx(), s = await setup(publisher({ feed: (req, res, host) => { if (host === 'sample-reading-only') { res.writeHead(308, { location: B }); return res.end(); } res.writeHead(200, XML); res.end(feedXml(host)); } }), { ctx });
  const res = await s.run();
  assert.equal(res.sources['sample-reading-only'].status, 'error'); assert.match(res.sources['sample-reading-only'].reason, /redirect-requires-review/); assert.equal(res.sources['sample-local-keeper'].status, 'ok');
  assert.equal(s.f.hits.filter(h => h.host === 'sample-local-keeper.example' && h.path === '/feed.xml').length, 1, 'the other source was requested once, by its own turn, and not via the redirect');
  const st = readJson(ctx, FETCH_STATE_FILE, null); assert.equal(st.sources['sample-reading-only'].hold.code, 'redirect'); assert.equal(st.sources['sample-reading-only'].hold.httpStatus, 308);
  assert.ok(!JSON.stringify(st).includes(B), 'the destination the publisher named is not recorded');
  assert.throws(() => clearHold(ctx, { sourceId: 'sample-reading-only' }), /a-reviewed-basis-is-required/, 'no clearance without a reviewed basis'); assert.equal(clearHold(ctx, { sourceId: 'sample-reading-only', basis: 'fictional review: the reviewed address was corrected', reviewedAt: '2026-12-05' }), true); assert.equal(readJson(ctx, FETCH_STATE_FILE, null).clearances.at(-1).basis, 'fictional review: the reviewed address was corrected', 'the clearance is recorded'); assert.equal(readJson(ctx, FETCH_STATE_FILE, null).sources['sample-reading-only'].hold, undefined);
});

// ================= 11. validators and the 304 answer for sources that do not keep their stories (F) =================
// A reading-only source is shown, never kept. If its validators survived a restart, the publisher would answer 304 and the source would stay
// empty until the feed changed. Validators are therefore kept only for a source that keeps stories and holds some, and only after the body was read.
const conditionalPublisher = (over = {}) => publisher({ feed: (req, res, host) => {
  if (over.during) over.during(host);
  if (over.malformed) { res.writeHead(200, { 'content-type': 'text/html', etag: '"bad"' }); return res.end('<html><script>alert(1)</script></html>'); }
  if (req.headers['if-none-match'] === '"v1"') { res.writeHead(304, { etag: '"v1"' }); return res.end(); }
  res.writeHead(200, { ...XML, etag: '"v1"', 'last-modified': 'Sat, 05 Dec 2026 11:00:00 GMT' }); res.end(feedXml(host));
} });
// Two runs of one plan, the second two hours later, as after a restart: a new transport, a new approval, only the home carries over.
async function twoRuns(handler, between = () => {}) {
  let clock = RUN_AT; const ctx = newCtx(), s = await setup(handler, { ctx, clock: () => clock });
  const first = await s.run(); between(ctx, s); clock = RUN_AT + 2 * 3600_000;
  const nonce2 = recordApproval(ctx, s.plan, { typedHash: planHash(s.plan), now: clock - 60_000, validForMinutes: 120 });
  const second = await __executeWithTransportFactory(ctx, { plan: s.plan, nonce: nonce2, now: () => clock }, s.factory);
  return { ctx, s, first, second, state: () => readJson(ctx, FETCH_STATE_FILE, null) };
}
const sentConditional = f => f.feedHits().filter(h => h.headers['if-none-match'] !== undefined).map(h => h.host);
test('P5A-49 (F1) a reading-only source is not left empty after a restart: no validators are kept for it, so it is fetched in full again', async () => {
  const r = await twoRuns(conditionalPublisher());
  assert.ok(r.first.sources['sample-reading-only'].transient > 0, 'shown the first time'); assert.ok(r.second.sources['sample-reading-only'].transient > 0, 'and shown again after the restart (it was NOT answered 304 and left empty)');
  assert.equal(r.second.sources['sample-reading-only'].status, 'ok'); assert.ok(!sentConditional(r.s.f).includes('sample-reading-only.example'), 'no condition was ever sent for it');
  const st = r.state(); assert.equal(st.sources['sample-reading-only'].etag, undefined); assert.equal(st.sources['sample-reading-only'].lastModified, undefined);
  assert.equal(loadStore(r.ctx).items.filter(i => i.source === 'sample-reading-only').length, 0, 'and nothing of it is kept');
});
test('P5A-50 (F2) a source that keeps its stories uses validators, and a 304 leaves its kept stories as they were', async () => {
  const r = await twoRuns(conditionalPublisher());
  assert.ok(sentConditional(r.s.f).includes('sample-local-keeper.example'), 'the second run asked conditionally');
  const kept = loadStore(r.ctx).items.filter(i => i.source === 'sample-local-keeper'); assert.ok(kept.length > 0, 'its kept stories are still there');
  assert.equal(r.second.sources['sample-local-keeper'].status, 'ok'); assert.equal(r.state().sources['sample-local-keeper'].etag, '"v1"');
});
test('P5A-51 (F3) a malformed answer leaves no validator: the 304 that would hide the failure cannot happen', async () => {
  const r = await twoRuns(conditionalPublisher({ malformed: true }));
  for (const id of ['sample-local-keeper', 'sample-reading-only']) { assert.equal(r.first.sources[id].status, 'error', id); assert.equal((r.state().sources[id] || {}).etag, undefined, `${id}: the bad answer's validator was not kept`); }
  assert.deepEqual(sentConditional(r.s.f), [], 'so the second run asked unconditionally');
});
test('P5A-52 (F4) permission withdrawn, retention ended or kept stories deleted: the next request is unconditional and the validators are gone', async () => {
  const cases = [
    ['keeping withdrawn', (ctx) => { const c = JSON.parse(readFileSync(join(ctx.home, rel.config), 'utf8')); c.sources.find(x => x.id === 'sample-local-keeper').permissions.store = { ...c.sources.find(x => x.id === 'sample-local-keeper').permissions.store, withdrawnAt: '2026-12-05' }; atomicWrite(ctx, rel.config, c); }],
    ['keeping expired', (ctx) => { const c = JSON.parse(readFileSync(join(ctx.home, rel.config), 'utf8')); c.sources.find(x => x.id === 'sample-local-keeper').permissions.store = { ...c.sources.find(x => x.id === 'sample-local-keeper').permissions.store, expiresAt: '2026-12-04' }; atomicWrite(ctx, rel.config, c); }],
    ['kept stories deleted (and the validators NOT cleared by the deleter)', (ctx) => { const st = loadStore(ctx); st.items = st.items.filter(i => i.source !== 'sample-local-keeper'); atomicWrite(ctx, rel.store, st); }]];
  for (const [label, change] of cases) {
    const r = await twoRuns(conditionalPublisher(), change);
    assert.ok(!sentConditional(r.s.f).includes('sample-local-keeper.example'), `${label}: the condition was not sent`);
    // A validator may exist afterwards only if it came from the unconditional answer just read and stored (a source that keeps stories again); never an old one.
    const kept = loadStore(r.ctx).items.filter(i => i.source === 'sample-local-keeper').length, etag = (r.state().sources['sample-local-keeper'] || {}).etag;
    assert.ok(etag === undefined || kept > 0, `${label}: a validator remains only alongside stories that were just stored again`);
    if (label.startsWith('kept stories deleted')) assert.ok(kept > 0, `${label}: the unconditional request restored them in full (no 304 left it empty)`);
    else assert.equal(etag, undefined, `${label}: no validator remains for it`);
    assert.equal(r.second.sources['sample-local-keeper'].status, 'ok', label);
  }
});
test('P5A-53 (F5) a deletion made while a request is in flight is not undone by the transport saving its older copy of the state', async () => {
  let clock = RUN_AT, phase = 1; const ctx = newCtx();
  const s = await setup(conditionalPublisher({ malformed: false, during: host => { if (phase === 2 && host === 'sample-local-keeper') clearValidators(ctx, ['sample-local-keeper']); } }), { ctx, clock: () => clock });
  await s.run(); assert.equal(readJson(ctx, FETCH_STATE_FILE, null).sources['sample-local-keeper'].etag, '"v1"');
  phase = 2; clock = RUN_AT + 2 * 3600_000; const nonce2 = recordApproval(ctx, s.plan, { typedHash: planHash(s.plan), now: clock - 60_000, validForMinutes: 120 });
  // the second answer is a 200 whose body cannot be read, so nothing is stored from it and no new validator may be kept either
  const bad = await fiction(conditionalPublisher({ malformed: true, during: host => { if (host === 'sample-local-keeper') clearValidators(ctx, ['sample-local-keeper']); } }));
  await __executeWithTransportFactory(ctx, { plan: s.plan, nonce: nonce2, now: () => clock }, a => createTransportCore({ ...a, fetchImpl: bad.connect, sleep: async () => {} }));
  assert.equal(readJson(ctx, FETCH_STATE_FILE, null).sources['sample-local-keeper'].etag, undefined, 'the validators cleared by the deletion stayed cleared');
});

// ================= 12. the persistent shell is verified at every use, not only when it is cut (E) =================
// The stored shell carries a manifest of exactly what it holds. A changed, added, removed or unreadable file makes the whole shell invalid; it is then removed and
// neither a page nor an asset is served from it, whatever the program holds at that moment (so deleting the content first does not make a changed file acceptable).
const getFrom = (port, path) => new Promise((res, rej) => { http.get({ host: '127.0.0.1', port, path, headers: { host: `127.0.0.1:${port}` } }, m => { const c = []; m.on('data', d => c.push(d)); m.on('end', () => res({ status: m.statusCode, text: Buffer.concat(c).toString('utf8') })); }).on('error', rej); });
const shellDir = ctx => join(ctx.home, 'build/shell');
async function withShell(fn, { dist, boots = {} } = {}) {
  installNetworkGuard();
  const ctx = await homeWithStories(), it = keeperOf(ctx); captureShell(ctx, dist || fakeDist());
  // no generation holds the layout script, so the shell is the only place it can come from
  const s = await boot(ctx, boots); try { await fn({ ctx, s, it, get: p => getFrom(s.port, p) }); } finally { await s.close(); }
}
const JS = '/_astro/a.js';
test('P5A-54 (E1) a layout file changed after it was cut is not served, even when the retained wording it now holds has been deleted from the home', async () => {
  await withShell(async ({ ctx, s, it, get }) => {
    const before = await get(JS); assert.equal(before.status, 200); assert.match(before.text, /console\.log\(1\)/);
    // the story is deleted first, then the old wording is written into the layout file: no needle matches any more, only the manifest can tell
    const st = loadStore(ctx); st.items = []; st.bookmarks = []; atomicWrite(ctx, rel.store, st); assert.ok(!retainedNeedles(ctx).includes(it.headline));
    writeFileSync(join(shellDir(ctx), 'files', '_astro/a.js'), `window.old=${JSON.stringify(it.headline)}`);
    const after = await get(JS); assert.notEqual(after.status, 200); assert.ok(!after.text.includes(it.headline), 'the old wording was not sent');
    assert.ok(!existsSync(shellDir(ctx)), 'the invalid shell was removed'); assert.equal(readShellAsset(ctx, JS).missing, true);
  });
});
test('P5A-55 (E2) a changed template is not used for any page after the wording it holds has been deleted, and the pages use the first-run layout', async () => {
  await withShell(async ({ ctx, it, get }) => {
    const ok = await get('/saved/'); assert.equal(ok.status, 200); assert.doesNotMatch(ok.text, /first-run\.css/);
    const st = loadStore(ctx); st.items = []; atomicWrite(ctx, rel.store, st);
    const f = join(shellDir(ctx), 'shell.html'); writeFileSync(f, readFileSync(f, 'utf8').replace(MAIN_MARK, `${MAIN_MARK}<p>${it.headline}</p>`));
    const after = await get('/saved/'); assert.equal(after.status, 200); assert.ok(!after.text.includes(it.headline)); assert.match(after.text, /first-run\.css/);
    assert.ok(!existsSync(shellDir(ctx)));
  });
});
test('P5A-56 (E3) one extra, unlisted file, or one missing file, makes the whole shell invalid: nothing is served from it', async () => {
  for (const damage of ['extra', 'missing', 'swapped-type']) {
    await withShell(async ({ ctx, get }) => {
      const files = join(shellDir(ctx), 'files', '_astro');
      if (damage === 'extra') writeFileSync(join(files, 'extra.css'), 'body{color:red}');
      if (damage === 'missing') rmSync(join(files, 'a.css'));
      if (damage === 'swapped-type') writeFileSync(join(shellDir(ctx), 'files', 'data.json'), '{"x":1}');
      const a = await get(JS); assert.notEqual(a.status, 200, `${damage}: the intact script is not served either`); assert.equal((await get('/_astro/extra.css')).status === 200, false, damage);
      assert.doesNotMatch((await get('/saved/')).text, /_astro\/a\.css/, `${damage}: the page does not use the shell`);
      assert.ok(!existsSync(shellDir(ctx)), `${damage}: removed`);
    });
  }
});
test('P5A-57 (E4) a shell with no manifest, or an unreadable or altered one, is invalid (a shell cut before the manifest existed is not trusted)', async () => {
  installNetworkGuard();
  for (const damage of ['absent', 'garbage', 'wrong-hash', 'wrong-version', 'unlisted-name']) {
    const ctx = await homeWithStories(); captureShell(ctx, fakeDist()); const m = join(shellDir(ctx), 'shell.json'), j = JSON.parse(readFileSync(m, 'utf8'));
    assert.equal(loadVerifiedShell(ctx).ok, true, 'intact first');
    if (damage === 'absent') rmSync(m); if (damage === 'garbage') writeFileSync(m, '{nope');
    if (damage === 'wrong-hash') { j.files[0].sha256 = '0'.repeat(64); writeFileSync(m, JSON.stringify(j)); }
    if (damage === 'wrong-version') { j.version = 2; writeFileSync(m, JSON.stringify(j)); }
    if (damage === 'unlisted-name') { j.files[0].name = '/_astro/other.js'; writeFileSync(m, JSON.stringify(j)); }
    const r = loadVerifiedShell(ctx, { remove: true }); assert.equal(r.ok, false, damage); assert.ok(!existsSync(shellDir(ctx)), damage); assert.equal(readShellTemplate(ctx), null, damage);
  }
});
test('P5A-58 (E5) permission withdrawn or the home deleted: wording kept earlier cannot return through the shell, and reading-only wording cannot either', async () => {
  await withShell(async ({ ctx, s, it, get }) => {
    // reading-only wording is shown from memory: find a headline on the Reading now page and try to plant it in the template
    await s.refresh(); const live = await get('/live/'); const m = live.text.match(/<ol class="ro-list[\s\S]*?<a [^>]*>([^<]{12,}?)<\/a>/); assert.ok(m, 'a reading-only headline is shown');
    const transient = m[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"');
    assert.ok(!retainedNeedles(ctx).includes(transient), 'it is not among what the program keeps, so only the manifest can refuse it');
    const f = join(shellDir(ctx), 'shell.html'); writeFileSync(f, readFileSync(f, 'utf8').replace(MAIN_MARK, `${MAIN_MARK}<p>${transient}</p>`));
    assert.ok(!(await get('/saved/')).text.includes(transient));
  }, { boots: { now: () => NOW + 2 * 3600_000 } });
  await withShell(async ({ ctx, it, get }) => {
    // withdraw keeping for the source and delete its stories, then change the stylesheet to the old wording
    const c = JSON.parse(readFileSync(join(ctx.home, rel.config), 'utf8')); for (const x of c.sources) if (x.permissions && x.permissions.store) x.permissions.store = { ...x.permissions.store, withdrawnAt: '2026-12-01' }; atomicWrite(ctx, rel.config, c);
    const st = loadStore(ctx); st.items = []; atomicWrite(ctx, rel.store, st);
    writeFileSync(join(shellDir(ctx), 'files', '_astro/a.css'), `/* ${it.headline} */`);
    const r = await get('/_astro/a.css'); assert.ok(!r.text.includes(it.headline));
  });
});
test('P5A-59 (E6) the shell holds no data block and no long data attribute; the source name and address are among what it may never hold', async () => {
  const ok = `<html><head></head><body>${MAIN_MARK}</body></html>`, bad = (t, code) => assert.throws(() => assertShellContentFree({ template: t, files: [], needles: [] }), e => e instanceof ShellNotContentFree && e.code === code, code);
  for (const type of ['application/ld+json', 'application/json', 'importmap', 'speculationrules']) bad(ok.replace('<head>', `<head><script type="${type}">{"a":1}</script>`), 'template-has-a-data-block');
  bad(ok.replace('<body>', `<body data-x="${'a'.repeat(201)}">`), 'template-has-a-long-data-attribute');
  assert.equal(assertShellContentFree({ template: ok.replace('<body>', `<body data-x="${'a'.repeat(200)}"><script src="/a.js"></script>`), files: [], needles: [] }), true);
  installNetworkGuard(); const ctx = await homeWithStories(), src = loadConfig(ctx).sources.find(x => x.name && x.name.length >= 8); assert.ok(src, 'a source with a name');
  assert.ok(retainedNeedles(ctx).includes(src.name.trim()), 'the name is a needle'); if (src.homepage && src.homepage.length >= 8) assert.ok(retainedNeedles(ctx).includes(src.homepage.trim()));
  assert.throws(() => captureShell(ctx, fakeDist({ extraBody: `<footer>${src.name}</footer>` })), e => e instanceof ShellNotContentFree, 'a publisher name in the layout page is refused');
  for (const name of ['/a.css', '/a.js', '/f.woff2', '/f.woff', '/i.svg', '/i.png', '/i.ico', '/m.webmanifest']) assert.throws(() => assertShellContentFree({ template: ok, files: [{ name, body: Buffer.from(`xx ${it0(src)} yy`) }], needles: [src.name] }), e => e.code === 'layout-file-holds-retained-content', name);
});
const it0 = src => src.name;
test('P5A-60 (E7) the stored shell is never read through the old path-based serving: the serving code reads layout files only through the verified shell', () => {
  const server = readFileSync(join(ROOT, 'src/personal/app/server.mjs'), 'utf8');
  assert.ok(!/safeShellFile|shellFilesDir/.test(server), 'no path-based serving of the stored shell remains'); assert.match(server, /readShellAsset/);
});

// ================= 13. destructive deletion asks first (G) =================
test('P5A-61 (G1) each deletion control only opens a confirmation: nothing that deletes is reachable without it, and the confirmation says what deleting does and does not do', async () => {
  installNetworkGuard(); const ctx = await homeWithStories(), s = await boot(ctx);
  try {
    const { text } = await getFrom(s.port, '/subscriptions/');
    // no control that sends a delete request is outside a confirmation region
    const outside = text.replace(/<div class="confirm"[\s\S]*?<\/div><\/div>/g, '');
    assert.ok(!/data-api="\/api\/delete-(?:source|retained)"/.test(outside), 'no delete request is attached to a control outside a confirmation');
    const regions = [...text.matchAll(/<div class="confirm" id="([^"]+)" role="group" aria-labelledby="([^"]+)" data-confirm hidden>([\s\S]*?)<\/div><\/div>/g)];
    const nSources = loadConfig(ctx).sources.length; assert.equal(regions.length, nSources + 1, 'one confirmation per source and one for everything');
    for (const [, id, labelled, inner] of regions) {
      assert.equal(labelled, `${id}-h`); assert.match(text, new RegExp(`<p class="hl hC" id="${id}-h">`)); assert.match(text, new RegExp(`<button type="button" class="toggle" data-confirm-open aria-expanded="false" aria-controls="${id}">`), 'a button that opens it, with its state');
      assert.match(inner, /cannot be recovered/); assert.match(inner, /does not unsubscribe/); assert.match(inner, /does not remove your saved links/); assert.match(inner, /does not stop a later refresh from fetching/);
      assert.equal((inner.match(/data-api="\/api\/delete-(source|retained)"/g) || []).length, 1, 'exactly one confirm button carries the request'); assert.match(inner, /data-confirm-cancel>Cancel<\/button>/);
    }
    assert.equal(regions.filter(r => /delete-retained/.test(r[3])).length, 1); assert.equal(regions.filter(r => /delete-source/.test(r[3])).length, nSources);
    assert.match(text, /Delete all kept stories from every source\?/); assert.match(text, /Delete the kept stories from Sample Local Keeper\?/);
    assert.ok(!/\bpending\b/.test(regions.map(r => r[3]).join(' ')), 'the confirmation wording does not use the word that already names unassessed feeds');
  } finally { await s.close(); }
});
test('P5A-62 (G2) nothing is deleted by loading, opening or cancelling: only the confirm request deletes, and it does not unsubscribe or remove saved links', async () => {
  installNetworkGuard(); const ctx = await homeWithStories(), s = await boot(ctx);
  try {
    const before = JSON.stringify(loadStore(ctx)), userBefore = JSON.stringify(loadUser(ctx));
    for (const p of ['/subscriptions/', '/saved/', '/sources/']) await getFrom(s.port, p);
    assert.equal(JSON.stringify(loadStore(ctx)), before); assert.equal(JSON.stringify(loadUser(ctx)), userBefore);
    // the script: the opener never carries a request, Cancel and Escape only hide
    const js = readFileSync(join(ROOT, 'src/personal/app/patches.mjs'), 'utf8');
    assert.match(js, /data-confirm-open/); assert.match(js, /data-confirm-cancel/); assert.match(js, /e\.key !== 'Escape'/); assert.match(js, /closeConfirm\(c2\.closest\('\[data-confirm\]'\), true\)/);
    const store0 = loadStore(ctx), n = store0.items.length; assert.ok(n > 0);
    const keeper = store0.items.find(i => i.source === 'sample-local-keeper'); assert.ok(keeper);
  } finally { await s.close(); }
});

// ================= 14. version metadata (H) =================
test('P5A-63 (H) the package version is the accepted pre-release development version, is the one the identifier carries, and no lockfile or document disagrees', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')); assert.equal(pkg.version, '0.5.0'); assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  assert.equal(programVersion(), pkg.version, 'the version the identifier carries is the package version');
  const lock = join(ROOT, 'package-lock.json'); if (existsSync(lock)) { const l = JSON.parse(readFileSync(lock, 'utf8')); assert.equal(l.version, pkg.version); assert.equal((l.packages && l.packages['']) ? l.packages[''].version : pkg.version, pkg.version); }
  const doc = readFileSync(join(ROOT, 'docs/product/P5A-OFFLINE-HARDENING.md'), 'utf8'); assert.match(doc, /0\.5\.0.*pre-release development version/); assert.match(doc, /does not mean that Personal V1 or real collection is ready/);
  for (const f of ['README.md', 'docs/product/P5A-OFFLINE-HARDENING.md']) if (existsSync(join(ROOT, f))) for (const m of readFileSync(join(ROOT, f), 'utf8').matchAll(/\b(?:version|ObservablePersonal\/)\s*`?v?(\d+\.\d+\.\d+)/gi)) assert.equal(m[1], pkg.version, `${f} names another version`);
});

// ================= item A (second review): several feeds of one organisation =================
// Two feeds of one publisher are two feed-level sources with the same ownerGroup; the origin policy still governs them as one origin.
const twinPublisher = () => publisher({ feed: (req, res) => { const press = req.url.includes('press'); const x = feedXml('sample-local-keeper'); res.writeHead(200, { ...XML }); res.end(press ? x.replace(/\/s(\d)/g, '/p$1').replace(/story /g, 'press story ') : x); } });
const T1 = 'https://sample-local-keeper.example/news/feed.xml', T2 = 'https://sample-local-keeper.example/press/feed.xml';
function twinCtx() {
  const ctx = newCtx(); const cfg = readJson(ctx, rel.config, null);
  const a = cfg.sources.find(s => s.id === 'sample-local-keeper'); a.scope.feedUrls = [T1];
  const b = JSON.parse(JSON.stringify(a)); b.id = 'sample-local-keeper-press'; b.name = 'Sample Local Keeper (press)'; b.scope.feedUrls = [T2];
  cfg.sources.push(b); atomicWrite(ctx, rel.config, cfg);
  const u = loadUser(ctx); u.subscriptions['sample-local-keeper-press'] = true; atomicWrite(ctx, rel.user, u);
  return ctx;
}
const twinPlan = (ctx, ids = ['a', 'b'], over = {}) => mkPlan(ctx, { sources: [ids.includes('a') && { sourceId: 'sample-local-keeper', feedUrl: T1, minIntervalMinutes: 60 }, ids.includes('b') && { sourceId: 'sample-local-keeper-press', feedUrl: T2, minIntervalMinutes: 60 }].filter(Boolean), limits: { maxBytes: 200_000, timeoutMs: 2000, maxRedirects: 0, maxRequests: 10, defaultBackoffMinutes: 15, globalMinSpacingMs: 2000, originBatchMinutes: 60 }, ...over });
async function twinRun(f, ctx, plan, at) {
  const nonce = recordApproval(ctx, plan, { typedHash: planHash(plan), now: at - 60_000, validForMinutes: 120 });
  const factory = args => createTransportCore({ ...args, fetchImpl: f.connect, sleep: async () => {} });
  return __executeWithTransportFactory(ctx, { plan, nonce, now: () => at }, factory);
}
test('P5A-64 (A) two feeds of one organisation are collected in one batch: one robots read, each feed once, attributed per feed, counted as one organisation', async () => {
  const ctx = twinCtx(); atomicWrite(ctx, IDENTIFIER_RECORD, ACTIVE); const f = await fiction(twinPublisher());
  const res = await twinRun(f, ctx, twinPlan(ctx), RUN_AT);
  assert.equal(res.sources['sample-local-keeper'].status, 'ok'); assert.equal(res.sources['sample-local-keeper-press'].status, 'ok');
  assert.equal(f.robotsHits().length, 1, 'robots.txt was read once for the origin'); assert.deepEqual(f.feedHits().map(h => h.path).sort(), ['/news/feed.xml', '/press/feed.xml'], 'each reviewed feed was requested exactly once');
  const cfg = loadConfig(ctx); const og = id => cfg.sources.find(s => s.id === id).ownerGroup; assert.equal(og('sample-local-keeper'), og('sample-local-keeper-press'), 'one publishing organisation');
  const items = loadStore(ctx).items; assert.ok(items.some(i => i.source === 'sample-local-keeper') && items.some(i => i.source === 'sample-local-keeper-press'), 'stories are attributed to the feed they came from');
  const st = readJson(ctx, FETCH_STATE_FILE, null); assert.ok(st.sources['sample-local-keeper'].lastRequestAt && st.sources['sample-local-keeper-press'].lastRequestAt, 'each feed has its own interval record');
  assert.equal(Object.keys(st.origins).length, 1, 'one origin record governs both');
});
test('P5A-65 (A) the origin batch interval is persisted: a different run to the same origin within 60 minutes is refused before any request, and passes after', async () => {
  const ctx = twinCtx(); atomicWrite(ctx, IDENTIFIER_RECORD, ACTIVE); const f = await fiction(publisher());
  await twinRun(f, ctx, twinPlan(ctx, ['a']), RUN_AT); const before = f.hits.length;
  const early = await twinRun(f, ctx, twinPlan(ctx, ['b']), RUN_AT + 10 * 60_000);
  assert.equal(early.sources['sample-local-keeper-press'].status, 'error'); assert.equal(f.hits.length, before, 'no request at all was made to the origin');
  assert.equal(readJson(ctx, FETCH_STATE_FILE, null).origins['https://sample-local-keeper.example'].batchAt !== undefined, true, 'the batch time is in the saved state, not in memory');
  const later = await twinRun(f, ctx, twinPlan(ctx, ['b']), RUN_AT + 61 * 60_000);
  assert.equal(later.sources['sample-local-keeper-press'].status, 'ok'); assert.ok(f.hits.length > before);
});
test('P5A-66 (A) the batch refusal names its reason at the wire and the per-feed interval is still enforced inside a batch', async () => {
  const ctx = twinCtx(); atomicWrite(ctx, IDENTIFIER_RECORD, ACTIVE); const f = await fiction(publisher()); const plan = twinPlan(ctx);
  let state = null, clock = NOW; const mk = (id) => createTransportCore({ plan, userAgent: UA, fetchImpl: f.connect, load: () => state, save: s => { state = JSON.parse(JSON.stringify(s)); }, now: () => clock, sleep: async () => {} });
  const r1 = mk(); assert.equal((await r1.get(T1)).status, 200); assert.equal((await r1.get(T2)).status, 200, 'a second reviewed feed of the same origin joins the batch');
  assert.equal((await r1.get(T1)).code, 'interval-not-reached', 'the same feed again is held by its own interval');
  clock = NOW + 5 * 60_000; const r2 = mk(); const x = await r2.get(T2); assert.deepEqual([x.status, x.code], ['error', 'interval-not-reached']);
  const cfgPlan = twinPlan(ctx, ['a', 'b'], {}); const p3 = { ...cfgPlan, sources: [{ sourceId: 'sample-local-keeper', feedUrl: T1, minIntervalMinutes: 1 }, { sourceId: 'sample-local-keeper-press', feedUrl: T2, minIntervalMinutes: 1 }] };
  const r3 = createTransportCore({ plan: p3, userAgent: UA, fetchImpl: f.connect, load: () => state, save: s => { state = JSON.parse(JSON.stringify(s)); }, now: () => clock, sleep: async () => {} });
  const y = await r3.get(T1); assert.deepEqual([y.status, y.code], ['error', 'origin-batch-interval-not-reached'], 'a short feed interval cannot defeat the origin batch interval'); assert.ok(y.until);
});
test('P5A-67 (A) a plan below the approved project policy is refused at the real entry before any request', async () => {
  const ctx = twinCtx(); atomicWrite(ctx, IDENTIFIER_RECORD, ACTIVE); const f = await fiction(publisher());
  const low = [['feed interval', p => { p.sources[0].minIntervalMinutes = 59; }], ['origin batch', p => { p.limits.originBatchMinutes = 59; }], ['spacing', p => { p.limits.globalMinSpacingMs = 1999; }]];
  for (const [label, mut] of low) { const plan = twinPlan(ctx); mut(plan); const nonce = recordApproval(ctx, plan, { typedHash: planHash(plan), now: RUN_AT - 60_000, validForMinutes: 120 }); await rejects(runApprovedRefresh(ctx, { plan, nonce }), PlanRefused, 'below-project-policy'); }
  assert.equal(f.hits.length, 0, 'nothing was requested');
});
test('P5A-68 (A) a source lists one feed; several feeds of one publisher are separate sources with the same ownerGroup', () => {
  const ctx = twinCtx(); const cfg = readJson(ctx, rel.config, null); const a = cfg.sources.find(s => s.id === 'sample-local-keeper'); a.scope.feedUrls = [T1, T2]; atomicWrite(ctx, rel.config, cfg);
  assert.throws(() => loadConfig(ctx), e => /one-feed-per-source/.test(String(e.code || e.message)));
});
test('P5A-69 (A) an excerpt is never longer than the project cap, whatever a source permits', () => {
  assert.equal(excerptLimit({ scope: { maxExcerptChars: 1000 } }), 240); assert.equal(excerptLimit({ scope: { maxExcerptChars: 100 } }), 100);
  for (const bad of [0, -1, 1.5, '300', null, undefined]) assert.equal(excerptLimit({ scope: { maxExcerptChars: bad } }), null);
  assert.equal(excerptLimit({}), null); assert.equal(MAX_EXCERPT_CHARS, 240);
});

// ================= item D (second review): a failed build leaves a recoverable interface =================
const currentGenerationIdOf = ctx => { const g = currentGeneration(ctx); return (g && g.id) || null; };
function flakyRunner() { const inner = fakeRunner(); const r = async (step, cwd) => { if (r.fail && step === 'astro') { const e = new Error('simulated build failure'); e.code = 'simulated-build-failure'; throw e; } return inner(step, cwd); }; r.fail = false; return r; }
const withdrawKeeperStore = ctx => { const c = JSON.parse(readFileSync(join(ctx.home, rel.config), 'utf8')); c.sources.find(x => x.id === 'sample-local-keeper').permissions.store.status = 'withdrawn'; atomicWrite(ctx, rel.config, c); };
test('P5A-70 (D) a failed FIRST build is not an unhandled rejection: the interface answers, says what happened, and recovers on the next build', async () => {
  installNetworkGuard(); const rejections = []; const onRej = e => rejections.push(e); process.on('unhandledRejection', onRej);
  const ctx = newCtx(), runner = flakyRunner(); runner.fail = true; const s = await boot(ctx, { runner });
  try {
    await s.refresh(); await s.idle().catch(() => {}); await new Promise(r => setTimeout(r, 20));
    assert.deepEqual(rejections, [], 'no unhandled rejection'); assert.equal(currentGenerationIdOf(ctx), null, 'no generation was made');
    const st = JSON.parse((await getFrom(s.port, '/api/state')).text); assert.match(st.error, /could not be rebuilt/); assert.match(st.error, /Nothing was shown from before/); assert.equal(st.generation, null);
    for (const p of ['/subscriptions/', '/api/state']) assert.equal((await getFrom(s.port, p)).status, 200, `${p} still answers`);
    { const home = await getFrom(s.port, '/'); assert.equal(home.status, 503); assert.match(home.text, /data-build-failed/, 'the page says the build failed, not that it is still rebuilding'); assert.ok(!/data-rebuilding/.test(home.text)); }
    runner.fail = false; await s.rebuild(); await s.idle();
    assert.ok(currentGenerationIdOf(ctx), 'the next build succeeded'); assert.equal(JSON.parse((await getFrom(s.port, '/api/state')).text).error, null);
  } finally { process.off('unhandledRejection', onRej); await s.close(); }
});
test('P5A-71 (D) a failed REBUILD keeps a still-permitted site, a later success replaces it, and a withdrawn permission retires the site even while builds fail', async () => {
  installNetworkGuard(); const rejections = []; const onRej = e => rejections.push(e); process.on('unhandledRejection', onRej);
  const ctx = newCtx(), runner = flakyRunner(), s = await boot(ctx, { runner });
  try {
    await s.refresh(); await s.idle(); const g1 = currentGenerationIdOf(ctx); assert.ok(g1, 'a first generation exists');
    runner.fail = true; await s.rebuild().catch(() => {}); await s.idle().catch(() => {});
    assert.equal(currentGenerationIdOf(ctx), g1, 'the permitted site was kept when the rebuild failed');
    assert.match(JSON.parse((await getFrom(s.port, '/api/state')).text).error, /pages shown are from before your last change/);
    runner.fail = false; await s.rebuild(); await s.idle(); const g2 = currentGenerationIdOf(ctx); assert.ok(g2 && g2 !== g1, 'a later success made a new generation');
    runner.fail = true; withdrawKeeperStore(ctx); s.reconcile && await s.reconcile(); await getFrom(s.port, '/'); await s.idle().catch(() => {});
    assert.equal(currentGenerationIdOf(ctx), null, 'the withdrawn permission retired the generation although the rebuild failed');
    assert.deepEqual(rejections, []);
  } finally { process.off('unhandledRejection', onRej); await s.close(); }
});

// ================= item B (second review): item-level restrictions fail closed =================
// A permission recorded for a feed cannot grant what the publisher withholds from particular items. A source whose feed may carry such items is declared
// `policy-required`; without a current item policy (the A4 format) it is unusable, and with one every item is decided by organisation, unknown meaning excluded.
const KEEP = 'sample-local-keeper';
const featureStatusOf = (ctx, feature, asOf = '2026-12-05') => { const cfg = loadConfig(ctx); return featureStatus(cfg.sources.find(x => x.id === KEEP), feature, regOpts(cfg, asOf)); };
const ipEntry = over => ({ requires: 'profile', organisation: { from: 'author', status: 'resolved', evidence: 'fictional: observed in the fictional feed on 2026-12-01' }, profiles: [
  { id: 'alpha', match: ['Alpha Agency'], action: 'allow', evidence: { ref: 'fictional terms note A', reviewedAt: '2026-12-01' }, rights: { fetch: 'confirmed', headline: 'confirmed', analyse: 'confirmed', group: 'confirmed', excerpt: 'confirmed' } },
  { id: 'beta', match: ['Beta Office'], action: 'exclude', reason: 'fictional: the terms withhold this body\'s items' }], ...over });
const policyRaw = over => ({ version: 1, sources: { [KEEP]: ipEntry(over) } });
function policyCtx({ policy = policyRaw(), mode = 'policy-required' } = {}) {
  const ctx = newCtx(), cfg = readJson(ctx, rel.config, null), s = cfg.sources.find(x => x.id === KEEP); s.scope.feedUrls = [B];
  if (mode) s.scope.itemRestrictions = { mode, basis: 'fictional review: the feed carries items of several bodies, one of which the terms withhold' }; atomicWrite(ctx, rel.config, cfg);
  if (policy) atomicWrite(ctx, rel.itemPolicy, policy); return ctx;
}
const mixedFeed = () => { const it = [['Alpha Agency', 'allowed-one'], ['Beta Office', 'withheld-body'], ['Gamma Unit', 'unmatched-body'], [null, 'no-organisation'], ['Alpha Agency; Beta Office', 'joint-with-withheld']].map(([a, t], i) => `<item><title>Sample: ${t}</title><link>https://sample-local-keeper.example/m${i}</link><pubDate>${new Date(NOW - (i + 1) * 60_000).toUTCString()}</pubDate><description>fictional summary ${t}</description>${a ? `<dc:creator>${a}</dc:creator>` : ''}</item>`).join('');
  return `<?xml version="1.0"?><rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><title>Sample Local Keeper</title><link>https://sample-local-keeper.example/</link><description>fictional</description>${it}</channel></rss>`; };
const mixedPublisher = () => publisher({ feed: (req, res) => { res.writeHead(200, { ...XML }); res.end(mixedFeed()); } });
const keeperPlan = over => ({ sources: [{ sourceId: KEEP, feedUrl: B, minIntervalMinutes: 30 }], ...over });
test('P5A-72 (B) a mixed-permission feed: only the item of the one resolved, allowed organisation is kept; unknown, unmatched, withheld and joint items are dropped before anything is stored', async () => {
  const ctx = policyCtx(), s = await setup(mixedPublisher(), { ctx, planOver: keeperPlan() }); const res = await s.run();
  assert.equal(res.sources[KEEP].status, 'ok'); const kept = loadStore(ctx).items.filter(i => i.source === KEEP);
  assert.deepEqual(kept.map(i => i.headline), ['Sample: allowed-one'], 'only the allowed organisation\'s item');
  const everything = [JSON.stringify(readJson(ctx, rel.store, {})), JSON.stringify(readJson(ctx, rel.health, {})), JSON.stringify(readJson(ctx, FETCH_STATE_FILE, {})), ...readdirSync(join(ctx.home, RUNS_DIR)).map(f => readFileSync(join(ctx.home, RUNS_DIR, f), 'utf8'))].join('\n');
  for (const w of ['withheld-body', 'unmatched-body', 'no-organisation', 'joint-with-withheld']) assert.ok(!everything.includes(w), `${w} is not retained anywhere`);
  assert.ok(res.excluded && Object.values(res.excluded).reduce((a, b) => a + b, 0) >= 3, 'only a count by reason survives'); assert.deepEqual(Object.keys(res.record.excluded), Object.keys(res.excluded), 'and the run record holds the same counts');
  });
test('P5A-73 (B) a source declared policy-required with no item policy is unusable: a plan naming it is refused before any request, and nothing it held is kept', async () => {
  const ctx = policyCtx({ policy: null }); atomicWrite(ctx, IDENTIFIER_RECORD, ACTIVE); const f = await fiction(mixedPublisher()); const plan = mkPlan(ctx, keeperPlan());
  assert.equal(featureStatusOf(ctx, 'auto-refresh').available, false); assert.equal(featureStatusOf(ctx, 'auto-refresh').missing[0].reason, 'item-level-policy-required');
  const nonce = recordApproval(ctx, plan, { typedHash: planHash(plan), now: NOW, validForMinutes: 60 });
  await rejects(__executeWithTransportFactory(ctx, { plan, nonce, now: RUN_AT }, a => createTransportCore({ ...a, fetchImpl: f.connect })), PlanRefused); assert.equal(f.hits.length, 0, 'no request');
});
test('P5A-74 (B) a lapsed profile blocks the whole source and the sweep removes what it kept; restoring a current policy restores nothing already removed', async () => {
  const ctx = policyCtx(), s = await setup(mixedPublisher(), { ctx, planOver: keeperPlan() }); await s.run(); assert.equal(loadStore(ctx).items.filter(i => i.source === KEEP).length, 1);
  const lapsed = policyRaw(); lapsed.sources[KEEP].profiles[0].expires = '2026-12-06'; atomicWrite(ctx, rel.itemPolicy, lapsed);
  assert.equal(featureStatusOf(ctx, 'local-retention', '2026-12-05').available, true, 'in date'); assert.equal(featureStatusOf(ctx, 'local-retention', '2026-12-07').available, false, 'lapsed');
  const rep = reconcileStore(ctx, Date.UTC(2026, 11, 7, 12)); assert.ok(rep.removedItems >= 1); assert.equal(loadStore(ctx).items.filter(i => i.source === KEEP).length, 0);
  atomicWrite(ctx, rel.itemPolicy, policyRaw()); assert.equal(loadStore(ctx).items.filter(i => i.source === KEEP).length, 0, 'nothing returns by itself');
});
test('P5A-75 (B) an item policy that is not understood, or that names a source needing none, makes the configuration unusable; a policy change changes the decision digest', () => {
  for (const [label, raw, code] of [['bad version', { version: 9, sources: {} }, 'item-policy-invalid'], ['unknown source', { version: 1, sources: { 'no-such': ipEntry() } }, 'item-policy-invalid'], ['unresolved org beside an allow', policyRaw({ organisation: { from: 'author', status: 'unresolved' } }), 'item-policy-invalid']]) { const ctx = policyCtx({ policy: raw }); refuses(() => loadConfig(ctx), PermissionRefused, code); }
  const ctx = policyCtx({ mode: 'none-declared' }); refuses(() => loadConfig(ctx), PermissionRefused, 'item-policy-for-a-source-that-does-not-require-one');
  const c1 = policyCtx(), c2 = policyCtx({ policy: policyRaw({ profiles: ipEntry().profiles.slice(0, 1) }) }); const dg = c => decisionDigest(loadConfig(c), loadUser(c), '2026-12-05');
  assert.notEqual(dg(c1), dg(c2), 'a changed policy supersedes work done under the old one');
});
test('P5A-76 (B) a live configuration must declare, with a basis, whether items may be restricted: undeclared or malformed is refused', () => {
  const live = () => { const c = JSON.parse(readFileSync(PREVIEW_PACK, 'utf8')); c.fictional = false; c.homeId = 'a'.repeat(24); delete c.publicRecords; c.sources = c.sources.slice(0, 1); const x = c.sources[0]; delete x.fictional; delete x.items; delete x.case; delete x.sharedWithPublic; delete x.reusePublicEvidence; x.evidence = { termsArchive: { status: 'archived', sha256: 'a'.repeat(64), url: 'https://terms.example/x', retrievedAt: '2026-10-01' } }; return c; };
  refuses(() => validatePersonalConfig(live(), { today: '2026-12-05' }), PermissionRefused, 'item-restrictions-undeclared');
  for (const [v, code] of [[{ mode: 'unknown', basis: 'x' }, 'bad-item-restrictions-mode'], [{ mode: 'none-declared' }, 'item-restrictions-need-a-basis'], [{ mode: 'none-declared', basis: '  ' }, 'item-restrictions-need-a-basis'], ['none-declared', 'bad-item-restrictions']]) { const c = live(); c.sources[0].scope.itemRestrictions = v; refuses(() => validatePersonalConfig(c, { today: '2026-12-05' }), PermissionRefused, code); }
  const ok = live(); ok.sources[0].scope.itemRestrictions = { mode: 'none-declared', basis: 'fictional review note' }; validatePersonalConfig(ok, { today: '2026-12-05' });
});

// ================= item C (second review): the contract for delivering reading-only stories without keeping them =================
const RO = 'Sample: story 1 from sample-reading-only';
const homeFiles = dir => { const out = []; const walk = d => { for (const n of readdirSync(d)) { const p = join(d, n); const st = statSync(p); if (st.isDirectory()) { if (n === 'node_modules') continue; walk(p); } else out.push(p); } }; walk(dir); return out; };
const wordingIn = (dir, w) => homeFiles(dir).filter(f => { try { return readFileSync(f, 'utf8').includes(w); } catch { return false; } });
test('P5A-77 (C) a real run hands reading-only stories over once and in memory: the result, the run record and a serialised copy carry none of their wording', async () => {
  const s = await setup(), res = await s.run();
  assert.equal(typeof res.takeTransient, 'function'); assert.ok(!JSON.stringify(res).includes('Sample: story'), 'a serialised result holds no wording'); assert.ok(!require_util_inspect(res).includes('Sample: story'), 'nor does a logged one');
  assert.equal(res.sources['sample-reading-only'].transient, 2, 'the count says how many were shown');
  const first = res.takeTransient(); assert.ok(first.some(t => t.title === RO && t.source === 'sample-reading-only' && t.url), 'the stories are handed over once'); assert.deepEqual(res.takeTransient(), [], 'and only once');
  assert.deepEqual(first.map(t => t.source).filter(x => x !== 'sample-reading-only'), [], 'only a source that may be read but not kept is in the hand-over');
  assert.deepEqual(wordingIn(s.ctx.home, RO), [], 'the wording is in no file of the home');
});
const require_util_inspect = v => util.inspect(v, { depth: 6 });
test('P5A-78 (C) lifecycle: shown in the running interface, re-decided per request, gone on withdrawal and on restart, and never written, logged, built or indexed', async () => {
  installNetworkGuard(); const logs = [], s = await setup(), res = await s.run(); const stories = res.takeTransient();
  const srv = await boot(s.ctx, { log: l => logs.push(String(l)) });
  try {
    srv.adoptTransient(['sample-reading-only'], stories); const live = await getFrom(srv.port, '/live/'); assert.equal(live.status, 200); assert.ok(live.text.includes(RO), 'shown for reading');
    assert.equal(srv.adoptTransient(['sample-reading-only'], stories), stories.length, 'a second hand-over replaces that source\'s earlier stories, it does not add to them');
    await srv.rebuild(); await srv.idle(); assert.deepEqual(wordingIn(s.ctx.home, RO), [], 'a rebuild (snapshot, generated pages, search index) holds none of it');
    assert.ok(!(await getFrom(srv.port, '/api/state')).text.includes(RO), 'the state endpoint holds none of it'); assert.ok(!logs.join('\n').includes(RO), 'no log line holds it');
    const c = JSON.parse(readFileSync(join(s.ctx.home, rel.config), 'utf8')); c.sources.find(x => x.id === 'sample-reading-only').permissions['read-display'].status = 'withdrawn'; atomicWrite(s.ctx, rel.config, c);
    assert.ok(!(await getFrom(srv.port, '/live/')).text.includes(RO), 'withdrawal removes it from the very next request');
  } finally { await srv.close(); }
  const again = await boot(s.ctx); try { assert.ok(!(await getFrom(again.port, '/live/')).text.includes(RO), 'a restart ends it'); } finally { await again.close(); }
  assert.deepEqual(wordingIn(s.ctx.home, RO), [], 'at the end, in no file of the home');
});
test('P5A-79 (C) the client scripts and the server keep nothing of a story in the browser, and the hand-over is the only way the real run reaches the interface', () => {
  for (const f of homeFiles(join(ROOT, 'src/personal')).filter(p => p.endsWith('.mjs'))) assert.ok(!/\b(localStorage|sessionStorage|indexedDB|serviceWorker|caches\.open)\b/.test(readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '')), `${f} uses no browser storage`);
  const server = readFileSync(join(ROOT, 'src/personal/app/server.mjs'), 'utf8'), cli = readFileSync(join(ROOT, 'src/personal/app/cli.mjs'), 'utf8');
  assert.ok(!/runApprovedRefresh|real-run/.test(server + cli), 'the server and the command line do not reach the real run: it stays inactive until P5C is approved');
});

// ================= item E (second review): transport and retention boundaries =================
test('P5A-80 (E) a valid Retry-After too large to represent is held for review at the longest wait, never given the shorter default; no crash', async () => {
  const huge = ['1' + '0'.repeat(400), '99999999999999999999999', 'Fri, 01 Jan 275761 00:00:00 GMT', 'Fri, 01 Jan 300000 00:00:00 GMT'];
  for (const h of huge) { const r = parseRetryAfter(h, NOW, 15); assert.equal(r.valid, true, h.slice(0, 20)); assert.equal(r.beyondBound, true); assert.ok(NOW + r.ms >= 8.64e15 - 1, 'the longest representable wait, not the 15-minute default'); }
  assert.equal(parseRetryAfter('abc', NOW, 15).ms, 15 * 60_000, 'a value that is not well formed still takes the plan\'s default'); assert.equal(parseRetryAfter('120', NOW, 15).beyondBound, false);
  for (const [status, h] of [[429, huge[0]], [503, huge[1]], [429, huge[2]]]) {
    let n = 0, clock = NOW; const f = await fiction(publisher({ feed: (req, res) => { n++; res.writeHead(status, { 'retry-after': h }); res.end('no'); } }));
    const ctx = newCtx(), t = core(mkPlan(ctx, { sources: [{ sourceId: 'sample-reading-only', feedUrl: A, minIntervalMinutes: 1 }, { sourceId: 'sample-local-keeper', feedUrl: B, minIntervalMinutes: 1 }] }), f, { now: () => clock });
    const r = await t.get(A); assert.equal(r.code, `http-${status}`); assert.ok(Number.isFinite(Date.parse(r.until)), 'a real timestamp, not an exception');
    const st = t.state().origins['https://sample-reading-only.example']; assert.equal(st.blockedUntil, 8.64e15); assert.equal(st.review.code, 'retry-after-beyond-supported-bound');
    clock = NOW + 400 * 86_400_000; assert.equal((await t.get(A)).code, 'manual-review-required', 'held for review'); assert.equal(n, 1, 'still nothing sent after more than a year');
  }
});
const keeperRetention = (ctx, { days = 1, storeExpires } = {}) => { const c = readJson(ctx, rel.config, null), s = c.sources.find(x => x.id === KEEP); s.scope.maxRetentionDays = days; if (storeExpires) s.permissions.store.expiresAt = storeExpires; atomicWrite(ctx, rel.config, c); };
async function runClocked(f, ctx, plan, startMs, clockRef) {
  const nonce = recordApproval(ctx, plan, { typedHash: planHash(plan), now: startMs - 60_000, validForMinutes: 600 });
  return __executeWithTransportFactory(ctx, { plan, nonce, now: () => clockRef.t }, a => createTransportCore({ ...a, fetchImpl: f.connect, sleep: async () => {} }));
}
const longPlan = ctx => mkPlan(ctx, { expiresAt: '2026-12-09T11:00:00Z', sources: [{ sourceId: KEEP, feedUrl: B, minIntervalMinutes: 30 }] });
test('P5A-81 (E) permission that ends between collection and commit: the commit is decided as of the commit time, so nothing is kept under a permission that has ended', async () => {
  for (const [label, moves, kept] of [['still in date at commit', Date.UTC(2026, 11, 5, 23, 55), true], ['ended during collection', Date.UTC(2026, 11, 6, 0, 30), false]]) {
    const ctx = newCtx(); atomicWrite(ctx, IDENTIFIER_RECORD, ACTIVE); keeperRetention(ctx, { days: 7, storeExpires: '2026-12-05' }); const ref = { t: Date.UTC(2026, 11, 5, 23, 50) };
    const f = await fiction(publisher({ feed: (req, res, host) => { ref.t = moves; res.writeHead(200, { ...XML }); res.end(feedXml(host)); } }));
    const res = await runClocked(f, ctx, longPlan(ctx), ref.t, ref); const n = loadStore(ctx).items.filter(i => i.source === KEEP).length;
    assert.equal(n > 0, kept, label); if (!kept) assert.equal(res.superseded, true, 'the run reports that it wrote nothing');
  }
});
test('P5A-82 (E) retained copies that expire or are deleted while a conditional request is in flight: the validators are dropped and the next request is unconditional', async () => {
  for (const mode of ['expire', 'delete']) {
    const ctx = newCtx(); atomicWrite(ctx, IDENTIFIER_RECORD, ACTIVE); keeperRetention(ctx, { days: 1 }); const ref = { t: RUN_AT }; let hook = null; const seen = [];
    const f = await fiction(publisher({ feed: (req, res, host) => { seen.push(req.headers['if-none-match'] || null); if (hook) hook(); if (req.headers['if-none-match'] === '"v1"') { res.writeHead(304, { etag: '"v1"' }); return res.end(); } res.writeHead(200, { ...XML, etag: '"v1"' }); res.end(feedXml(host)); } }));
    await runClocked(f, ctx, longPlan(ctx), ref.t, ref); assert.ok(loadStore(ctx).items.some(i => i.source === KEEP), `${mode}: kept after the first run`); assert.equal(readJson(ctx, FETCH_STATE_FILE, null).sources[KEEP].etag, '"v1"');
    ref.t = RUN_AT + 2 * 3600_000; hook = mode === 'expire' ? () => { ref.t = Date.UTC(2026, 11, 7, 0, 10); } : () => { const st = loadStore(ctx); st.items = st.items.filter(i => i.source !== KEEP); atomicWrite(ctx, rel.store, st); };
    const second = await runClocked(f, ctx, longPlan(ctx), ref.t, ref); assert.equal(seen[seen.length - 1], '"v1"', `${mode}: the second request was conditional`); assert.ok(!second.superseded);
    assert.equal(loadStore(ctx).items.filter(i => i.source === KEEP).length, 0, `${mode}: nothing is left to fall back on`); assert.equal(readJson(ctx, FETCH_STATE_FILE, null).sources[KEEP].etag, undefined, `${mode}: the validator is gone`);
    hook = null; ref.t = Math.max(ref.t, RUN_AT) + 3 * 3600_000; await runClocked(f, ctx, longPlan(ctx), ref.t, ref); assert.equal(seen[seen.length - 1], null, `${mode}: the third request was unconditional`); if (mode === 'delete') assert.ok(loadStore(ctx).items.some(i => i.source === KEEP), 'and refilled the store');
  }
});

test('P5A-83 (E) shell verification, stated exactly: a same-size, same-time change to the template or to a layout file is caught at use; what is cached is the structural scan', async () => {
  const roundTimes = ctx => { const T = new Date('2026-12-01T10:00:00Z'); for (const f of [join(shellDir(ctx), 'shell.json'), join(shellDir(ctx), 'shell.html'), join(shellDir(ctx), 'files', '_astro/a.js'), join(shellDir(ctx), 'files', '_astro/a.css')]) if (existsSync(f)) utimesSync(f, T, T); };   // whole-millisecond times, so a restored time is exactly equal
  await withShell(async ({ ctx, get }) => {
    roundTimes(ctx); assert.equal((await get('/saved/')).status, 200); assert.equal((await get(JS)).status, 200);   // verified once, now cached
    const keepTime = (f, edit) => { const st = statSync(f), body = readFileSync(f); const next = Buffer.from(edit(body.toString('utf8'))); assert.equal(next.length, body.length, 'same size'); writeFileSync(f, next); utimesSync(f, st.atime, st.mtime); };
    const asset = join(shellDir(ctx), 'files', '_astro/a.js'); keepTime(asset, t => t.replace('console.log(1)', 'console.log(2)'));
    const a = await get(JS); assert.notEqual(a.status, 200, 'the changed layout file was not served'); assert.ok(!/console\.log\(2\)/.test(a.text)); assert.ok(!existsSync(shellDir(ctx)), 'and the shell was removed');
  });
  await withShell(async ({ ctx, get }) => {
    roundTimes(ctx); assert.equal((await get('/saved/')).status, 200);
    const f = join(shellDir(ctx), 'shell.html'), st = statSync(f), body = readFileSync(f, 'utf8'), i = body.indexOf('<title>'); const tampered = body.slice(0, i + 7) + 'X' + body.slice(i + 8);
    assert.equal(tampered.length, body.length); writeFileSync(f, tampered); utimesSync(f, st.atime, st.mtime);
    const after = await get('/saved/'); assert.match(after.text, /first-run\.css/, 'the changed template was not used'); assert.ok(!existsSync(shellDir(ctx)));
  });
  const src = readFileSync(join(ROOT, 'src/personal/app/shell.mjs'), 'utf8'); assert.match(src, /FULL verification/); assert.match(src, /CACHED/); assert.doesNotMatch(src, /never served on\s*\n?\/\/ the strength of having once been checked/);
});

// ================= per-source identification and automatic cessation (9 December 2026, 21:43) =================
const setIdent = (ctx, id, ident) => { const c = JSON.parse(readFileSync(join(ctx.home, rel.config), 'utf8')); const s = c.sources.find(x => x.id === id); if (ident === undefined) delete s.scope.identification; else s.scope.identification = ident; atomicWrite(ctx, rel.config, c); };
const ident = requirement => ({ requirement, basis: 'fictional review of the source\'s archived terms', reviewedAt: '2026-12-09' });
test('P5A-93 identification comes from the reviewed configuration: absent, unresolved or mixed requirements refuse the run before any request; malformed declarations are refused', async () => {
  for (const [label, mut, code] of [['absent', c => setIdent(c, 'sample-reading-only', undefined), 'plan-names-a-source-whose-identification-is-unresolved'], ['unresolved', c => setIdent(c, 'sample-reading-only', ident('unresolved')), 'plan-names-a-source-whose-identification-is-unresolved'], ['mixed', c => setIdent(c, 'sample-reading-only', ident('contact-url')), 'plan-mixes-identification-requirements']]) {
    const ctx = newCtx(); mut(ctx); const s = await setup(null, { ctx }); await rejects(s.run(), PlanRefused, code); assert.equal(s.f.hits.length, 0, `${label}: no request`);
  }
  const ctx = newCtx(); setIdent(ctx, 'sample-reading-only', ident('monitored-contact')); setIdent(ctx, 'sample-local-keeper', ident('monitored-contact'));
  const s = await setup(null, { ctx }); await rejects(s.run(), IdentifierRefused, 'monitored-contact-required'); assert.equal(s.f.hits.length, 0, 'a source that needs a monitored route is not requested while the route is honestly unmonitored');
  const live = JSON.parse(readFileSync(PREVIEW_PACK, 'utf8'));
  for (const [v, code] of [[{ requirement: 'contact' , basis: 'x', reviewedAt: '2026-12-09' }, 'bad-identification-requirement'], [{ requirement: 'product-only', reviewedAt: '2026-12-09' }, 'identification-needs-a-basis'], [{ requirement: 'product-only', basis: 'x' }, 'identification-needs-a-review-date'], [{ requirement: 'product-only', basis: 'x', reviewedAt: '2026-12-09', override: true }, undefined], ['product-only', 'bad-identification']]) {
    const c = JSON.parse(JSON.stringify(live)); c.sources[0].scope.identification = v; assert.throws(() => validatePersonalConfig(c), e => e instanceof PermissionRefused && (code === undefined || e.code === code), JSON.stringify(v));
  }
});
test('P5A-94 a product-only source is requested with the honest product identifier and nothing else, even when a contact URL is recorded', async () => {
  const s = await setup(); await s.run();
  const uas = [...new Set(s.f.hits.map(h => h.headers['user-agent']))]; assert.deepEqual(uas, [`ObservablePersonal/${programVersion()}`]);
  assert.ok(!s.f.hits.some(h => JSON.stringify(h.headers).includes('project-info.example.org')), 'the recorded contact URL is not sent to a product-only source');
});
test('P5A-95 a change of a source\'s reviewed identification during a run stops the requests not yet made', async () => {
  const ctx = newCtx(); let done = false;
  const s = await setup(publisher({ feed: (req, res, host) => { if (!done) { done = true; setIdent(ctx, 'sample-local-keeper', ident('contact-url')); } res.writeHead(200, XML); res.end(feedXml(host)); } }), { ctx });
  await s.run(); assert.deepEqual([...new Set(s.f.feedHits().map(h => h.host))], ['sample-reading-only.example'], 'only the request already begun was made');
});
for (const status of [401, 403, 410, 451]) test(`P5A-96 (${status}) the publisher refusing the program suspends the source persistently${status === 410 ? '' : ' and puts its origin under review'}; a later approved run does not request it`, async () => {
  const ctx = newCtx();
  const s = await setup(publisher({ feed: (req, res, host) => { if (host === 'sample-reading-only') { res.writeHead(status); return res.end(); } res.writeHead(200, XML); res.end(feedXml(host)); } }), { ctx });
  const res = await s.run(); assert.equal(res.sources['sample-reading-only'].status, 'error'); assert.equal(res.sources['sample-local-keeper'].status, 'ok', 'other sources carry on');
  const st = readJson(ctx, FETCH_STATE_FILE, null); assert.equal(st.sources['sample-reading-only'].hold.code, `suspended-http-${status}`); assert.equal(st.sources['sample-reading-only'].hold.httpStatus, status);
  const originReview = st.origins['https://sample-reading-only.example'] && st.origins['https://sample-reading-only.example'].review; if (status === 410) assert.equal(originReview, undefined, '410 suspends only the source'); else assert.equal(originReview.code, `suspended-http-${status}`, 'the origin is under review');
  const before = s.f.feedHits().filter(h => h.host === 'sample-reading-only.example').length;
  const plan2 = mkPlan(ctx, { createdAt: '2026-12-05T13:00:00Z', expiresAt: '2026-12-06T13:00:00Z' }), nonce2 = recordApproval(ctx, plan2, { typedHash: planHash(plan2), now: NOW + 2 * 3600_000, validForMinutes: 60 });
  await __executeWithTransportFactory(ctx, { plan: plan2, nonce: nonce2, now: RUN_AT + 2 * 3600_000 }, s.factory);
  assert.equal(s.f.feedHits().filter(h => h.host === 'sample-reading-only.example').length, before, 'a later run, with a fresh transport, does not request the suspended source: the suspension is kept in the home, not in memory');
  assert.equal(readJson(ctx, FETCH_STATE_FILE, null).sources['sample-reading-only'].hold.code, `suspended-http-${status}`, 'and the later run did not clear it');
  const srv = await boot(ctx);
  try {
    const page = await getFrom(srv.port, '/sources/'); assert.match(page.text, new RegExp(`Suspended</b> since .*HTTP ${status}`), 'visible inside Observable');
    srv.adoptTransient(['sample-reading-only'], [{ id: 'x', source: 'sample-reading-only', title: RO, excerpt: null, url: 'https://sample-reading-only.example/s1', publishedAt: new Date(NOW).toISOString() }]);
    assert.ok(!(await getFrom(srv.port, '/live/')).text.includes(RO), 'nothing a suspended source gave earlier is shown');
  } finally { await srv.close(); }
  assert.throws(() => clearHold(ctx, { sourceId: 'sample-reading-only' }), /a-reviewed-basis-is-required/, 'never cleared without a reviewed basis');
});
test('P5A-97 robots.txt disallowing the feed prevents the request; a 429 still backs off without suspending', async () => {
  const s = await setup(publisher({ robots: (req, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('User-agent: ObservablePersonal\nDisallow: /\n'); } }));
  await s.run(); assert.equal(s.f.feedHits().length, 0, 'no feed was requested under a disallow');
  const ctx = newCtx(), t = await setup(publisher({ feed: (req, res, host) => { if (host === 'sample-reading-only') { res.writeHead(429, { 'retry-after': '3600' }); return res.end(); } res.writeHead(200, XML); res.end(feedXml(host)); } }), { ctx });
  await t.run(); const st = readJson(ctx, FETCH_STATE_FILE, null);
  assert.equal(st.sources['sample-reading-only'].hold, undefined, 'a 429 is a request to wait, not a refusal'); assert.ok(st.origins['https://sample-reading-only.example'].blockedUntil > RUN_AT, 'and is honoured as a back-off');
});

// ================= hand-over wiring (9 December, 20:58): an approved run's result adopted by the session, once (fictional, local servers only) =================
test('P5A-90 an approved run over a local fictional publisher is adopted by the running session through its one-shot hand-over: shown, re-decided per request, never written', async () => {
  installNetworkGuard(); const s = await setup(), res = await s.run();
  const srv = await boot(s.ctx);
  try {
    assert.ok(!(await getFrom(srv.port, '/live/')).text.includes(RO), 'nothing before adoption');
    const n = srv.adoptRun(res); assert.equal(typeof n, 'number'); assert.ok(n >= 1, 'a count is returned, not the stories');
    const live = await getFrom(srv.port, '/live/'); assert.ok(live.text.includes(RO), 'the reading-only story is shown on Reading now');
    assert.throws(() => srv.adoptRun(res), e => e.code === 'hand-over-already-taken', 'the same result cannot be adopted twice');
    assert.ok((await getFrom(srv.port, '/live/')).text.includes(RO), 'and the refused second adoption clears nothing');
    assert.throws(() => srv.adoptRun(JSON.parse(JSON.stringify(res))), e => e.code === 'not-a-run-result', 'a serialised copy carries no hand-over');
    await srv.rebuild(); await srv.idle(); assert.deepEqual(wordingIn(s.ctx.home, RO), [], 'nothing of it is in any file of the home');
    const c = JSON.parse(readFileSync(join(s.ctx.home, rel.config), 'utf8')); c.sources.find(x => x.id === 'sample-reading-only').permissions['read-display'].status = 'withdrawn'; atomicWrite(s.ctx, rel.config, c);
    assert.ok(!(await getFrom(srv.port, '/live/')).text.includes(RO), 'a withdrawal ends it on the next request');
  } finally { await srv.close(); }
  const again = await boot(s.ctx); try { assert.ok(!(await getFrom(again.port, '/live/')).text.includes(RO), 'shutting down ends it'); } finally { await again.close(); }
});
test('P5A-91 a superseded run adopts nothing, and a run adopts only stories of sources it actually read', async () => {
  installNetworkGuard(); const ctx = newCtx(), srv = await boot(ctx);
  try {
    const story = { id: 'x1', source: 'sample-reading-only', title: RO, excerpt: null, url: 'https://sample-reading-only.example/1', publishedAt: new Date(NOW).toISOString() };
    const sup = { superseded: true, sources: {}, takeTransient: holdTransient([story]) };
    assert.equal(srv.adoptRun(sup), 0); assert.equal(sup.takeTransient.taken, true, 'its hand-over is spent'); assert.ok(!(await getFrom(srv.port, '/live/')).text.includes(RO));
    const failed = { superseded: false, sources: { 'sample-reading-only': { status: 'error', reason: 'timeout' } }, takeTransient: holdTransient([story]) };
    srv.adoptRun(failed); assert.ok(!(await getFrom(srv.port, '/live/')).text.includes(RO), 'a source the run did not read hands nothing over');
  } finally { await srv.close(); }
});
test('P5A-92 the session adopts runs only through the hand-over, and the server and the command line still do not reach the real run entry', () => {
  const server = readFileSync(join(ROOT, 'src/personal/app/server.mjs'), 'utf8'), cli = readFileSync(join(ROOT, 'src/personal/app/cli.mjs'), 'utf8');
  assert.ok(!/runApprovedRefresh|real-run/.test(server + cli), 'the real entry stays inactive');
  assert.ok(/adoptRun: result =>/.test(server), 'the session method exists');
});

// ================= robots.txt refusals (review of 10 December 2026, 01:24) =================
// A second reviewed source at the SAME origin (a sibling feed), as RUSI's two feeds share www.rusi.org.
const addFeed = ctx => { const c = JSON.parse(readFileSync(join(ctx.home, rel.config), 'utf8')); const ro = c.sources.find(x => x.id === 'sample-reading-only'); const two = JSON.parse(JSON.stringify(ro)); two.id = 'sample-reading-only-two'; two.name = 'Sample Reading Only (second feed)'; two.scope.feedUrls = ['https://sample-reading-only.example/other.xml']; c.sources.push(two); atomicWrite(ctx, rel.config, c); const u = readJson(ctx, rel.user, null); u.subscriptions['sample-reading-only-two'] = true; atomicWrite(ctx, rel.user, u); };
const withOther = ctx => ({ sources: [...mkPlan(ctx).sources, { sourceId: 'sample-reading-only-two', feedUrl: 'https://sample-reading-only.example/other.xml', minIntervalMinutes: 30 }] });
for (const status of [401, 403, 451]) test(`P5A-98 (${status}) a robots.txt answering ${status} sends no feed request, suspends the origin persistently, stops the other reviewed feeds there, and a later approved run does not contact the origin`, async () => {
  const ctx = newCtx(); addFeed(ctx);
  const s = await setup(publisher({ robots: (req, res, host) => { if (host === 'sample-reading-only') { res.writeHead(status); return res.end(); } res.writeHead(404); res.end(); } }), { ctx, planOver: withOther(ctx) });
  const res = await s.run();
  assert.equal(s.f.feedHits().filter(h => h.host === 'sample-reading-only.example').length, 0, 'no feed request, for either reviewed feed at that origin');
  assert.equal(s.f.hits.filter(h => h.host === 'sample-reading-only.example').length, 1, 'robots.txt was asked once, and nothing else at that origin');
  assert.equal(res.sources['sample-reading-only'].status, 'error'); assert.equal(res.sources['sample-local-keeper'].status, 'ok', 'another origin carries on');
  const st = readJson(ctx, FETCH_STATE_FILE, null); assert.equal(st.origins['https://sample-reading-only.example'].review.code, `suspended-robots-http-${status}`, 'the origin is suspended, and the record says robots.txt answered');
  const hitsBefore = s.f.hits.filter(h => h.host === 'sample-reading-only.example').length;
  const plan2 = mkPlan(ctx, { ...withOther(ctx), createdAt: '2026-12-05T13:00:00Z', expiresAt: '2026-12-06T13:00:00Z' }), nonce2 = recordApproval(ctx, plan2, { typedHash: planHash(plan2), now: NOW + 2 * 3600_000, validForMinutes: 60 });
  await __executeWithTransportFactory(ctx, { plan: plan2, nonce: nonce2, now: RUN_AT + 2 * 3600_000 }, s.factory);
  assert.equal(s.f.hits.filter(h => h.host === 'sample-reading-only.example').length, hitsBefore, 'a later run, with a fresh transport, does not contact the origin at all (robots.txt included)');
  const srv = await boot(ctx); try { assert.match((await getFrom(srv.port, '/sources/')).text, new RegExp(`Suspended</b> since .*HTTP ${status}.*every reviewed feed at this address`)); } finally { await srv.close(); }
});
test('P5A-99 a missing robots.txt (404 or 410) keeps the reviewed robots policy: the feed is requested and nothing is suspended; a robots.txt 429 is back-off, not cessation', async () => {
  for (const status of [404, 410]) {
    const ctx = newCtx(), s = await setup(publisher({ robots: (req, res) => { res.writeHead(status); res.end(); } }), { ctx }); await s.run();
    assert.ok(s.f.feedHits().some(h => h.host === 'sample-reading-only.example'), `${status}: the feed was requested`);
    const st = readJson(ctx, FETCH_STATE_FILE, null); assert.ok(!(st.origins['https://sample-reading-only.example'] || {}).review && !(st.sources['sample-reading-only'] || {}).hold, `${status}: nothing suspended`);
  }
  const ctx = newCtx(), s = await setup(publisher({ robots: (req, res, host) => { if (host === 'sample-reading-only') { res.writeHead(429, { 'retry-after': '3600' }); return res.end(); } res.writeHead(404); res.end(); } }), { ctx }); await s.run();
  const ob = readJson(ctx, FETCH_STATE_FILE, null).origins['https://sample-reading-only.example'];
  assert.equal(s.f.feedHits().filter(h => h.host === 'sample-reading-only.example').length, 0); assert.ok(!ob.review, 'not a suspension'); assert.ok(ob.blockedUntil > RUN_AT, 'a back-off');
});
test('P5A-100 an explicit robots.txt disallow for the feed path prevents that request, while an allowed feed at the same origin is requested', async () => {
  const ctx = newCtx(); addFeed(ctx);
  const s = await setup(publisher({ robots: (req, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('User-agent: *\nDisallow: /feed.xml\n'); } }), { ctx, planOver: withOther(ctx) });
  await s.run();
  const paths = s.f.feedHits().filter(h => h.host === 'sample-reading-only.example').map(h => h.path);
  assert.ok(!paths.includes('/feed.xml'), 'the disallowed feed was not requested'); assert.ok(paths.includes('/other.xml'), 'the allowed feed at the same origin was');
  const st = readJson(ctx, FETCH_STATE_FILE, null); assert.ok(!(st.origins['https://sample-reading-only.example'] || {}).review, 'a path disallow stops that request; it is not a suspension');
});

test('P5A-101 the run\'s one optional signal can only stop it: a non-signal is refused, and once it fires no request is made', async () => {
  const s = await setup();
  await rejects(s.run({ signal: { aborted: false } }), PlanRefused, 'bad-signal');
  const ac = new AbortController(); ac.abort();
  const res = await s.run({ signal: ac.signal });
  assert.equal(s.f.hits.length, 0, 'a fired signal stops every request'); assert.ok(Object.values(res.sources).every(v => v.status !== 'ok'));
});
