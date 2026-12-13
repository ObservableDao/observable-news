// Final targeted review of PR #65 (13 December 2026): findings A (the actual request boundary after the reservation), B (effective processing
// permission at the pre-parse gate) and C (retrieval-state validation and persistence failures). Offline: the fictional network is in-process.
// The production-binding spacing case (A) is RN-S4 in personal-real-network.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { source, standingHome, fictionalNetwork, simulateStanding as simulate } from './standing-refresh-support.mjs';
import { createTransportCore } from '../src/personal/app/real-transport.mjs';
import { refresh } from '../src/personal/app/refresh.mjs';
import { readJson, atomicWrite, rel } from '../src/personal/app/home.mjs';
import { FETCH_STATE_FILE, readFetchState, updateFetchState, holdsFor } from '../src/personal/app/fetch-state.mjs';
import { IDENTIFIER_RECORD } from '../src/personal/app/operator-id.mjs';
import { programVersion } from '../src/personal/app/real-run.mjs';

const twoFeeds = (opt = {}) => [source('first', { host: 'two.example', path: 'a.xml', ...opt }), source('second', { host: 'two.example', path: 'b.xml', ...opt })];
const UA = `ObservablePersonal/${programVersion()}`;
const planFor = (ctx, t, maxRequests = 3) => ({ version: 1, homeId: ctx.homeId, createdAt: new Date(t - 1000).toISOString(), expiresAt: new Date(t + 60_000).toISOString(),
  sources: [{ sourceId: 'first', feedUrl: 'https://two.example/a.xml', minIntervalMinutes: 60 }, { sourceId: 'second', feedUrl: 'https://two.example/b.xml', minIntervalMinutes: 60 }],
  limits: { maxBytes: 200_000, timeoutMs: 20_000, maxRedirects: 0, maxRequests, defaultBackoffMinutes: 60, globalMinSpacingMs: 2000, originBatchMinutes: 60 } });
const access = ctx => ({ read: () => readFetchState(ctx), update: fn => updateFetchState(ctx, fn) });
const rss = host => `<?xml version="1.0"?><rss version="2.0"><channel><title>F</title><item><title>Fictional story from ${host}</title><link>https://${host}/s1</link><pubDate>${new Date(Date.now() - 60_000).toUTCString()}</pubDate></item></channel></rss>`;

// ---------------- A. The actual request boundary ----------------

test('FR-A1 the cut-off, the deadline and the stop conditions are checked again after the reservation, immediately before the connection: a reservation that took the time left is not followed by a request, and is not counted as one', async () => {
  for (const [name, setup] of [
    ['start cut-off', { startCutoffAt: 1000 }],
    ['deadline', { deadlineAt: 1000 }],
    ['session closed', { stopDuringReservation: true }],
  ]) {
    const h = await standingHome(twoFeeds());
    let m = 0, t = Date.now(); const net = fictionalNetwork(), stop = new AbortController();
    const a = access(h.ctx);
    // Each retrieval-state write here takes 1.5 s, as if it had waited for the retrieval-state lock.
    const update = fn => { m += 1500; t += 1500; if (setup.stopDuringReservation) stop.abort(); return a.update(fn); };
    const core = createTransportCore({ plan: planFor(h.ctx, t), userAgent: UA, fetchImpl: net.fetchImpl, read: a.read, update, now: () => t, mono: () => m, sleep: async ms => { m += ms; t += ms; },
      signal: stop.signal, startCutoffAt: setup.startCutoffAt ?? null, deadlineAt: setup.deadlineAt ?? null });
    const r = await core.get('https://two.example/a.xml');
    assert.equal(net.log.length, 0, `${name}: no connection was initiated`);
    assert.equal(r.status, 'error'); assert.match(String(r.code), /refresh-start-cutoff|refresh-deadline|session-closed/, `${name}: ${JSON.stringify(r)}`);
    const st = core.stats();
    assert.equal(st.requests, 0, `${name}: not counted as a request`); assert.equal(st.wire.attempted, 0); assert.equal(st.wire.reservedNotSent, 1, `${name}: counted as a reservation that was not sent`);
    assert.equal(core.attempted('first'), false, `${name}: no attempt for the source`);
    const fs = readJson(h.ctx, FETCH_STATE_FILE, null).sources.first;
    assert.ok(fs.lastRequestAt > 0, `${name}: the unused reservation still keeps the interval (conservatively)`);
    assert.ok(fs.unsentAt > 0 && fs.unsentAt === fs.lastRequestAt, `${name}: and is marked as never sent`);
    assert.equal(fs.reservedAt, undefined, `${name}: reconciled`);
  }
});

// ---------------- B. Effective processing permission at the pre-parse gate ----------------

async function parseGate(change, { clockShift = 0 } = {}) {
  const h = await standingHome(twoFeeds({ retained: true }));
  let shifted = 0;
  const transport = { get: async url => {
    if (url.endsWith('/a.xml')) return { status: 200, body: '<<< not a feed: parsing it would be counted as a parse error' };
    await new Promise(r => setTimeout(r, 20)); change(h.ctx); shifted = clockShift;   // the change lands while the second feed is being retrieved
    return { status: 200, body: rss('two.example') };
  }, takeValidators: () => ({}) };
  const r = await refresh(h.ctx, { transport, contentGate: () => true, commitGate: { decide: () => new Map() }, only: new Set(['first', 'second']), clock: () => Date.now() + shifted });
  return r;
}
const setPerm = (ctx, key, value) => { const c = readJson(ctx, rel.config, null); for (const s of c.sources) s.permissions[key] = value(s.permissions[key]); atomicWrite(ctx, rel.config, c); };

test('FR-B1 a response is never parsed under a superseded wider permission: read-display withdrawn, a permission expiring by date, local retention withdrawn, after the response and before parsing', async () => {
  const today = new Date().toISOString().slice(0, 10);
  for (const [name, change, opt] of [
    ['read-display withdrawn', ctx => setPerm(ctx, 'read-display', () => ({ status: 'not-permitted', basis: 'none', clause: '' })), {}],
    ['local retention withdrawn', ctx => setPerm(ctx, 'store', () => ({ status: 'not-permitted', basis: 'none', clause: '' })), {}],
    ['read-display expired by date', () => {}, { before: ctx => setPerm(ctx, 'read-display', p => ({ ...p, expiresAt: today })), clockShift: 2 * 86_400_000 }],
  ]) {
    if (opt.before) {   // set the expiry first, then run with the clock crossing it between the response and the parsing
      const h = await standingHome(twoFeeds({ retained: true })); opt.before(h.ctx);
      let shifted = 0;
      const transport = { get: async url => { if (url.endsWith('/a.xml')) return { status: 200, body: '<<< not a feed' }; await new Promise(r => setTimeout(r, 20)); shifted = opt.clockShift; return { status: 200, body: rss('two.example') }; }, takeValidators: () => ({}) };
      const r = await refresh(h.ctx, { transport, contentGate: () => true, commitGate: { decide: () => new Map() }, only: new Set(['first', 'second']), clock: () => Date.now() + shifted });
      assert.equal((r.quarantine || {})['parse-error'] || 0, 0, `${name}: parsed under the permission it had before the date passed`);
      assert.deepEqual([...(r.notParsed || [])].sort(), ['first', 'second'], `${name}: neither response was parsed (${JSON.stringify(r.notParsed)})`);
      continue;
    }
    const r = await parseGate(change);
    assert.equal((r.quarantine || {})['parse-error'] || 0, 0, `${name}: the response was parsed under the superseded permission`);
    assert.deepEqual([...(r.notParsed || [])].sort(), ['first', 'second'], `${name}: neither response was parsed (${JSON.stringify(r.notParsed)})`);
    assert.equal(r.superseded, true, `${name}: and the commit refuses the batch as before`);
  }
});

test('FR-B2 what does not narrow processing does not stop it: an identifier deactivated after the response still lets the material already retrieved be processed', async () => {
  const r = await parseGate(ctx => rmSync(join(ctx.home, IDENTIFIER_RECORD), { force: true }));
  assert.equal(r.sources.second.status, 'ok', JSON.stringify(r.sources));
});

// ---------------- C. Retrieval-state validation and persistence failures ----------------

test('FR-C1 malformed nested retrieval records fail closed (never read as "no restriction"); genuine legacy files are still read', async () => {
  const h = await standingHome([source('alpha', { host: 'one.example' })]);
  const legacy = { sources: { alpha: { lastRequestAt: 1765490433050, etag: '"x"', lastModified: 'Thu, 11 Dec 2026 22:40:33 GMT', hold: { code: 'suspended-http-403', httpStatus: 403, at: '2026-12-11T22:40:33.050Z' } } },
    origins: { 'https://one.example': { blockedUntil: 1765494033050, batchAt: 1765490431000, batchRun: 'abc123', review: { code: 'suspended-http-403', httpStatus: 403, at: '2026-12-11T22:40:33.050Z' } } }, requests: 3, lastWireAt: 1765490433050,
    clearances: [{ sourceId: 'alpha', hold: { code: 'redirect' }, basis: 'checked by hand', reviewedAt: '2026-12-10' }] };
  writeFileSync(join(h.home, FETCH_STATE_FILE), JSON.stringify(legacy));
  assert.equal(readFetchState(h.ctx).origins['https://one.example'].blockedUntil, 1765494033050, 'a genuine file is read');
  writeFileSync(join(h.home, FETCH_STATE_FILE), JSON.stringify({ sources: {} }));
  assert.deepEqual(readFetchState(h.ctx).origins, {}, 'an older file without origins is read');
  const bad = [
    ['a source record that is not an object', { sources: { alpha: 'held' } }],
    ['a back-off that is not a time', { origins: { 'https://one.example': { blockedUntil: 'tomorrow' } } }],
    ['a negative back-off', { origins: { 'https://one.example': { blockedUntil: -5 } } }],
    ['an interval time that is not a number', { sources: { alpha: { lastRequestAt: '2026-12-11' } } }],
    ['a batch time that is not a number', { origins: { 'https://one.example': { batchAt: null } } }],
    ['a hold without a code', { sources: { alpha: { hold: { httpStatus: 403 } } } }],
    ['a hold that is not an object', { sources: { alpha: { hold: true } } }],
    ['a review that is a string', { origins: { 'https://one.example': { review: 'suspended' } } }],
    ['a reservation time that is not a number', { sources: { alpha: { reservedAt: {} } } }],
    ['a request count that is not a number', { requests: 'many' }],
  ];
  for (const [name, st] of bad) {
    writeFileSync(join(h.home, FETCH_STATE_FILE), JSON.stringify({ sources: {}, origins: {}, ...st }));
    assert.throws(() => readFetchState(h.ctx), e => e.code === 'retrieval-state-unreadable', name);
    assert.equal(holdsFor(h.ctx, [{ id: 'alpha', scope: { feedUrls: ['https://one.example/feed.xml'] } }]).alpha.code, 'retrieval-state-unreadable', `${name}: held`);
    const net = fictionalNetwork();
    await assert.rejects(simulate(h.ctx, net), e => e.code === 'retrieval-state-unreadable', `${name}: the Refresh is refused`);
    assert.equal(net.log.length, 0, `${name}: nothing requested`);
  }
});

test('FR-C2 a publisher restriction whose header-time write fails stops the collection: nothing more is requested, the failure is reported, and the reservation and existing holds stay', async () => {
  const h = await standingHome(twoFeeds());
  updateFetchState(h.ctx, st => { st.sources.other = { hold: { code: 'redirect', httpStatus: 301, at: '2026-12-01T00:00:00.000Z' } }; });
  const net = fictionalNetwork(url => (url.endsWith('/a.xml') ? { status: 429, headers: { 'retry-after': '7200' } } : {}));
  const a = access(h.ctx);
  // Writes that would record a back-off fail (as a full disk or a locked file would); every other write succeeds.
  const update = fn => { const probe = a.read(); const before = JSON.stringify(probe.origins); fn(probe); if (JSON.stringify(probe.origins) !== before && Object.values(probe.origins).some(o => o.blockedUntil)) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }); return a.update(fn); };
  let t = Date.now(), m = 0;
  const core = createTransportCore({ plan: planFor(h.ctx, t), userAgent: UA, fetchImpl: net.fetchImpl, read: a.read, update, now: () => t, mono: () => m, sleep: async ms => { m += ms; t += ms; } });
  const ra = await core.get('https://two.example/a.xml');
  const rb = await core.get('https://two.example/b.xml');
  assert.equal(ra.code, 'retrieval-state-write-failed', JSON.stringify(ra));
  assert.equal(rb.code, 'retrieval-state-write-failed', 'the next request is refused');
  assert.equal(net.log.filter(e => e.path === '/b.xml').length, 0, 'nothing more was requested');
  assert.equal(core.stats().persistenceFailure, 'retrieval-state-write-failed');
  const st = readJson(h.ctx, FETCH_STATE_FILE, null);
  assert.ok(st.sources.first.lastRequestAt > 0, 'the reservation stays'); assert.equal(st.sources.other.hold.code, 'redirect', 'existing holds stay');
});

test('FR-C3 the everyday Refresh stops at a known persistence failure and says so: later origins are not collected', async () => {
  const h = await standingHome([source('alpha', { host: 'one.example' }), source('beta', { host: 'two.example' })]);
  const net = fictionalNetwork(url => (url === 'https://one.example/feed.xml' ? { status: 503, headers: { 'retry-after': '3600' } } : {}));
  const factory = args => net.factory({ ...args, update: fn => { const probe = args.read(); const before = JSON.stringify(probe.origins); fn(probe); if (JSON.stringify(probe.origins) !== before && Object.values(probe.origins).some(o => o.blockedUntil)) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }); return args.update(fn); } });
  const st0 = readJson(h.ctx, FETCH_STATE_FILE, null); st0.sources.alpha.lastRequestAt -= 3600_000; atomicWrite(h.ctx, FETCH_STATE_FILE, st0);   // alpha's origin goes first
  const r = await simulate(h.ctx, net, { transportFactory: factory });
  assert.equal(r.out.persistenceFailure, 'retrieval-state-write-failed', JSON.stringify(r.out));
  assert.equal(r.out.outcomes.beta.outcome, 'deferred'); assert.equal(r.out.outcomes.beta.reason, 'retrieval-state-write-failed');
  assert.equal(r.log.filter(e => e.host === 'two.example').length, 0, 'the later origin was not collected');
});
