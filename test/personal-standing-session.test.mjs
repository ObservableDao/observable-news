// PR 2: the everyday Refresh in the actual session (server.mjs) on the offline seam: the collection lock around it, progressive hand-over with gate 4,
// the withdraw control and its abort, the owner challenge, two sessions on one home, and that a standing session never touches a trial approval.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { source, standingHome, fictionalNetwork, fakeRunner, cli, proposalFile } from './standing-refresh-support.mjs';
import { __startRealSessionForTests } from '../src/personal/app/real-session.mjs';
import { __runStandingForTests } from '../src/personal/app/real-run.mjs';
import { createTransportCore } from '../src/personal/app/real-transport.mjs';
import { withdrawStanding } from '../src/personal/app/standing-ledger.mjs';
import { inspectCollectionLock } from '../src/personal/app/collection-lock.mjs';
import { APPROVALS_FILE } from '../src/personal/app/run-plan.mjs';
import { installNetworkGuard } from '../src/personal/app/guard.mjs';

installNetworkGuard();
// The session, with the standing entry's offline seam: an in-process fictional network, a clock that moves with the spacing waits.
async function standingSession(ctx, net, { wrap = o => o } = {}) {
  let c = null; const clock = () => (c === null ? (c = Date.now() + 1000) : c);
  return __startRealSessionForTests(ctx, { standingEntry: (x, o) => __runStandingForTests(x, wrap({ ...o, now: clock, transportFactory: a => createTransportCore({ ...a, fetchImpl: net.fetchImpl, sleep: async ms => { clock(); c += ms; } }) })), runner: fakeRunner(), log: () => {} });
}
const req = (s, path, { method = 'GET', body, token = true } = {}) => new Promise((ok, bad) => {
  const data = body === undefined ? null : JSON.stringify(body);
  const q = http.request({ host: '127.0.0.1', port: s.port, method, path, headers: { host: `127.0.0.1:${s.port}`, ...(method === 'POST' ? { origin: `http://127.0.0.1:${s.port}`, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', ...(token ? { 'x-obs-token': s.token } : {}) } : {}) } }, m => { let b = ''; m.on('data', d => (b += d)); m.on('end', () => ok({ status: m.statusCode, text: b })); });
  q.on('error', bad); if (data) q.write(data); q.end();
});
const until = async (f, ms = 20_000) => { const t0 = Date.now(); while (!(await f())) { if (Date.now() - t0 > ms) throw new Error('timed out'); await new Promise(r => setTimeout(r, 20)); } };

test('SS-1 a standing session: opening makes no request; Refresh collects origin by origin under the collection lock, hands each over as it finishes, reports timings, and releases the lock', async () => {
  const h = await standingHome([source('alpha', { host: 'one.example' }), source('beta', { host: 'two.example' })]);
  const net = fictionalNetwork(), s = await standingSession(h.ctx, net);
  try {
    await new Promise(r => setTimeout(r, 300)); await s.idle();
    assert.equal(net.log.length, 0, 'opening made no request');
    assert.match((await req(s, '/sources/')).text, /data-session-mode="standing"[\s\S]*Standing approval: active since/);
    const r = JSON.parse((await req(s, '/api/refresh', { method: 'POST', body: {} })).text); await s.idle();
    assert.equal(r.status, 'ok', JSON.stringify(r)); assert.equal(net.log.length, 4);
    const st = JSON.parse((await req(s, '/api/state')).text);
    assert.equal(st.mode, 'standing'); assert.equal(st.adopted, 2); assert.equal(st.lastAttempt.kind, 'ok');
    assert.ok(Number.isFinite(st.lastAttempt.timings.firstReadableMs) && Number.isFinite(st.lastAttempt.timings.collectionMs));
    const live = (await req(s, '/live/')).text; for (const host of ['one.example', 'two.example']) assert.ok(live.includes(`Fictional story from ${host.split('.')[0]}`) || live.includes(`Fictional story from ${host}`), host);
    assert.equal((await inspectCollectionLock(h.ctx)).state, 'free', 'released when the Refresh ended');
    // the owner challenge: read-only, no token, and only ever about this session's own current lock
    const ch = JSON.parse((await req(s, '/api/collection-owner?ownerId=' + 'a'.repeat(32))).text); assert.deepEqual(ch, { instance: s.instance, homeId: h.ctx.homeId, holding: false });
    assert.equal((await req(s, '/api/standing/withdraw', { method: 'POST', body: { sourceId: 'alpha' }, token: false })).status, 403, 'the withdraw control needs the session token');
  } finally { await s.close(); }
});

test('SS-2 gate 4: an approval withdrawn after its batch committed but before the hand-over shows nothing of it; the other origin is shown', async () => {
  const h = await standingHome([source('alpha', { host: 'one.example' }), source('beta', { host: 'two.example' })]);
  const net = fictionalNetwork();
  const s = await standingSession(h.ctx, net, { wrap: o => ({ ...o, onBatch: async b => { if (b.sources.alpha) await withdrawStanding(h.ctx, 'alpha', { by: 'command' }); return o.onBatch(b); } }) });
  try {
    await req(s, '/api/refresh', { method: 'POST', body: {} }); await s.idle();
    const live = (await req(s, '/live/')).text;
    assert.ok(!live.includes('Fictional story from one'), 'nothing of the withdrawn source'); assert.ok(live.includes('Fictional story from two'));
  } finally { await s.close(); }
});

test('SS-3 the withdraw control cancels that source\'s request on the wire; a withdrawal from another window after the hand-over removes its stories at the next page load', async () => {
  const h = await standingHome([source('alpha', { host: 'one.example' }), source('beta', { host: 'two.example' })]);
  const net = fictionalNetwork(url => (url === 'https://two.example/feed.xml' ? { stall: true } : {}));
  const s = await standingSession(h.ctx, net);
  try {
    const pressed = req(s, '/api/refresh', { method: 'POST', body: {} });
    await until(() => net.log.some(e => e.url === 'https://two.example/feed.xml' && e.answeredAt !== null));
    const w = JSON.parse((await req(s, '/api/standing/withdraw', { method: 'POST', body: { sourceId: 'beta' } })).text); assert.equal(w.ok, true);
    const r = JSON.parse((await pressed).text); await s.idle();
    assert.equal(r.outcomes.beta.outcome, 'cancelled'); assert.equal(r.outcomes.beta.reason, 'approval-withdrawn');
    assert.ok(net.log.find(e => e.url === 'https://two.example/feed.xml').aborted, 'the body on the wire was aborted');
    assert.ok((await req(s, '/live/')).text.includes('Fictional story from one'));
    await withdrawStanding(h.ctx, 'alpha', { by: 'command' });   // as the command line in another window
    assert.ok(!(await req(s, '/live/')).text.includes('Fictional story from one'), 'gone at the next page load');
    assert.match((await req(s, '/sources/')).text, /Standing approval withdrawn/);
  } finally { await s.close(); }
});

test('SS-4 two sessions on one home in one process: while one collects, the other\'s Refresh is refused and sends nothing; the holder answers its challenge for its own lock (two processes: CL-5)', async () => {
  const h = await standingHome([source('alpha', { host: 'one.example' })]);
  const net = fictionalNetwork(url => (url === 'https://one.example/feed.xml' ? { stall: true, latencyMs: 100 } : {}));
  const A = await standingSession(h.ctx, net), net2 = fictionalNetwork(), B = await standingSession(h.ctx, net2);
  try {
    const pressed = req(A, '/api/refresh', { method: 'POST', body: {} });
    await until(() => net.log.some(e => e.url === 'https://one.example/feed.xml'));
    const lk = await inspectCollectionLock(h.ctx); assert.equal(lk.state, 'held');
    const rec = JSON.parse(readFileSync(join(h.home, 'state/collection-lock', `${String(lk.epoch).padStart(12, '0')}.json`), 'utf8'));
    assert.equal(JSON.parse((await req(A, `/api/collection-owner?ownerId=${rec.ownerId}`)).text).holding, true, 'the holder confirms its own lock');
    assert.equal(JSON.parse((await req(B, `/api/collection-owner?ownerId=${rec.ownerId}`)).text).holding, false, 'another session never claims it');
    const rb = JSON.parse((await req(B, '/api/refresh', { method: 'POST', body: {} })).text);
    assert.equal(rb.status, 'already-refreshing', 'two sessions in one process share this process\'s registry');
    assert.equal(net2.log.length, 0, 'the second session sent nothing');
    await A.close(); await pressed.catch(() => {});
  } finally { await A.close(); await B.close(); }
});

test('SS-5 a standing session never consumes, resets or uses a prepared single-use approval', async () => {
  const h = await standingHome([source('alpha', { host: 'one.example' })]);
  const p = await cli(['plan', '--home', h.home, '--file', proposalFile(h.dir, [source('alpha', { host: 'one.example' })])]); await cli(['approve', '--home', h.home, '--hash', p.r.hash]);
  const ledger = readFileSync(join(h.home, APPROVALS_FILE));
  const net = fictionalNetwork(), s = await standingSession(h.ctx, net);
  try { await req(s, '/api/refresh', { method: 'POST', body: {} }); await s.idle(); } finally { await s.close(); }
  assert.deepEqual(readFileSync(join(h.home, APPROVALS_FILE)), ledger, 'the trial ledger is byte for byte unchanged');
  assert.equal((await cli(['status', '--home', h.home])).r.approval, 'approved and unused');
});

test('SS-6 a source that keeps its stories: one build after the Refresh, its time and result reported apart from the collection (here the real-home snapshot refuses fictional stories by design, so the build fails while the collection succeeded)', async () => {
  const h = await standingHome([source('keeper', { host: 'keep.example', retained: true })]);
  const net = fictionalNetwork(), s = await standingSession(h.ctx, net);
  try {
    await s.idle();
    const r = JSON.parse((await req(s, '/api/refresh', { method: 'POST', body: {} })).text); await s.idle();
    assert.equal(r.status, 'ok', 'the collection succeeded'); assert.equal(r.counts.read, 1);
    assert.ok(Number.isFinite(r.timings.buildMs)); assert.equal(r.timings.buildOk, false, 'the build is reported separately');
    assert.ok(r.timings.totalMs >= r.timings.collectionMs);
    const st = JSON.parse((await req(s, '/api/state')).text);
    assert.match(st.error, /could not be rebuilt/); assert.match(st.status, /the pages could not be rebuilt/);
  } finally { await s.close(); }
});
