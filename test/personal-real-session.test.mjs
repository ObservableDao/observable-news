// The real Personal session, end to end, OFFLINE: a temporary real (non-preview) home with a live-shaped configuration of fictional sources, a local
// fictional publisher on loopback, and the approved run entry's own offline seam (the same execute() as runApprovedRefresh, with a transport over the
// local server). No real home is created, nothing reaches the internet, and the real entry stays unreachable from the command line.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, utimesSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { initPersonalHome } from '../src/product/context.mjs';
import { openHome, initPreviewHome, atomicWrite, readJson, loadStore, defaultUser, rel, PREVIEW_PACK, pathIn } from '../src/personal/app/home.mjs';
import { emptyStore } from '../src/personal/retention.mjs';
import { IDENTIFIER_RECORD } from '../src/personal/app/operator-id.mjs';
import { recordApproval, planHash } from '../src/personal/app/run-plan.mjs';
import { createTransportCore } from '../src/personal/app/real-transport.mjs';
import { __executeWithTransportFactory } from '../src/personal/app/real-run.mjs';
import { startRealSession, __startRealSessionForTests, SessionRefused } from '../src/personal/app/real-session.mjs';
import { startServer, __serveRealSession } from '../src/personal/app/server.mjs';
import { previewTransport, rssOf } from '../src/personal/app/feeds.mjs';
import { installNetworkGuard } from '../src/personal/app/guard.mjs';

installNetworkGuard();
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NOW = Date.UTC(2026, 11, 5, 12, 0, 0), RUN_AT = NOW + 60_000;
const RO_ID = 'sample-reading-only', RO2_ID = 'sample-reading-only-two', KEEP = 'sample-local-keeper';
const A = 'https://sample-reading-only.example/feed.xml', A2 = 'https://sample-reading-only.example/other.xml', B = 'https://sample-local-keeper.example/feed.xml';
const RO = 'Sample: story 1 from sample-reading-only', RO2 = 'Sample: story 2 from sample-reading-only';
const ID = { activatedAt: '2026-12-05T00:00:00Z', contactRouteMonitored: false };   // fictional test record: product-only identification, no contact route
const XML = { 'content-type': 'application/rss+xml; charset=utf-8' };
const NAV = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', 'sec-fetch-user': '?1', 'sec-fetch-site': 'none' };

// ---- a temporary REAL home (not a preview), holding a live-shaped configuration of the fictional sources ----
function realHome({ sibling = false } = {}) {
  const ctx = openHome(initPersonalHome(join(mkdtempSync(join(tmpdir(), 'obs-real-session-')), 'home'), { harness: true }));
  const c = JSON.parse(readFileSync(PREVIEW_PACK, 'utf8')); c.fictional = false; c.homeId = ctx.homeId; delete c.publicRecords;
  c.sources = c.sources.filter(s => s.id === RO_ID);   // the first pilot's shape: one reading-only source, nothing kept (a real snapshot refuses fixture-looking stories, by design)
  if (sibling) { const two = JSON.parse(JSON.stringify(c.sources[0])); two.id = RO2_ID; two.name = 'Sample Reading Only (second feed)'; two.scope.feedUrls = [A2]; c.sources.push(two); }   // like RUSI's two feeds at one origin
  for (const x of c.sources) { for (const k of ['fictional', 'items', 'case', 'sharedWithPublic', 'reusePublicEvidence']) delete x[k]; x.evidence = { termsArchive: { status: 'archived', sha256: 'a'.repeat(64), url: 'https://terms.example/x', retrievedAt: '2026-10-01' } }; x.scope.itemRestrictions = { mode: 'none-declared', basis: 'fictional review note' }; }
  atomicWrite(ctx, rel.config, c); atomicWrite(ctx, rel.user, { ...defaultUser(), subscriptions: { [RO_ID]: true, ...(sibling ? { [RO2_ID]: true } : {}) } }); atomicWrite(ctx, rel.store, emptyStore()); atomicWrite(ctx, rel.health, { sources: {}, lastSuccessfulRefresh: null });
  atomicWrite(ctx, IDENTIFIER_RECORD, ID);
  return ctx;
}
const editConfig = (ctx, fn) => { const c = JSON.parse(readFileSync(join(ctx.home, rel.config), 'utf8')); fn(id => c.sources.find(x => x.id === id)); atomicWrite(ctx, rel.config, c); };
const mkPlan = (ctx, at = NOW, sibling = false) => ({ version: 1, homeId: ctx.homeId, createdAt: new Date(at - 3600_000).toISOString(), expiresAt: new Date(at + 23 * 3600_000).toISOString(),
  sources: [{ sourceId: RO_ID, feedUrl: A, minIntervalMinutes: 30 }, ...(sibling ? [{ sourceId: RO2_ID, feedUrl: A2, minIntervalMinutes: 30 }] : [])],
  limits: { maxBytes: 200_000, timeoutMs: 2000, maxRedirects: 0, maxRequests: 10, defaultBackoffMinutes: 15, globalMinSpacingMs: 0, originBatchMinutes: 30 } });
const approve = (ctx, at = NOW, sibling = false) => { const plan = mkPlan(ctx, at, sibling); return { plan, nonce: recordApproval(ctx, plan, { typedHash: planHash(plan), now: at, validForMinutes: 60 }) }; };

// ---- a local fictional publisher ----
const servers = []; after(() => { for (const s of servers) { s.closeAllConnections?.(); s.close(); } });
async function fiction(over = null) {
  const hits = [];
  const server = http.createServer(async (req, res) => { hits.push({ host: req.headers.host, path: req.url }); if (over && await over(req, res)) return; if (req.url === '/robots.txt') { res.writeHead(404); return res.end(); } const id = String(req.headers.host).split('.')[0]; res.writeHead(200, XML); res.end(rssOf({ id, name: id }, [1, 2].map(i => ({ title: `Sample: story ${i} from ${id}`, link: `https://${id}.example/s${i}`, published: NOW - i * 60_000, summary: `Fictional summary ${i} from ${id}.` })))); });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); servers.push(server); const port = server.address().port;
  const connect = (url, { headers = {}, signal } = {}) => new Promise((resolve, reject) => { const u = new URL(url); const q = http.request({ host: '127.0.0.1', port, path: u.pathname + u.search, method: 'GET', headers: { ...headers, host: u.host }, agent: false, signal }, m => resolve({ status: m.statusCode, headers: { get: k => { const v = m.headers[k.toLowerCase()]; return v === undefined ? null : String(v); } }, body: m })); q.on('error', reject); q.end(); });
  return { hits, factory: args => createTransportCore({ ...args, fetchImpl: connect, sleep: async () => {} }) };
}
function fakeRunner() {
  return async (step, cwd) => {
    if (step === 'install') { mkdirSync(join(cwd, 'node_modules'), { recursive: true }); return; }
    const snap = JSON.parse(readFileSync(join(cwd, 'src/data/snapshot.json'), 'utf8'));
    if (step === 'astro') {
      const dist = join(cwd, 'dist'); mkdirSync(join(dist, 'latest'), { recursive: true }); mkdirSync(join(dist, '_astro'), { recursive: true });
      const body = (snap.items || []).map(i => `<p><a href="${i.url}">${i.title}</a></p>`).join('');
      for (const f of ['index.html', 'latest/index.html']) writeFileSync(join(dist, f), `<!doctype html><html><head><title>Home</title></head><body><main>${body}</main></body></html>`);
      writeFileSync(join(dist, '_astro/a.css'), 'body{margin:0}');
      writeFileSync(join(dist, '404.html'), '<!doctype html><html><head><title>Not found</title><link rel="stylesheet" href="/_astro/a.css"></head><body><nav><a href="/">Front page</a></nav><main><h1>Not found</h1></main></body></html>');
    }
    else if (step === 'pagefind') { const d = join(cwd, 'dist/pagefind/index'); mkdirSync(d, { recursive: true }); writeFileSync(join(cwd, 'dist/pagefind/pagefind.js'), 'x'); writeFileSync(join(d, 'en.pf_index'), 'x'); }
  };
}
const session = async (ctx, { approved, f, at = RUN_AT, logs = [] }) => __startRealSessionForTests(ctx, { approved, runEntry: (c, a) => __executeWithTransportFactory(c, { ...a, now: at }, f.factory), runner: fakeRunner(), now: () => at, log: l => logs.push(String(l)) });   // production defaults: no autoStart option
const req = (s, path, { method = 'GET', body, headers = {} } = {}) => new Promise((res, rej) => { const data = body === undefined ? null : JSON.stringify(body); const r = http.request({ host: '127.0.0.1', port: s.port, method, path, headers: { host: `127.0.0.1:${s.port}`, ...(data ? { 'content-type': 'application/json', 'x-obs-token': s.token, origin: `http://127.0.0.1:${s.port}` } : {}), ...headers } }, m => { const c = []; m.on('data', d => c.push(d)); m.on('end', () => res({ status: m.statusCode, headers: m.headers, text: Buffer.concat(c).toString('utf8') })); }); r.on('error', rej); if (data) r.write(data); r.end(); });
const homeFiles = d => { const out = []; (function walk(x) { for (const n of readdirSync(x)) { const p = join(x, n); if (statSync(p).isDirectory()) { if (n !== 'node_modules') walk(p); } else out.push(p); } })(d); return out; };
const wordingIn = (home, w) => homeFiles(home).filter(p => { try { return readFileSync(p, 'utf8').includes(w); } catch { return false; } });

test('RS-1 the safe production boundary: a real session refuses a preview home and any transport or extra option; the preview refuses a real home', async () => {
  const preview = initPreviewHome(join(mkdtempSync(join(tmpdir(), 'obs-rs-prev-')), 'home'), { harness: true }), ctx = realHome();
  await assert.rejects(startRealSession(preview, {}), e => e instanceof SessionRefused && e.code === 'a-real-session-never-uses-a-fictional-preview-home');
  for (const k of ['transport', 'runEntry', 'standingEntry', 'runStanding', 'fetchImpl', 'now', 'runner', 'sessionMode']) await assert.rejects(startRealSession(ctx, { [k]: () => {} }), e => e instanceof SessionRefused && /unknown-option/.test(e.code), k);
  // PR 2: the mode is required and is exactly 'standing' or 'trial'; a standing session takes no single-use approval
  for (const mode of [undefined, 'preview', 'both', () => {}]) await assert.rejects(startRealSession(ctx, { mode }), e => e instanceof SessionRefused && e.code === 'a-real-session-needs-a-mode', String(mode));
  await assert.rejects(startRealSession(ctx, { mode: 'standing', approved: { plan: {}, nonce: 'x' } }), e => e instanceof SessionRefused && e.code === 'a-standing-session-takes-no-single-use-approval');
  await assert.rejects(__serveRealSession(ctx, { runOnce: async () => null, transport: previewTransport(JSON.parse(readFileSync(PREVIEW_PACK)), JSON.parse(readFileSync(join(ROOT, 'fixtures/personal/preview-feeds.json'))), NOW) }), /takes no transport/);
  await assert.rejects(startServer(ctx, { transport: previewTransport(JSON.parse(readFileSync(PREVIEW_PACK)), JSON.parse(readFileSync(join(ROOT, 'fixtures/personal/preview-feeds.json'))), NOW) }), /only a fictional preview home/, 'the preview server still refuses a real home');
  const cli = readFileSync(join(ROOT, 'src/personal/app/cli.mjs'), 'utf8'); assert.ok(!/real-session|startRealSession|runApprovedRefresh/.test(cli), 'the command line cannot start a real session');
  const p = await startServer(preview, { transport: previewTransport(JSON.parse(readFileSync(PREVIEW_PACK)), JSON.parse(readFileSync(join(ROOT, 'fixtures/personal/preview-feeds.json'))), NOW), now: () => NOW, autoStart: false, runner: fakeRunner(), log: () => {} });
  try { await p.refresh(); await p.idle(); assert.equal((await req(p, '/live/')).status, 200, 'the fictional preview still works on its own'); } finally { await p.close(); }
});

test('RS-2 lifecycle: one authorised run, Reading now, the original destination, a saved link without wording, disablement, closing; nothing written', async () => {
  const ctx = realHome(), f = await fiction(), logs = [], s = await session(ctx, { approved: approve(ctx), f, logs });
  let firstResult = null;
  try {
    assert.ok(!(await req(s, '/live/')).text.includes(RO), 'nothing before the run');
    const r = await req(s, '/api/refresh', { method: 'POST', body: {} }); assert.equal(r.status, 200); assert.equal(JSON.parse(r.text).status, 'ok'); await s.idle();
    assert.deepEqual([...new Set(f.hits.map(h => h.host))], ['sample-reading-only.example'], 'only the plan\'s origin'); assert.deepEqual(f.hits.map(h => h.path), ['/robots.txt', '/feed.xml'], 'robots.txt, then the one feed');
    const live = await req(s, '/live/'); assert.ok(live.text.includes(RO) && live.text.includes(RO2), 'the reading-only stories are on Reading now');
    const attr = JSON.parse(readFileSync(join(ctx.home, rel.config), 'utf8')).sources[0].scope.attribution[0]; assert.equal(live.text.split('data-attribution>').length - 1, 2, 'the reviewed attribution beside each story'); assert.ok(live.text.includes(attr.replace(/&/g, '&amp;')));
    const n = f.hits.length; const again = JSON.parse((await req(s, '/api/refresh', { method: 'POST', body: {} })).text); assert.equal(again.status, 'no-approved-run'); assert.equal(f.hits.length, n, 'one approval, one run: no further request');
    const href = live.text.match(/href="(\/go\/[^"]+)"[^>]*>Sample: story 1 from sample-reading-only/)[1], key = decodeURIComponent(href.slice(4));
    const go = await req(s, href, { headers: NAV }); assert.equal(go.status, 302); assert.equal(go.headers.location, 'https://sample-reading-only.example/s1', 'the original destination, through the interface');
    assert.equal((await req(s, '/api/bookmark', { method: 'POST', body: { key, note: 'read later' } })).status, 200);
    const b = loadStore(ctx).bookmarks.find(x => x.itemId === key); assert.ok(b && b.url === 'https://sample-reading-only.example/s1' && b.note === 'read later'); assert.ok(!b.headline, 'a saved reading-only story keeps the link and the note, never the wording');
    assert.equal((await req(s, '/api/subscribe', { method: 'POST', body: { sourceId: RO_ID, on: false } })).status, 200);
    assert.ok(!(await req(s, '/live/')).text.includes(RO), 'disabling the source removes its stories at once');
    await s.rebuild(); await s.idle(); assert.ok(JSON.parse((await req(s, '/api/state')).text).generation, 'the site was rebuilt');
    assert.deepEqual(wordingIn(ctx.home, RO), [], 'no reading-only wording in any file: store, run record, health, snapshot, generated pages, search index');
    assert.ok(!(await req(s, '/api/state')).text.includes(RO), 'nor in the state endpoint'); assert.ok(!logs.join('\n').includes(RO), 'nor in any log line');
    const run = readdirSync(join(ctx.home, 'state/runs')); assert.equal(run.length, 1); assert.ok(!/Sample: story/.test(readFileSync(join(ctx.home, 'state/runs', run[0]), 'utf8')), 'the run record is content-free');
  } finally { await s.close(); }
  const t = await session(ctx, { approved: null, f }); try { assert.ok(!(await req(t, '/live/')).text.includes(RO2), 'closing ended every reading-only story'); } finally { await t.close(); }
  void firstResult;
});

test('RS-3 permission withdrawal ends the stories on the next request; content-equal-size-and-time changes still invalidate', async () => {
  const ctx = realHome(), f = await fiction(), s = await session(ctx, { approved: approve(ctx), f });
  try {
    await req(s, '/api/refresh', { method: 'POST', body: {} }); await s.idle(); assert.ok((await req(s, '/live/')).text.includes(RO));
    assert.ok(JSON.parse((await req(s, '/api/state')).text).generation, 'a site was built, so the interface state can be cached');
    // withdraw read-display by changing "confirmed" to "withdrawn" (the same length), then put the old modification time back: only the content changed
    const file = pathIn(ctx, rel.config), T = new Date(Date.UTC(2026, 11, 5, 11, 0, 0)); utimesSync(file, T, T);   // whole-second times (as on a coarse filesystem) can be restored exactly
    assert.ok((await req(s, '/live/')).text.includes(RO), 'the cached state is computed with this exact modification time');
    const before = statSync(file), orig = readFileSync(file, 'utf8');
    const at = orig.indexOf('"read-display"', orig.indexOf(`"${RO_ID}"`)), i = orig.indexOf('"confirmed"', at);
    const text = orig.slice(0, i) + '"withdrawn"' + orig.slice(i + 11); assert.equal(text.length, orig.length);
    writeFileSync(file, text); utimesSync(file, T, T); assert.equal(statSync(file).size, before.size); assert.equal(statSync(file).mtimeMs, before.mtimeMs, 'same size and the same modification time');
    assert.ok(!(await req(s, '/live/')).text.includes(RO), 'withdrawal is applied on the very next request');
  } finally { await s.close(); }
});

test('RS-4 stale or mismatched run results are never adopted: another session\'s, another home\'s, a copy, or an earlier one', async () => {
  const ctxA = realHome(), ctxB = realHome(), f = await fiction();
  const resA = await __executeWithTransportFactory(ctxA, { ...approve(ctxA), now: RUN_AT }, f.factory);
  const s = await session(ctxB, { approved: null, f });
  try {
    assert.throws(() => s.adoptRun(resA), e => e.code === 'result-not-from-this-session', 'a result this session did not produce');
    assert.throws(() => s.adoptRun(JSON.parse(JSON.stringify(resA))), e => e.code === 'result-not-from-this-session', 'a copy');
    assert.ok(!(await req(s, '/live/')).text.includes(RO), 'nothing was adopted');
  } finally { await s.close(); }
  // the same home, a result produced before this session started (by an earlier session's run)
  const early = await session(ctxA, { approved: null, f, at: RUN_AT + 3600_000 });
  try { assert.throws(() => early.adoptRun(resA), e => e.code === 'result-not-from-this-session'); } finally { await early.close(); }
  assert.equal(resA.homeId, ctxA.homeId, 'a run result carries its home, content-free');
});

test('RS-5 a source suspended by its publisher\'s answer in the real session shows nothing it gave earlier and is shown as suspended', async () => {
  const ctx = realHome(), f = await fiction(), s = await session(ctx, { approved: approve(ctx), f });
  try {
    await req(s, '/api/refresh', { method: 'POST', body: {} }); await s.idle(); assert.ok((await req(s, '/live/')).text.includes(RO));
    const st = readJson(ctx, 'state/fetch-state.json', {}); st.sources[RO_ID] = { ...(st.sources[RO_ID] || {}), hold: { code: 'suspended-http-403', httpStatus: 403, at: new Date(RUN_AT).toISOString() } }; atomicWrite(ctx, 'state/fetch-state.json', st);
    assert.ok(!(await req(s, '/live/')).text.includes(RO), 'cleared from Reading now'); assert.match((await req(s, '/sources/')).text, /Suspended<\/b> since/);
  } finally { await s.close(); }
});

const usedApprovals = ctx => Object.keys((readJson(ctx, 'state/approvals.json', { used: {} }) || {}).used || {}).length;
test('RS-6 opening the real session with its production defaults makes no request and spends no approval; it builds the pages if there are none', async () => {
  const ctx = realHome(), f = await fiction(), s = await session(ctx, { approved: approve(ctx), f });
  try {
    await new Promise(r => setTimeout(r, 300)); await s.idle();
    assert.equal(f.hits.length, 0, 'no request at all on opening'); assert.equal(usedApprovals(ctx), 0, 'the approval is not spent by opening');
    const st = JSON.parse((await req(s, '/api/state')).text); assert.ok(st.generation, 'the pages were built from the existing state'); assert.equal(st.lastAttempt, null);
    assert.equal((await req(s, '/live/')).status, 200);
  } finally { await s.close(); }
  await assert.rejects(__startRealSessionForTests(ctx, { approved: null, runEntry: async () => null, autoStart: true }), e => e instanceof SessionRefused && e.code === 'a-real-session-never-refreshes-on-opening');
  await assert.rejects(startRealSession(ctx, { autoStart: true }), e => e instanceof SessionRefused);
});

test('RS-7 closing during collection: the request in flight is aborted, no later request is made, nothing is adopted late, and the approval stays spent', async () => {
  const ctx = realHome({ sibling: true }); let release; const held = new Promise(r => { release = r; }); let aborted = false;
  const f = await fiction(async (req, res) => { if (req.url === '/feed.xml') { res.on('close', () => { if (!res.writableEnded) aborted = true; }); await Promise.race([held, new Promise(r => setTimeout(r, 3000))]); if (!res.destroyed) { res.writeHead(200, XML); res.end(rssOf({ id: 'sample-reading-only', name: 'x' }, [{ title: RO, link: 'https://sample-reading-only.example/s1', published: NOW - 60_000 }])); } return true; } return false; });
  const s = await session(ctx, { approved: approve(ctx, NOW, true), f });
  const running = req(s, '/api/refresh', { method: 'POST', body: {} }).catch(() => null);
  const t0 = Date.now(); while (!f.hits.some(h => h.path === '/feed.xml') && Date.now() - t0 < 5000) await new Promise(r => setTimeout(r, 10));
  assert.ok(f.hits.some(h => h.path === '/feed.xml'), 'the first feed request is in flight');
  await s.close(); await running; await new Promise(r => setTimeout(r, 500)); release(); await new Promise(r => setTimeout(r, 100));   // the publisher would answer only after the session closed
  assert.ok(aborted, 'the request in flight was aborted');
  assert.ok(!f.hits.some(h => h.path === '/other.xml'), 'no later request was made after closing');
  assert.equal(usedApprovals(ctx), 1, 'the interrupted approval stays spent');
  assert.throws(() => s.adoptRun({}), e => e.code === 'session-closed', 'a closed session adopts nothing');
  const t = await session(ctx, { approved: null, f }); try { assert.ok(!(await req(t, '/live/')).text.includes(RO), 'nothing from the interrupted run is shown anywhere'); } finally { await t.close(); }
  assert.deepEqual(wordingIn(ctx.home, RO), [], 'and nothing of it was written');
});

test('RS-8 the refresh status is honest: complete failure, partial success with a suspension, and the last attempt kept apart from the last success', async () => {
  const ctx = realHome({ sibling: true });
  const fail = await fiction(async (req, res) => { if (req.url !== '/robots.txt') { res.writeHead(500); res.end(); return true; } return false; });
  const s = await session(ctx, { approved: approve(ctx, NOW, true), f: fail });
  try {
    const r = JSON.parse((await req(s, '/api/refresh', { method: 'POST', body: {} })).text); await s.idle();
    assert.equal(r.status, 'failed'); assert.equal(r.ok, 0);
    const st = JSON.parse((await req(s, '/api/state')).text); assert.equal(st.lastSuccessfulRefresh, null, 'not described as a successful refresh'); assert.equal(st.lastAttempt.kind, 'failed');
    const page = (await req(s, '/sources/')).text; assert.match(page, /Not refreshed successfully yet\. Last attempt .*: not successful \(2 failed\)/); assert.match(page, /No source could be read in this refresh/);
  } finally { await s.close(); }
  const ctx2 = realHome({ sibling: true });
  const part = await fiction(async (req, res) => { if (req.url === '/other.xml') { res.writeHead(410); res.end(); return true; } return false; });
  const t = await session(ctx2, { approved: approve(ctx2, NOW, true), f: part });
  try {
    const r = JSON.parse((await req(t, '/api/refresh', { method: 'POST', body: {} })).text); await t.idle();
    assert.equal(r.status, 'partial'); assert.equal(r.ok, 1); assert.equal(r.suspended, 1);
    const st = JSON.parse((await req(t, '/api/state')).text); assert.ok(st.lastSuccessfulRefresh, 'one source read: a successful refresh time'); assert.equal(st.lastAttempt.kind, 'partial');
    const page = (await req(t, '/sources/')).text; assert.match(page, /Last attempt .*: partly successful \(1 of 2 read, 1 suspended/); assert.match(page, /Suspended<\/b> since .*HTTP 410/);
  } finally { await t.close(); }
});
