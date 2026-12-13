// Review finding B for PR 2 (12 December 2026): a process ended while a request is in flight must leave the attempt recorded, so the publisher's
// intervals, the origin batch and the global spacing hold for the next collection. The child process (crash-child.mjs) is killed by this test while
// a fictional publisher on loopback holds its feed response open: no real network is involved.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { main, PLAN_FILE } from '../src/personal/app/cli-real.mjs';
import { openHome, readJson } from '../src/personal/app/home.mjs';
import { FETCH_STATE_FILE } from '../src/personal/app/fetch-state.mjs';
import { createTransportCore } from '../src/personal/app/real-transport.mjs';
import { __executeWithTransportFactory } from '../src/personal/app/real-run.mjs';
import { acquireCollectionLock } from '../src/personal/app/collection-lock.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const conf = { status: 'confirmed', basis: 'published-guidelines', clause: 'Fictional clause.', reviewedAt: '2026-10-01' }, pend = { status: 'pending', basis: 'none', clause: '' };
export const source = (id, host = `${id}.example`, path = 'feed.xml') => ({ id, name: `Fictional ${id}`, ownerGroup: id, sourceType: 'institution', sections: ['world'], homepage: `https://${host}/`,
  permissions: { 'read-display': conf, fetch: conf, transient: conf, store: pend, excerpt: pend, categorise: pend, group: pend, analyse: pend, images: pend },
  scope: { feedUrls: [`https://${host}/${path}`], linkHosts: [host], minRefreshMinutes: 60, attribution: [`Source: Fictional ${id}`], conditions: ['Fictional condition.'], itemRestrictions: { mode: 'none-declared', basis: 'fictional review note' }, identification: { requirement: 'product-only', basis: 'fictional identification basis', reviewedAt: '2026-10-01' } },
  evidence: { termsArchive: { status: 'archived', sha256: 'a'.repeat(64), url: `https://${host}/terms`, retrievedAt: '2026-10-01' }, writtenPermission: { status: 'not-requested' } } });
const proposal = (dir, sources, name) => { const urls = sources.map(s => s.scope.feedUrls[0]); const f = join(dir, name); writeFileSync(f, JSON.stringify({ product: 'personal', kind: 'proposed-inactive-real-configuration', version: 1, configuration: { product: 'personal', kind: 'personal-permissions', version: 1, fictional: false, homeId: 'a'.repeat(24), sources }, firstRunPlan: { version: 1, homeId: 'x', createdAt: 'x', expiresAt: 'x', sources: sources.map(s => ({ sourceId: s.id, feedUrl: s.scope.feedUrls[0], minIntervalMinutes: 60 })), limits: { maxBytes: 2_097_152, timeoutMs: 20_000, maxRedirects: 0, maxRequests: urls.length + new Set(urls.map(u => new URL(u).origin)).size, defaultBackoffMinutes: 60, globalMinSpacingMs: 2000, originBatchMinutes: 60 } } })); return f; };
const cli = (argv, now = Date.now()) => main(argv, { env: {}, out: () => {}, now: () => now, harness: true, ask: async () => '' });

const servers = [];
after(() => { for (const s of servers) { s.closeAllConnections?.(); s.close(); } });
// A loopback publisher: robots.txt 404; a feed answers normally, or (stall) sends nothing and keeps the connection open.
// `headersOnly(req)` -> { status, headers }: send those headers, then hold the body open for ever (the headers are known; the fetch never finishes).
export async function publisher({ stall = () => false, headersOnly = () => null } = {}) {
  const hits = [];
  const server = http.createServer((req, res) => {
    hits.push({ host: req.headers.host, path: req.url, at: Date.now() });
    if (req.url === '/robots.txt') { res.writeHead(404); return res.end(); }
    if (stall(req)) return;   // the response never starts
    const h = headersOnly(req); if (h) { res.writeHead(h.status, h.headers || {}); res.write(' '); hits.push({ host: req.headers.host, path: req.url, headersSent: true, at: Date.now() }); return; }
    res.writeHead(200, { 'content-type': 'application/rss+xml' });
    res.end(`<?xml version="1.0"?><rss version="2.0"><channel><title>F</title><item><title>Fictional story</title><link>https://${String(req.headers.host).split(':')[0]}/s1</link><pubDate>${new Date(Date.now() - 60_000).toUTCString()}</pubDate></item></channel></rss>`);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); servers.push(server);
  const port = server.address().port;
  const connect = (url, { headers = {}, signal } = {}) => new Promise((resolve, reject) => {
    const u = new URL(url);
    const q = http.request({ host: '127.0.0.1', port, path: u.pathname + u.search, method: 'GET', headers: { ...headers, host: u.host }, agent: false, signal }, r => resolve({ status: r.statusCode, headers: { get: k => { const v = r.headers[k.toLowerCase()]; return v === undefined ? null : String(v); } }, body: r }));
    q.on('error', reject); q.end();
  });
  return { hits, port, connect };
}
export function killDuring(args, ready) {
  return new Promise((resolve, reject) => {
    const c = spawn(process.execPath, [join(ROOT, 'test/crash-child.mjs'), ...args], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let out = ''; c.stdout.on('data', d => (out += d)); c.stderr.on('data', d => (out += d));
    const t0 = Date.now();
    const poll = setInterval(() => { if (ready()) { clearInterval(poll); c.kill('SIGKILL'); } else if (Date.now() - t0 > 30_000) { clearInterval(poll); c.kill('SIGKILL'); reject(new Error(`the child never reached the point to interrupt:\n${out}`)); } }, 10);
    c.on('close', code => { clearInterval(poll); resolve({ code, out, pid: c.pid }); });
  });
}

test('CI-1 single-use trial: a process killed while its feed request is in flight leaves the attempt recorded (interval, origin batch, spacing), so a later run does not request that feed again within its interval', { timeout: 120_000 }, async () => {
  const A = source('alpha');
  const dir = mkdtempSync(join(tmpdir(), 'obs-crash-')), home = join(dir, 'personal');
  await cli(['init', '--home', home]); await cli(['configure', '--home', home, '--file', proposal(dir, [A], 'p.json')]); await cli(['identify', '--home', home, '--contact-route-monitored', 'no']);
  let feeds = 0; const pub = await publisher({ stall: req => req.url === '/feed.xml' && ++feeds === 1 });   // only the first feed request is held open
  const p = await cli(['plan', '--home', home, '--file', proposal(dir, [A], 'p1.json')]); await cli(['approve', '--home', home, '--hash', p.hash]);
  const killed = await killDuring(['trial', home, String(pub.port), 'hold-lock'], () => pub.hits.some(h => h.path === '/feed.xml'));
  assert.notEqual(killed.code, 0, 'the child was killed, not finished');
  const ctx = openHome(home), st = readJson(ctx, FETCH_STATE_FILE, null) || {};
  const rec = ((st.sources || {}).alpha) || {};
  assert.ok(Number.isFinite(rec.lastRequestAt), `the interrupted attempt is recorded before the request left: ${JSON.stringify(st)}`);
  assert.ok(Number.isFinite(st.lastWireAt), 'the global spacing is recorded');
  assert.ok(((st.origins || {})['https://alpha.example'] || {}).batchAt, 'the origin batch is recorded');
  // The killed process's collection lock is recovered (its process is provably gone), and the 'refresh' lock it left is cleared with it.
  const lock = await acquireCollectionLock(ctx, { instance: 'd'.repeat(16), port: 1, mode: 'trial' });
  assert.equal(lock.recovered, 'owner-process-gone');
  // Another run, prepared and approved separately, does not request that feed again within its interval.
  const before = pub.hits.filter(h => h.path === '/feed.xml').length;
  const p2 = await cli(['plan', '--home', home, '--file', proposal(dir, [A], 'p2.json')]); await cli(['approve', '--home', home, '--hash', p2.hash]);
  const saved = readJson(ctx, PLAN_FILE, null);
  const r = await __executeWithTransportFactory(ctx, { plan: saved.plan, nonce: saved.nonce, now: () => Date.now() }, a => createTransportCore({ ...a, fetchImpl: pub.connect }));
  assert.equal(pub.hits.filter(h => h.path === '/feed.xml').length, before, 'the feed was not requested again');
  assert.equal(r.sources.alpha.status, 'error'); assert.match(r.sources.alpha.reason, /interval-not-reached|origin-batch-interval-not-reached/);
  await lock.release();
});

test('CI-2 standing Refresh: a session process killed during a feed request leaves the attempt reserved and its collection lock; the lock is recovered (the owner is provably gone) and another manual Refresh does not request that feed again, while the other sources are collected', { timeout: 120_000 }, async () => {
  const { standingHome, source: src } = await import('./standing-refresh-support.mjs');
  const { __runStandingForTests } = await import('../src/personal/app/real-run.mjs');
  const { inspectCollectionLock } = await import('../src/personal/app/collection-lock.mjs');
  const h = await standingHome([src('alpha', { host: 'alpha.example' }), src('beta', { host: 'beta.example' })]);
  let held = 0; const pub = await publisher({ stall: req => req.headers.host === 'alpha.example' && req.url === '/feed.xml' && ++held === 1 });
  const killed = await killDuring(['standing', h.home, String(pub.port), 'hold-lock'], () => pub.hits.some(x => x.host === 'alpha.example' && x.path === '/feed.xml'));
  assert.notEqual(killed.code, 0);
  const st = readJson(h.ctx, FETCH_STATE_FILE, null);
  assert.ok(Number.isFinite(st.sources.alpha.reservedAt), 'the interrupted attempt is still marked as a reservation (nothing is claimed about an answer)');
  assert.equal((await inspectCollectionLock(h.ctx)).state, 'recoverable', 'the killed session\'s lock is provably abandoned');
  const lock = await acquireCollectionLock(h.ctx, { instance: 'e'.repeat(16), port: 1, mode: 'standing' });
  assert.equal(lock.recovered, 'owner-process-gone');
  const before = pub.hits.filter(x => x.host === 'alpha.example' && x.path === '/feed.xml').length;
  const out = await __runStandingForTests(h.ctx, { transportFactory: a => createTransportCore({ ...a, fetchImpl: pub.connect }) });
  await lock.release();
  assert.equal(pub.hits.filter(x => x.host === 'alpha.example' && x.path === '/feed.xml').length, before, 'alpha was not requested again within its interval');
  assert.equal(out.outcomes.alpha.outcome, 'not-due');
  assert.ok(['read', 'not-due'].includes(out.outcomes.beta.outcome), JSON.stringify(out.outcomes));
});

test('CI-3 (review of PR #65, finding D) a process killed after a 429 answer\'s headers arrived, its body still open: the Retry-After is already on disk, so the next Refresh respects it', { timeout: 120_000 }, async () => {
  const { standingHome, source: src } = await import('./standing-refresh-support.mjs');
  const { __runStandingForTests } = await import('../src/personal/app/real-run.mjs');
  const h = await standingHome([src('alpha', { host: 'alpha.example' })]);
  const pub = await publisher({ headersOnly: req => (req.url === '/feed.xml' ? { status: 429, headers: { 'retry-after': '7200', 'content-type': 'text/plain' } } : null) });
  // Killed half a second after the headers were sent (so the child has received them), while the body is still open (the fetch never completes).
  const killed = await killDuring(['standing', h.home, String(pub.port), 'hold-lock'], () => pub.hits.some(x => x.headersSent && Date.now() - x.at > 500));
  assert.notEqual(killed.code, 0, 'killed, not finished');
  const st = readJson(h.ctx, FETCH_STATE_FILE, null), until = st.origins['https://alpha.example'].blockedUntil;
  assert.ok(until >= Date.now() + 7000_000, `the publisher's Retry-After survived the crash: ${JSON.stringify(st.origins)}`);
  const lock = await acquireCollectionLock(h.ctx, { instance: 'f'.repeat(16), port: 1, mode: 'standing' });
  const before = pub.hits.filter(x => x.path === '/feed.xml' && !x.headersSent).length;
  const out = await __runStandingForTests(h.ctx, { transportFactory: a => createTransportCore({ ...a, fetchImpl: pub.connect }) });
  await lock.release();
  assert.equal(out.outcomes.alpha.outcome, 'not-due'); assert.match(out.outcomes.alpha.reason, /retry-after|interval/);
  assert.equal(pub.hits.filter(x => x.path === '/feed.xml' && !x.headersSent).length, before, 'not requested again');
});
