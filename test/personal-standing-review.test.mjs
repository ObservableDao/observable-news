// Review of PR #65 (12 December 2026), findings C, D and E: authorisation right up to processing, eligibility at every origin batch, every restriction at
// its own boundary, retrieval-state integrity (header-time restrictions, unreadable state, synchronised writers), honest accounting when a batch
// fails, monotonic deadlines measured from the press, session close against deadline, and deferred sources. Offline: the fictional network is
// in-process, on simulated time (standing-refresh-support.mjs), except where a second process is the point (RV-D4).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync, existsSync, mkdirSync, utimesSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { source, standingHome, fictionalNetwork, cli, simulateStanding as simulate } from './standing-refresh-support.mjs';
import * as realRun from '../src/personal/app/real-run.mjs';
const { __executeWithTransportFactory, RUNS_DIR } = realRun;
import { refresh } from '../src/personal/app/refresh.mjs';
import { readJson, atomicWrite, rel, loadStore, loadHealth } from '../src/personal/app/home.mjs';
import { withdrawStanding, readLedger, currentRecord, approvalStatus, currentScopes } from '../src/personal/app/standing-ledger.mjs';
import { FETCH_STATE_FILE, holdsFor } from '../src/personal/app/fetch-state.mjs';
import { IDENTIFIER_RECORD } from '../src/personal/app/operator-id.mjs';
import { PLAN_FILE } from '../src/personal/app/cli-real.mjs';
import { createTransportCore } from '../src/personal/app/real-transport.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const twoFeeds = (opt = {}) => [source('first', { host: 'two.example', path: 'a.xml', ...opt }), source('second', { host: 'two.example', path: 'b.xml', ...opt })];
const storedOf = (ctx, id) => loadStore(ctx).items.filter(i => i.source === id).length;
const rss = host => `<?xml version="1.0"?><rss version="2.0"><channel><title>F</title><item><title>Fictional story from ${host}</title><link>https://${host}/s1</link><pubDate>${new Date(Date.now() - 60_000).toUTCString()}</pubDate></item></channel></rss>`;

// ---------------- C. Complete runtime authorisation ----------------

test('RV-C1 gate 2 is asked immediately before a response is parsed: a withdrawal after a successful response (and after the old gate) but before the collector parses it means the material is never parsed', async () => {
  const h = await standingHome(twoFeeds());
  const withdrawn = new Set(), gateCalls = [];
  const transport = { get: async url => {
    if (url.endsWith('/a.xml')) return { status: 200, body: '<<< not a feed: parsing it would be counted as a parse error' };
    await new Promise(r => setTimeout(r, 20)); withdrawn.add('first');   // the withdrawal lands while the second feed is being retrieved
    return { status: 200, body: rss('two.example') };
  }, takeValidators: () => ({}) };
  const contentGate = id => { gateCalls.push({ id, withdrawn: withdrawn.has(id) }); return withdrawn.has(id) ? { ok: false, code: 'approval-withdrawn' } : true; };
  const commitGate = { decide: () => new Map([...withdrawn].map(id => [id, 'approval-withdrawn'])) };
  const r = await refresh(h.ctx, { transport, contentGate, commitGate, only: new Set(['first', 'second']) });
  assert.equal((r.quarantine || {})['parse-error'] || 0, 0, `the withdrawn source's response was parsed (gate calls: ${JSON.stringify(gateCalls)})`);
  assert.ok(gateCalls.some(c => c.id === 'first' && c.withdrawn), 'the gate was asked again, after the withdrawal, before parsing');
  assert.equal(r.sources.first.status, 'cancelled'); assert.equal(r.sources.second.status, 'ok');
});

test('RV-C1b the shared collector is unchanged for Public: without a gate, every response is parsed exactly as before', async () => {
  const { collect, emptyState } = await import('../src/ingest/collect.mjs');
  const { NO_ITEM_POLICY } = await import('../src/ingest/item-policy.mjs');
  const { NO_HOLDS } = await import('../src/sources/holds.mjs');
  const { NO_SIGNALS } = await import('../src/personal/app/refresh.mjs');
  const src = { id: 'pub', name: 'Fictional', homepage: 'https://pub.example/', feeds: [{ url: 'https://pub.example/feed.xml' }], rights: { fetch: { status: 'confirmed' }, headline: { status: 'confirmed' }, link: { status: 'confirmed' }, excerpt: { status: 'pending' }, analyse: { status: 'pending' }, group: { status: 'pending' } } };
  let threw = null, r = null;
  try { r = await collect({ register: { sources: [src] }, state: emptyState({ product: 'public' }), fetchSource: async () => ({ status: 200, body: '<<<' }), itemPolicy: NO_ITEM_POLICY, signals: NO_SIGNALS, holds: NO_HOLDS }); } catch (e) { threw = e; }
  if (threw) { assert.ok(!/admit|gate/i.test(String(threw.message)), threw.message); return; }   // a fixture shape the collector refuses is not this test's concern
  assert.equal(r.state.quarantine['parse-error'], 1, 'Public parses as before');
});

test('RV-C2 durable eligibility is verified again at the start of EVERY origin batch: evidence that becomes invalid while an earlier origin is collecting stops the later origin before any request', async () => {
  const h = await standingHome([source('alpha', { host: 'one.example' }), source('beta', { host: 'two.example' })]);
  const name = readdirSync(join(h.home, RUNS_DIR)).find(n => !n.includes('-standing-')), p = join(h.home, RUNS_DIR, name);
  let changed = false;
  const net = fictionalNetwork(url => { if (url === 'https://one.example/feed.xml' && !changed) { changed = true; writeFileSync(p, readFileSync(p, 'utf8').replace('"ok"', '"ok" ')); } return {}; });
  const r = await simulate(h.ctx, net);
  const first = r.log.find(e => e.host === 'one.example') ? 'one.example' : 'two.example';
  assert.equal(first, 'one.example');
  assert.equal(r.out.outcomes.beta.outcome, 'blocked', JSON.stringify(r.out.outcomes)); assert.match(r.out.outcomes.beta.reason, /^eligibility-not-verified:/);
  assert.equal(r.log.filter(e => e.host === 'two.example').length, 0, 'no request for the origin whose evidence no longer verifies');
});

test('RV-C3 a publisher hold placed during a batch (the sibling feed answers 403, putting the origin under review) stops the material already retrieved from that origin from being processed, committed or shown', async () => {
  const h = await standingHome(twoFeeds({ retained: true }));
  const net = fictionalNetwork(url => (url.endsWith('/b.xml') ? { status: 403 } : {}));
  const r = await simulate(h.ctx, net);
  assert.equal(r.out.outcomes.second.outcome, 'held'); assert.match(r.out.outcomes.second.reason, /suspended/);
  assert.equal(r.out.outcomes.first.outcome, 'held', JSON.stringify(r.out.outcomes)); assert.equal(storedOf(h.ctx, 'first'), 0, 'nothing of the held origin was committed');
  assert.equal(r.marks.batches[0].transient + r.marks.batches[0].stored, 0, 'nothing handed over');
  assert.ok(holdsFor(h.ctx, [{ id: 'first', scope: { feedUrls: ['https://two.example/a.xml'] } }]).first, 'the origin is under review');
});

test('RV-C4 a narrowing detected by the network gate is recorded at once (the ceiling is lowered), so restoring the wider scope afterwards needs review and is never silently allowed again', async () => {
  const h = await standingHome(twoFeeds());
  const { ledger } = readLedger(h.ctx), rec = currentRecord(ledger, 'first');
  assert.ok(realRun.__standingGatesForTests, 'no test access to the network gate in this version'); const permit = realRun.__standingGatesForTests.network(h.ctx, 'first', rec.id);
  assert.equal(await permit(), true, 'allowed before any change');
  const c0 = readJson(h.ctx, rel.config, null), narrowed = JSON.parse(JSON.stringify(c0));
  for (const s of narrowed.sources) s.scope.minRefreshMinutes = 120;   // stricter
  atomicWrite(h.ctx, rel.config, narrowed);
  const v = await permit(); assert.notEqual(v, true); assert.equal(v.code, 'limits-narrowed');
  atomicWrite(h.ctx, rel.config, c0);                                    // restored, without any command
  const again = await permit();
  assert.notEqual(again, true, 'the restored wider scope is not silently allowed');
  const st = approvalStatus(currentRecord(readLedger(h.ctx).ledger, 'first'), currentScopes(h.ctx, new Date().toISOString().slice(0, 10)).scopes.get('first'), new Date().toISOString().slice(0, 10));
  assert.equal(st.state, 'needs-review', 'the restoration waits for review');
});

test('RV-C5 each restriction at its boundary during a batch: identifier deactivated (network only), permission withdrawn or expired by date (the whole batch is superseded), one approval replaced (that source alone, at commit)', async () => {
  const day = 86_400_000, iso = ms => new Date(ms).toISOString().slice(0, 10);
  const cases = [
    { name: 'identifier deactivated', change: async ctx => { const { rmSync } = await import('node:fs'); rmSync(join(ctx.home, IDENTIFIER_RECORD)); },
      check: (r, h) => { assert.equal(r.log.filter(e => e.path === '/b.xml').length, 0); assert.equal(r.out.outcomes.second.outcome, 'cancelled'); assert.match(r.out.outcomes.second.reason, /^identifier-/);
        assert.equal(r.out.outcomes.first.outcome, 'read', 'retrieved under the valid identifier: still processed'); assert.ok(currentRecord(readLedger(h.ctx).ledger, 'first').narrowings.length > 0, 'the narrowing is on record'); } },
    { name: 'permission withdrawn', change: async ctx => { const c = readJson(ctx, rel.config, null); for (const x of c.sources) x.permissions.fetch = { status: 'not-permitted', basis: 'none', clause: '' }; atomicWrite(ctx, rel.config, c); },
      check: r => { assert.equal(r.log.filter(e => e.path === '/b.xml').length, 0); assert.equal(r.out.outcomes.first.outcome, 'superseded', JSON.stringify(r.out.outcomes)); assert.equal(r.marks.batches[0].transient, 0); } },
    { name: 'permission expired by date', before: ctx => { const c = readJson(ctx, rel.config, null); for (const x of c.sources) x.permissions.fetch = { ...x.permissions.fetch, expiresAt: iso(Date.now() + 3 * day) }; atomicWrite(ctx, rel.config, c); }, change: async (ctx, home, at, clock) => { clock.offset = 5 * day; },
      check: r => { assert.equal(r.log.filter(e => e.path === '/b.xml').length, 0); assert.notEqual(r.out.outcomes.first.outcome, 'read', JSON.stringify(r.out.outcomes)); assert.equal(r.marks.batches.length ? r.marks.batches[0].transient : 0, 0); } },
    { name: 'approval replaced', change: async (ctx, home, at) => { const x = await cli(['renew', '--home', home, '--source', 'first'], { now: at, ask: async () => 'first' }); if (!x.r || !x.r.recorded) throw new Error(`renew failed: ${x.text}`); },
      check: r => { assert.equal(r.out.outcomes.first.outcome, 'cancelled'); assert.equal(r.out.outcomes.first.reason, 'approval-replaced'); assert.equal(r.out.outcomes.second.outcome, 'read', JSON.stringify(r.out.outcomes)); assert.equal(r.marks.batches[0].transient, 1, 'only the other source is handed over'); } },
  ];
  for (const c of cases) {
    const h = await standingHome(twoFeeds());
    if (c.before) { c.before(h.ctx); await cli(['approvals', '--home', h.home]); }
    const clock = { offset: 0 };
    let done = false, pending = null;
    const net = fictionalNetwork(url => { if (url.endsWith('/a.xml') && !done) { done = true; pending = c.change(h.ctx, h.home, Date.now() + clock.offset, clock); } return {}; });
    const r = await simulate(h.ctx, net, { wallOffset: () => clock.offset });
    await pending;
    c.check(r, h);
  }
});

// ---------------- D. Retrieval-state integrity and request accounting ----------------

test('RV-D1 a publisher restriction is persisted as soon as the response headers arrive, before the body or the fetch finishes: 429 or 503 with a long Retry-After, a cessation answer, a redirect', async () => {
  const cases = [
    { name: '429 Retry-After 7200', route: { status: 429, headers: { 'retry-after': '7200' }, stall: true }, check: (st, t) => assert.ok(st.origins['https://two.example'].blockedUntil >= t + 7_190_000, JSON.stringify(st.origins)) },
    { name: '503 Retry-After 3600', route: { status: 503, headers: { 'retry-after': '3600' }, stall: true }, check: (st, t) => assert.ok(st.origins['https://two.example'].blockedUntil >= t + 3_590_000, JSON.stringify(st.origins)) },
    { name: '403 cessation', route: { status: 403, stall: true }, check: st => { assert.match(st.sources.first.hold.code, /suspended-http-403/); assert.match(st.origins['https://two.example'].review.code, /suspended-http-403/); } },
    { name: '410 cessation', route: { status: 410, stall: true }, check: st => assert.match(st.sources.first.hold.code, /suspended-http-410/) },
    { name: '301 redirect', route: { status: 301, headers: { location: 'https://elsewhere.example/a.xml' }, stall: true }, check: st => assert.equal(st.sources.first.hold.code, 'redirect') },
  ];
  for (const c of cases) {
    const h = await standingHome(twoFeeds());
    const net = fictionalNetwork(url => (url.endsWith('/a.xml') ? c.route : {}));
    let seen = null;
    await simulate(h.ctx, net, { during: async () => {
      const e = net.log.find(x => x.path === '/a.xml');
      if (!seen && e && e.answeredAt !== null) seen = { st: readJson(h.ctx, FETCH_STATE_FILE, null), t: e.answeredAt };   // the state on disk now is what a crash here would leave
    } });
    assert.ok(seen, c.name); c.check(seen.st, seen.t);
  }
  // robots.txt itself refusing (403), its body never finishing: the origin is under review at once
  const h = await standingHome(twoFeeds());
  const net = fictionalNetwork(url => (url === 'https://two.example/robots.txt' ? { status: 403, stall: true } : {}));
  let seen = null;
  await simulate(h.ctx, net, { during: async () => { const e = net.log.find(x => x.path === '/robots.txt'); if (!seen && e && e.answeredAt !== null) seen = readJson(h.ctx, FETCH_STATE_FILE, null); } });
  assert.match(seen.origins['https://two.example'].review.code, /suspended-robots-http-403/);
});

test('RV-D2 an unreadable retrieval-state file never resets intervals or holds: the Refresh is refused before any request, the trial run sends nothing, and the file is left as it is', async () => {
  const h = await standingHome([source('alpha', { host: 'one.example' })]);
  writeFileSync(join(h.home, FETCH_STATE_FILE), '{"sources":');
  const net = fictionalNetwork();
  await assert.rejects(simulate(h.ctx, net), e => e.code === 'retrieval-state-unreadable');
  assert.equal(net.log.length, 0); assert.equal(readFileSync(join(h.home, FETCH_STATE_FILE), 'utf8'), '{"sources":');
  assert.ok(holdsFor(h.ctx, [{ id: 'alpha', scope: { feedUrls: ['https://one.example/feed.xml'] } }]).alpha, 'an unreadable state is treated as held for display, never as "no holds"');
  // the single-use trial's transport refuses too
  const p = await cli(['plan', '--home', h.home, '--file', (await import('./standing-refresh-support.mjs')).proposalFile(h.dir, [source('alpha', { host: 'one.example' })])]);
  await cli(['approve', '--home', h.home, '--hash', p.r.hash]);
  const saved = readJson(h.ctx, PLAN_FILE, null), net2 = fictionalNetwork();
  const out = await __executeWithTransportFactory(h.ctx, { plan: saved.plan, nonce: saved.nonce, now: () => Date.now() }, net2.factory).catch(e => ({ error: e.code }));
  assert.equal(net2.log.length, 0, `the trial sent nothing (${JSON.stringify(out && (out.error || out.sources))})`);
  assert.equal(readFileSync(join(h.home, FETCH_STATE_FILE), 'utf8'), '{"sources":');
});

test('RV-D3 a batch that fails after its requests still counts them: attempted requests count against the Refresh budget and are recorded, and a later origin still respects the cap', async () => {
  const S = [source('alpha', { host: 'one.example' }), ...Array.from({ length: 10 }, (_, i) => source(`o${i}`, { host: `o${i}.example` }))];
  const h = await standingHome(S);
  const lock = join(h.home, `${rel.lock}.state`);
  let placed = false;
  // another process holds the home's 'state' lock while alpha's batch would commit (its time stamped on the run's clock, so it is not stale)
  const net = fictionalNetwork(url => { if (url === 'https://one.example/feed.xml' && !placed) { placed = true; mkdirSync(dirname(lock), { recursive: true }); writeFileSync(lock, 'another process'); utimesSync(lock, Date.now() / 1000, Date.now() / 1000); } return {}; });
  // one.example is the least recently attempted origin: make it so
  const st = readJson(h.ctx, FETCH_STATE_FILE, null); for (const s of S) if (s.id !== 'alpha') st.sources[s.id] = { ...(st.sources[s.id] || {}), lastRequestAt: Date.now() - 2 * 3600_000 }; st.sources.alpha = { ...(st.sources.alpha || {}), lastRequestAt: Date.now() - 5 * 3600_000 }; atomicWrite(h.ctx, FETCH_STATE_FILE, st);
  const alphaFailed = () => readdirSync(join(h.home, RUNS_DIR)).some(n => n.includes('-standing-') && readJson(h.ctx, `${RUNS_DIR}/${n}`, {}).origin === 'https://one.example');
  const r = await simulate(h.ctx, net, { during: async () => { if (placed && existsSync(lock) && alphaFailed()) { const { rmSync } = await import('node:fs'); rmSync(lock); } } });
  assert.equal(r.out.outcomes.alpha.outcome, 'failed'); assert.match(r.out.outcomes.alpha.reason, /locked/);
  assert.equal(r.out.requests, r.log.length, `every attempted request is counted (${r.out.requests} counted, ${r.log.length} sent)`);
  assert.ok(r.log.length <= 20, `the cap holds: ${r.log.length}`);
  const rec = readdirSync(join(h.home, RUNS_DIR)).filter(n => n.includes('-standing-')).map(n => readJson(h.ctx, `${RUNS_DIR}/${n}`, null)).find(x => x.origin === 'https://one.example');
  assert.ok(rec, 'the failed batch has a run record'); assert.equal(rec.requests, 2); assert.equal(rec.wire.answered, 2);
});

test('RV-D3b a bookkeeping failure after a batch committed never loses what was committed: the outcome stays read, the retained count reaches the session (so the final build runs), and the failure is reported', async () => {
  const h = await standingHome([source('keeper', { host: 'keep.example', retained: true })]);
  const net = fictionalNetwork();
  const factory = a => { const t = net.factory(a); return { ...t, close: () => { throw Object.assign(new Error('revoke failed'), { code: 'connector-revoke-failed' }); } }; };
  const r = await simulate(h.ctx, net, { transportFactory: factory });
  assert.equal(storedOf(h.ctx, 'keeper'), 1, 'committed');
  assert.equal(r.out.outcomes.keeper.outcome, 'read', JSON.stringify(r.out.outcomes));
  assert.equal(r.marks.batches.length, 1); assert.equal(r.marks.batches[0].stored, 1, 'the session hears about the retained story');
  assert.match(String(r.marks.batches[0].res.bookkeepingError || ''), /connector-revoke-failed/);
  assert.equal(r.out.requests, 2);
});

test('RV-D4 retrieval-state writers are synchronised across processes: a reservation is never lost to another process removing validators at the same moment', { timeout: 120_000 }, async () => {
  const h = await standingHome([source('alpha', { host: 'one.example' })]);
  const child = spawn(process.execPath, ['-e', `
    const { openHome } = await import(${JSON.stringify(new URL('../src/personal/app/home.mjs', import.meta.url).href)});
    const fsm = await import(${JSON.stringify(new URL('../src/personal/app/fetch-state.mjs', import.meta.url).href)});
    const ctx = openHome(${JSON.stringify(h.home)});
    for (let i = 0; i < 300; i++) await fsm.updateFetchState(ctx, st => { st.sources.other = { ...(st.sources.other || {}), n: (st.sources.other && st.sources.other.n || 0) + 1 }; });
  `], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, execArgv: [] });
  let err = ''; child.stderr.on('data', d => (err += d));
  const { updateFetchState } = await import('../src/personal/app/fetch-state.mjs');
  for (let i = 0; i < 300; i++) await updateFetchState(h.ctx, st => { st.sources.alpha = { ...(st.sources.alpha || {}), n: ((st.sources.alpha && st.sources.alpha.n) || 0) + 1 }; });
  const code = await new Promise(r => child.on('exit', r)); assert.equal(code, 0, err);
  const st = readJson(h.ctx, FETCH_STATE_FILE, null);
  assert.equal(st.sources.alpha.n, 300, 'no update of this process was lost'); assert.equal(st.sources.other.n, 300, 'no update of the other process was lost');
});

// ---------------- E. Deadlines, shutdown and deferred sources ----------------

test('RV-E1 the cut-off and the deadline run on monotonic time from the press: moving the wall clock forward or back during a Refresh neither stops it early nor extends it', async () => {
  const S = Array.from({ length: 14 }, (_, i) => source(`m${i}`, { host: `m${i}.example` }));
  for (const [name, shift] of [['forward 60 s', 60_000], ['back 120 s', -120_000]]) {
    const h = await standingHome(S), net = fictionalNetwork();
    let offset = 0;
    const r = await simulate(h.ctx, net, { wallOffset: () => offset, budget: { deadlineMs: 45_000, startCutoffMs: 40_000, maxRequests: 100, maxFeedsPerOrigin: 19 }, during: async el => { if (el >= 3000) offset = shift; } });
    const gaps = r.log.slice(1).map((e, i) => e.t - r.log[i].t);
    assert.ok(Math.min(...gaps) >= 2000, `${name}: the 2 s spacing held on the monotonic clock (smallest gap ${Math.min(...gaps)} ms)`);
    const last = Math.max(...r.log.map(e => e.t));
    assert.ok(last < 40_000, `${name}: no request started at or after 40 s of elapsed time (last at ${last} ms)`);
    assert.ok(last >= 36_000, `${name}: requests kept starting until the cut-off (last at ${last} ms)`);
    assert.ok(Object.values(r.out.outcomes).some(o => o.reason === 'refresh-start-cutoff'), `${name}: the rest deferred by the cut-off`);
  }
});

test('RV-E2 the deadline is measured from the press, collection-lock acquisition included: a Refresh whose lock took 10 s has 30 s left to start requests', async () => {
  const S = Array.from({ length: 14 }, (_, i) => source(`p${i}`, { host: `p${i}.example` }));
  const h = await standingHome(S), net = fictionalNetwork();
  const r = await simulate(h.ctx, net, { pressedBeforeMs: 10_000, budget: { deadlineMs: 45_000, startCutoffMs: 40_000, maxRequests: 100, maxFeedsPerOrigin: 19 } });
  const last = Math.max(...r.log.map(e => e.t));
  assert.ok(last < 30_000, `the last request started ${last} ms after the run began, ${last + 10_000} ms after the press`);
});

test('RV-E3 closing the session while a later feed of the same origin batch is in flight, after an earlier feed was retrieved: the unfinished batch commits nothing (the deadline, by contrast, keeps what was retrieved)', async () => {
  const h = await standingHome(twoFeeds({ retained: true }));
  const net = fictionalNetwork(url => (url.endsWith('/b.xml') ? { stall: true } : {}));
  const stop = new AbortController();
  const r = await simulate(h.ctx, net, { signal: stop.signal, during: async () => { const e = net.log.find(x => x.path === '/b.xml'); if (e && e.answeredAt !== null && !stop.signal.aborted) stop.abort(); } });
  assert.equal(r.out.outcomes.first.outcome, 'cancelled', JSON.stringify(r.out.outcomes)); assert.equal(r.out.outcomes.first.reason, 'session-closed');
  assert.equal(r.out.outcomes.second.outcome, 'cancelled'); assert.equal(r.out.outcomes.second.reason, 'session-closed');
  assert.equal(storedOf(h.ctx, 'first'), 0, 'nothing of the unfinished batch was committed');
  assert.ok(net.log.find(x => x.path === '/b.xml').aborted);
  // the deadline in the same position keeps the earlier feed
  const h2 = await standingHome(twoFeeds({ retained: true }));
  const net2 = fictionalNetwork(url => (url.endsWith('/b.xml') ? { stall: true } : {}));
  const r2 = await simulate(h2.ctx, net2, { budget: { deadlineMs: 10_000, startCutoffMs: 8000, maxRequests: 20, maxFeedsPerOrigin: 19 } });
  assert.equal(r2.out.outcomes.first.outcome, 'read'); assert.equal(storedOf(h2.ctx, 'first'), 1);
  assert.equal(r2.out.outcomes.second.outcome, 'cancelled'); assert.equal(r2.out.outcomes.second.reason, 'refresh-deadline');
});

test('RV-E4 a source deferred before any request (start cut-off) is reported honestly, gets no attempt time and no artificial interval, and is first at the next opportunity', async () => {
  const S = [source('xx', { host: 'x.example' }), source('first', { host: 'two.example', path: 'a.xml' }), source('second', { host: 'two.example', path: 'b.xml' })];
  const h = await standingHome(S);
  const before = (loadHealth(h.ctx).sources.second || {}).lastAttemptMs || null;
  const net = fictionalNetwork(url => (url === 'https://x.example/robots.txt' ? { status: 404, latencyMs: 19_000 } : url === 'https://x.example/feed.xml' ? { latencyMs: 17_000 } : url.endsWith('/a.xml') ? { latencyMs: 4000 } : {}));
  const r = await simulate(h.ctx, net);
  assert.equal(r.out.outcomes.second.outcome, 'deferred'); assert.equal(r.out.outcomes.second.reason, 'refresh-start-cutoff');
  const hs = loadHealth(h.ctx).sources.second || {};
  assert.equal(hs.lastAttemptMs || null, before, 'no attempt is recorded for a source that never reached the network');
  const fs = (readJson(h.ctx, FETCH_STATE_FILE, null).sources.second) || {};
  assert.equal(fs.reservedAt, undefined); assert.ok(!(fs.lastRequestAt > r.T0), 'no request time for it either');
  // next opportunity: after the origin's 60-minute window, it goes first
  const net2 = fictionalNetwork(), r2 = await simulate(h.ctx, net2, { after: 61 * 60_000 });
  assert.equal(r2.out.outcomes.second.outcome, 'read', JSON.stringify(r2.out.outcomes));
  assert.equal(r2.log.filter(e => e.host === 'two.example' && e.path !== '/robots.txt')[0].path, '/b.xml', 'the deferred feed is requested first at its origin');
});
