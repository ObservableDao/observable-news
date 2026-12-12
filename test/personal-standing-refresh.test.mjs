// PR 2: the everyday Refresh through standing approvals, on the offline seam with SIMULATED time (the timing matrix, the budget, fairness, the four
// gates, shutdown, repeated Refresh). The actual command line, production transport, approved connector and offline TLS cases are in
// personal-standing-network.test.mjs. No real network: the fictional network here is in-process.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { source, standingHome, fictionalNetwork, cli } from './standing-refresh-support.mjs';
import { __runStandingForTests, runStandingRefresh, STANDING_BUDGET, RUNS_DIR } from '../src/personal/app/real-run.mjs';
import { readJson, atomicWrite, rel } from '../src/personal/app/home.mjs';
import { withdrawStanding, readLedger } from '../src/personal/app/standing-ledger.mjs';
import { APPROVALS_FILE } from '../src/personal/app/run-plan.mjs';
import { findTrialEvidence } from '../src/personal/app/trial-eligibility.mjs';
import { FETCH_STATE_FILE } from '../src/personal/app/fetch-state.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// Run one standing Refresh on simulated time: mock timers drive setTimeout and Date; the loop advances them while real promise steps run between.
// Simulated time only moves forward across the Refreshes of one test file: each starts a minute after the previous one ended (or later, by `after`).
let simulatedUntil = 0;
async function simulate(ctx, net, { budget, onBatch, registerAbort, signal, during, after = 60_000 } = {}) {
  const T0 = Math.max(Date.now(), simulatedUntil + after);
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: T0 });
  const marks = { batches: [] };
  try {
    let done = false, out, err;
    const p = __runStandingForTests(ctx, { now: () => Date.now(), transportFactory: net.factory, budget, signal, registerAbort,
      onBatch: async res => { marks.batches.push({ at: Date.now() - T0, origin: res.standing.origin, sources: res.sources, transient: res.takeTransient().length, stored: res.retainedCount }); if (onBatch) await onBatch(res); } })
      .then(r => { out = r; }, e => { err = e; }).finally(() => { done = true; });
    let elapsed = 0;
    while (!done) {
      await new Promise(r => setImmediate(r));
      if (during) await during(elapsed);
      mock.timers.tick(5); elapsed += 5;
      if (elapsed > 600_000) throw new Error('simulated Refresh did not end within 10 simulated minutes');
    }
    await p;
    simulatedUntil = T0 + elapsed;
    if (err) throw err;
    return { out, marks, T0, log: net.log.map(e => ({ ...e, t: e.at - T0, end: e.answeredAt === null ? null : e.answeredAt - T0 })) };
  } finally { mock.timers.reset(); }
}
const feedsOf = (log, host) => log.filter(e => e.host === host && e.path !== '/robots.txt');
const near = (actual, expected, what, tol = 300) => assert.ok(Math.abs(actual - expected) <= tol, `${what}: ${actual} ms, expected about ${expected} ms`);
const report = (name, r) => {
  const reads = r.marks.batches.filter(b => b.transient > 0 || b.stored > 0).map(b => b.at);
  const line = { case: name, requests: r.log.length, firstReadableMs: reads.length ? Math.min(...reads) : null, finalReadingOnlyMs: reads.length ? Math.max(...reads) : null, collectionMs: r.out.collectionMs,
    outcomes: Object.fromEntries(Object.entries(r.out.outcomes).map(([k, v]) => [k, v.outcome + (v.reason ? `:${v.reason}` : '')])) };
  console.log(`TIMING ${JSON.stringify(line)}`);
  return line;
};

test('SR-1 two fast feeds on one origin (RUSI-shaped): 3 requests 2 s apart, both read, readable after about 4.2 s', async () => {
  const h = await standingHome([source('alpha', { host: 'one.example', path: 'a.xml' }), source('beta', { host: 'one.example', path: 'b.xml' })]);
  const net = fictionalNetwork(), r = await simulate(h.ctx, net);
  assert.deepEqual(r.log.map(e => e.path), ['/robots.txt', '/a.xml', '/b.xml']);
  near(r.log[1].t, 2000, 'second request'); near(r.log[2].t, 4000, 'third request');
  assert.deepEqual(Object.values(r.out.outcomes).map(o => o.outcome), ['read', 'read']);
  const L = report('two fast feeds, one origin', r); near(L.firstReadableMs, 4200, 'readable');
  assert.equal(r.out.requests, 3);
});

test('SR-2 five independent origins: one batch each, readable origin by origin (the first before the last origin is even requested), all within about 18 s', async () => {
  const S = [1, 2, 3, 4, 5].map(i => source(`src${i}`, { host: `o${i}.example` }));
  const h = await standingHome(S);
  const net = fictionalNetwork(), r = await simulate(h.ctx, net);
  assert.equal(r.log.length, 10); assert.equal(r.marks.batches.length, 5);
  const L = report('five independent origins', r);
  near(L.firstReadableMs, 2100, 'first origin readable'); near(L.finalReadingOnlyMs, 18_100, 'last origin readable');
  const lastOriginFirstRequest = r.log.filter(e => e.host === r.marks.batches[4].origin.replace('https://', ''))[0].t;
  assert.ok(r.marks.batches[0].at < lastOriginFirstRequest, 'SA-26: the first origin was readable before the last origin was requested');
  assert.ok(Object.values(r.out.outcomes).every(o => o.outcome === 'read'));
});

test('SR-3 a slow publisher (both its robots.txt and its feed answer after 15 s) delays only the origins after it; all read in about 36 s', async () => {
  const S = ['a', 'b', 'c'].map(x => source(`src-${x}`, { host: `${x}.example` }));
  const h = await standingHome(S);
  const net = fictionalNetwork(url => (new URL(url).host === 'b.example' ? { latencyMs: 15_000 } : {}));
  const r = await simulate(h.ctx, net), L = report('slow publisher (robots.txt and feed 15 s each)', r);
  assert.ok(Object.values(r.out.outcomes).every(o => o.outcome === 'read'));
  near(L.finalReadingOnlyMs, 36_100, 'last readable', 400);
});

test('SR-4 a stalled feed body ends at the 20 s time limit (measured from before its spacing wait); the other origins are read; about 26 s', async () => {
  const S = ['a', 'b', 'c'].map(x => source(`src-${x}`, { host: `${x}.example` }));
  const h = await standingHome(S);
  const net = fictionalNetwork(url => (url === 'https://b.example/feed.xml' ? { stall: true } : {}));
  const r = await simulate(h.ctx, net), L = report('stalled body', r);
  assert.equal(r.out.outcomes['src-b'].outcome, 'failed'); assert.match(r.out.outcomes['src-b'].reason, /timeout/);
  assert.equal(r.out.outcomes['src-a'].outcome, 'read'); assert.equal(r.out.outcomes['src-c'].outcome, 'read');
  near(L.finalReadingOnlyMs, 26_200, 'last readable', 400);
  assert.ok(feedsOf(r.log, 'b.example')[0].aborted, 'the stalled body was aborted');
});

test('SR-5 the 20-request cap and the 45 s deadline: ten single-feed origins use all 20 requests; the last, started at 38 s, stalls and is cancelled at 45 s (refresh-deadline); the rest are read', async () => {
  const S = Array.from({ length: 10 }, (_, i) => source(`src${String(i).padStart(2, '0')}`, { host: `o${String(i).padStart(2, '0')}.example` }));
  const h = await standingHome(S);
  let last = null;
  const net = fictionalNetwork(url => (url === last ? { stall: true } : {}));
  // The tenth origin in the Refresh's own order is the one stalled: its order is decided by the persisted state (all equal here, so by origin name).
  last = 'https://o09.example/feed.xml';
  const r = await simulate(h.ctx, net), L = report('20-request cap, stall at 38 s, deadline 45 s', r);
  assert.equal(r.log.length, 20, 'exactly 20 requests'); near(r.log[19].t, 38_000, 'the 20th request');
  assert.equal(r.out.outcomes.src09.outcome, 'cancelled'); assert.equal(r.out.outcomes.src09.reason, 'refresh-deadline');
  assert.equal(Object.values(r.out.outcomes).filter(o => o.outcome === 'read').length, 9);
  assert.ok(r.out.collectionMs <= 45_300, `collection ended by the deadline: ${r.out.collectionMs}`);
  void L;
});

test('SR-6 partial success: one origin answers 500; it fails, the others are read and kept in place', async () => {
  const S = ['a', 'b', 'c'].map(x => source(`src-${x}`, { host: `${x}.example` }));
  const h = await standingHome(S);
  const net = fictionalNetwork(url => (url === 'https://b.example/feed.xml' ? { status: 500 } : {}));
  const r = await simulate(h.ctx, net); report('partial success (one 500)', r);
  assert.equal(r.out.outcomes['src-b'].outcome, 'failed'); assert.equal(r.out.outcomes['src-a'].outcome, 'read'); assert.equal(r.out.outcomes['src-c'].outcome, 'read');
  near(r.out.collectionMs, 10_100, 'collection');
});

test('SR-7 more due origins than the budget: 15 single-feed origins give 10 read and 5 deferred (request budget); the next Refresh reads exactly those 5 first, and the 10 are not due', async () => {
  const S = Array.from({ length: 15 }, (_, i) => source(`s${String(i).padStart(2, '0')}`, { host: `h${String(i).padStart(2, '0')}.example` }));
  const h = await standingHome(S);
  const net = fictionalNetwork(), r = await simulate(h.ctx, net); report('over budget, first Refresh', r);
  const O = r.out.outcomes, read = Object.keys(O).filter(k => O[k].outcome === 'read'), deferred = Object.keys(O).filter(k => O[k].outcome === 'deferred');
  assert.equal(read.length, 10); assert.equal(deferred.length, 5); assert.ok(deferred.every(k => O[k].reason === 'request-budget'));
  const net2 = fictionalNetwork(), r2 = await simulate(h.ctx, net2); report('over budget, next Refresh', r2);
  const O2 = r2.out.outcomes;
  assert.deepEqual(Object.keys(O2).filter(k => O2[k].outcome === 'read').sort(), deferred.sort(), 'the deferred origins, and only they');
  assert.ok(read.every(k => O2[k].outcome === 'not-due'));
  near(r2.out.collectionMs, 18_100, 'next Refresh collection');
});

test('SR-8 withdrawal in the app while a source\'s body streams: its request is aborted (approval-withdrawn), nothing of it is kept or handed over; the other origins are read', async () => {
  const S = ['a', 'b', 'c'].map(x => source(`src-${x}`, { host: `${x}.example` }));
  const h = await standingHome(S);
  const net = fictionalNetwork(url => (url === 'https://b.example/feed.xml' ? { stall: true } : {}));
  let abort = null, withdrawn = false;
  const r = await simulate(h.ctx, net, { registerAbort: f => { abort = f; }, during: async () => {
    const e = net.log.find(x => x.url === 'https://b.example/feed.xml');
    if (!withdrawn && e && e.answeredAt !== null) { withdrawn = true; await withdrawStanding(h.ctx, 'src-b', { by: 'app' }); abort('src-b'); }
  } });
  report('withdrawal during collection', r);
  assert.equal(r.out.outcomes['src-b'].outcome, 'cancelled'); assert.equal(r.out.outcomes['src-b'].reason, 'approval-withdrawn');
  assert.ok(feedsOf(r.log, 'b.example')[0].aborted, 'the body on the wire was aborted');
  const bBatch = r.marks.batches.find(b => b.origin === 'https://b.example'); assert.equal(bBatch.transient, 0, 'nothing of b handed over');
  assert.equal(r.out.outcomes['src-a'].outcome, 'read'); assert.equal(r.out.outcomes['src-c'].outcome, 'read');
});

test('SR-9 gate 3: a withdrawal after a source\'s final response and before its batch commits leaves nothing of it; its sibling in the batch is committed', async () => {
  const S = [source('first', { host: 'two.example', path: 'a.xml' }), source('second', { host: 'two.example', path: 'b.xml' })];
  const h = await standingHome(S);
  let done = false;
  const net = fictionalNetwork(url => { if (url === 'https://two.example/b.xml' && !done) { done = true; withdrawStanding(h.ctx, 'first', { by: 'command' }); } return {}; });
  const r = await simulate(h.ctx, net);
  assert.equal(r.out.outcomes.first.outcome, 'cancelled'); assert.equal(r.out.outcomes.first.reason, 'approval-withdrawn');
  assert.equal(r.out.outcomes.second.outcome, 'read');
  assert.equal(r.log.filter(e => e.path === '/a.xml').length, 1, 'first was retrieved (it passed gate 2), then withdrawn before the commit');
  const run = readdirSync(join(h.home, RUNS_DIR)).filter(n => n.includes('-standing-')).map(n => readJson(h.ctx, `${RUNS_DIR}/${n}`, null))[0];
  assert.equal(run.sources.first.status, 'cancelled'); assert.equal(run.sources.second.status, 'ok');
});

test('SR-10 closing the session during origin 2: origin 1 committed; origin 2 cancelled (session-closed) with nothing committed; no later request', async () => {
  const S = ['a', 'b', 'c'].map(x => source(`src-${x}`, { host: `${x}.example` }));
  const h = await standingHome(S);
  const net = fictionalNetwork(url => (url === 'https://b.example/feed.xml' ? { stall: true } : {}));
  const stop = new AbortController();
  const r = await simulate(h.ctx, net, { signal: stop.signal, during: async () => { const e = net.log.find(x => x.url === 'https://b.example/feed.xml'); if (e && e.answeredAt !== null && !stop.signal.aborted) stop.abort(); } });
  report('shutdown during collection', r);
  assert.equal(r.out.outcomes['src-a'].outcome, 'read'); assert.equal(r.out.outcomes['src-b'].outcome, 'cancelled'); assert.equal(r.out.outcomes['src-b'].reason, 'session-closed');
  assert.equal(r.out.outcomes['src-c'].outcome, 'cancelled'); assert.equal(r.log.filter(e => e.host === 'c.example').length, 0, 'no request after the stop');
});

test('SR-11 repeated Refresh: immediately after a Refresh every source is not due, and nothing is requested', async () => {
  const h = await standingHome([source('alpha', { host: 'one.example', path: 'a.xml' }), source('beta', { host: 'one.example', path: 'b.xml' })]);
  await simulate(h.ctx, fictionalNetwork());
  const net = fictionalNetwork(), r = await simulate(h.ctx, net); report('repeated Refresh', r);
  assert.equal(r.log.length, 0); assert.ok(Object.values(r.out.outcomes).every(o => o.outcome === 'not-due'));
});

test('SR-12 the 40 s start cut-off is enforced at the request itself, after the spacing wait; material already retrieved is kept although the cut-off passes during its batch', async () => {
  // Origin x first (robots.txt 19 s, feed 17 s: done at about 36 s); then two.example: robots.txt at 36 s, a.xml at 38 s answering after 4 s (42 s),
  // so b.xml would start at 42 s, past the 40 s cut-off.
  const S = [source('xx', { host: 'x.example' }), source('first', { host: 'two.example', path: 'a.xml' }), source('second', { host: 'two.example', path: 'b.xml' })];
  const h = await standingHome(S);
  const net = fictionalNetwork(url => (url === 'https://x.example/robots.txt' ? { status: 404, latencyMs: 19_000 } : url === 'https://x.example/feed.xml' ? { latencyMs: 17_000 } : url.endsWith('/a.xml') ? { latencyMs: 4000 } : {}));
  const r = await simulate(h.ctx, net); report('cut-off at the request boundary', r);
  assert.equal(r.out.outcomes.first.outcome, 'read', 'retrieved after the cut-off had passed: kept, because the cut-off only stops new requests');
  near(r.log.find(e => e.path === '/a.xml').end, 42_000, 'a.xml answered', 300);
  assert.equal(r.out.outcomes.second.outcome, 'deferred'); assert.equal(r.out.outcomes.second.reason, 'refresh-start-cutoff');
  assert.equal(r.log.filter(e => e.path === '/b.xml').length, 0, 'nothing sent at or after 40 s');
});

test('SR-13 limits made stricter during a batch: the next request of that batch is refused (limits-narrowed) rather than run on the wider plan, and the batch is superseded', async () => {
  const S = [source('first', { host: 'two.example', path: 'a.xml' }), source('second', { host: 'two.example', path: 'b.xml' })];
  const h = await standingHome(S);
  let changed = false;
  const net = fictionalNetwork(url => { if (url.endsWith('/a.xml') && !changed) { changed = true; const c = readJson(h.ctx, rel.config, null); for (const s of c.sources) s.scope.minRefreshMinutes = 120; atomicWrite(h.ctx, rel.config, c); } return {}; });
  const r = await simulate(h.ctx, net);
  assert.equal(r.log.filter(e => e.path === '/b.xml').length, 0, 'the second feed was not requested on the wider plan');
  assert.ok(['superseded', 'cancelled'].includes(r.out.outcomes.second.outcome), JSON.stringify(r.out.outcomes));
  assert.equal(r.out.outcomes.first.outcome, 'superseded', 'the configuration changed during the batch: nothing of it is committed');
});

test('SR-14 an origin with 22 due feeds: 19 read, 3 deferred; when the origin is due again its least recently collected feeds come first', async () => {
  const S = Array.from({ length: 22 }, (_, i) => source(`f${String(i).padStart(2, '0')}`, { host: 'big.example', path: `f${i}.xml` }));
  const h = await standingHome(S);
  const r = await simulate(h.ctx, fictionalNetwork());
  const O = r.out.outcomes, deferred = Object.keys(O).filter(k => O[k].outcome === 'deferred');
  assert.equal(Object.keys(O).filter(k => O[k].outcome === 'read').length, 19); assert.equal(deferred.length, 3);
  // An hour and a bit later (simulated), the origin's window has passed: the 3 are collected first.
  const st = readJson(h.ctx, FETCH_STATE_FILE, null); for (const v of Object.values(st.sources)) if (v.lastRequestAt) v.lastRequestAt -= 61 * 60_000; for (const o of Object.values(st.origins)) if (o.batchAt) o.batchAt -= 61 * 60_000; st.lastWireAt -= 61 * 60_000; atomicWrite(h.ctx, FETCH_STATE_FILE, st);
  const r2 = await simulate(h.ctx, fictionalNetwork());
  const O2 = r2.out.outcomes;
  assert.ok(deferred.every(k => O2[k].outcome === 'read'), `the deferred feeds were read first: ${JSON.stringify(deferred.map(k => O2[k]))}`);
});

test('SR-15 origins with different identification requirements run as separate batches, each identified its own way', async () => {
  const S = [source('plain', { host: 'p.example' }), source('contact', { host: 'c.example', requirement: 'contact-url' })];
  const h = await standingHome(S);
  const net = fictionalNetwork(), r = await simulate(h.ctx, net);
  const ua = host => [...new Set(r.log.filter(e => e.host === host).map(e => e.ua))];
  const version = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
  assert.deepEqual(ua('p.example'), [`ObservablePersonal/${version}`]); assert.deepEqual(ua('c.example'), [`ObservablePersonal/${version} (+https://project-info.example.org/about)`]);
  assert.equal(r.marks.batches.length, 2);
});

test('SR-16 standing run records are content-free, carry the approvals and the Refresh id, and can never count as single-use trial evidence; the trial approvals and plan are untouched', async () => {
  const S = [source('alpha', { host: 'one.example', path: 'a.xml' })];
  const h = await standingHome(S);
  const trialLedger = readFileSync(join(h.home, APPROVALS_FILE)), plan = readFileSync(join(h.home, 'state/trial-plan.json'));
  const r = await simulate(h.ctx, fictionalNetwork());
  const names = readdirSync(join(h.home, RUNS_DIR)), standing = names.filter(n => n.includes('-standing-'));
  assert.equal(standing.length, 1);
  const rec = readJson(h.ctx, `${RUNS_DIR}/${standing[0]}`, null);
  assert.equal(rec.kind, 'standing'); assert.equal(rec.refreshId, r.out.refreshId); assert.ok(rec.approvals.alpha.approvalId); assert.equal(rec.approval, undefined);
  assert.ok(!JSON.stringify(rec).includes('Fictional story'), 'no wording');
  // renamed to a trial record's name, it is still refused as evidence
  const fake = names.find(n => !n.includes('-standing-')).replace('.json', '').replace(/\d{3}Z$/, m => String((Number(m.slice(0, 3)) + 1) % 1000).padStart(3, '0') + 'Z') + '.json';
  writeFileSync(join(h.home, RUNS_DIR, fake), JSON.stringify({ ...rec, approval: Object.keys(readJson(h.ctx, APPROVALS_FILE, null).used)[0] }));
  const ev = findTrialEvidence(h.ctx, 'alpha', 'https://one.example/a.xml');
  assert.ok(ev.problems.some(p => p.runRecord === fake && p.reason === 'not-a-single-use-trial-record'));
  assert.deepEqual(readFileSync(join(h.home, APPROVALS_FILE)), trialLedger, 'the trial ledger is untouched'); assert.deepEqual(readFileSync(join(h.home, 'state/trial-plan.json')), plan);
});

test('SR-17 eligibility is re-verified at every Refresh: a changed trial run record blocks the source before any request', async () => {
  const h = await standingHome([source('alpha', { host: 'one.example', path: 'a.xml' })]);
  const name = readdirSync(join(h.home, RUNS_DIR)).find(n => !n.includes('-standing-')), p = join(h.home, RUNS_DIR, name);
  writeFileSync(p, readFileSync(p, 'utf8').replace('"ok"', '"ok" '));
  const net = fictionalNetwork(), r = await simulate(h.ctx, net);
  assert.equal(r.out.outcomes.alpha.outcome, 'blocked'); assert.match(r.out.outcomes.alpha.reason, /eligibility-not-verified:eligibility-run-record-changed/);
  assert.equal(net.log.length, 0);
});

test('SR-18 a source without a usable approval is blocked with the reason, and nothing is requested for it: none, needs review, withdrawn', async () => {
  const S = ['a', 'b', 'c'].map(x => source(`src-${x}`, { host: `${x}.example` }));
  const h = await standingHome(S, { grant: ['src-b', 'src-c'] });
  await withdrawStanding(h.ctx, 'src-c', { by: 'command' });
  const c = readJson(h.ctx, rel.config, null); c.sources[1].scope.linkHosts.push('elsewhere.example'); atomicWrite(h.ctx, rel.config, c);
  const net = fictionalNetwork(), r = await simulate(h.ctx, net);
  assert.deepEqual(r.out.outcomes['src-a'], { outcome: 'blocked', reason: 'no-standing-approval' });
  assert.deepEqual(r.out.outcomes['src-b'], { outcome: 'blocked', reason: 'approval-needs-review' });
  assert.deepEqual(r.out.outcomes['src-c'], { outcome: 'blocked', reason: 'approval-withdrawn' });
  assert.equal(net.log.length, 0);
  assert.equal(readLedger(h.ctx).ledger.approvals.find(x => x.sourceId === 'src-b' && x.supersededBy === null).state, 'needs-review', 'the widening was persisted');
});

test('SR-19 the production entry takes only signal, onBatch and registerAbort: no clock, transport, plan, budget or permission', async () => {
  for (const bad of [{ now: 1 }, { transportFactory: () => {} }, { plan: {} }, { budget: STANDING_BUDGET }, { isPermitted: () => true }, { clock: () => 0 }])
    await assert.rejects(runStandingRefresh({ homeId: 'x' }, bad), e => e.code === 'unknown-option', JSON.stringify(Object.keys(bad)));
  assert.deepEqual(STANDING_BUDGET, { deadlineMs: 45_000, startCutoffMs: 40_000, maxRequests: 20, maxFeedsPerOrigin: 19 });
  const src = readFileSync(join(ROOT, 'src/personal/app/real-run.mjs'), 'utf8');
  assert.match(src, /makeTransport: createProductionTransport, signal: options\.signal/, 'the entry always uses the production transport and the real clock');
});
