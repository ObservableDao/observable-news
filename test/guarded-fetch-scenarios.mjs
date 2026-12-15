// The shared guarded transport (src/ingest/fetcher.mjs, guardedFetch) end to end and offline, one scenario per process, run by
// test/guarded-fetch.test.mjs (not itself a test file). As in the Personal network scenarios, the process trusts only a throwaway test CA
// (NODE_EXTRA_CA_CERTS) and the wire interceptor (imported first) answers DNS for one fictional host with a public-looking address and turns its
// connections into loopback connections to a local TLS server. So guardedFetch runs UNMODIFIED: its URL check, its guarded lookup, TLS with
// certificate validation, port 443. No real publisher is contacted and nothing reaches the internet. Usage: node guarded-fetch-scenarios.mjs <name>
import { FICTIONAL_HOST, startFictionalPublisher } from './wire-interceptor.mjs';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { getEventListeners } from 'node:events';
import { performance } from 'node:perf_hooks';
import { createFetcher, fetchSourceWith, guardedFetch } from '../src/ingest/fetcher.mjs';
import { PLAN, URLS, HOST as EASA_HOST, PLAN_HASH, TOOL, loadApproval, runInspection } from '../src/personal/inspect/easa-structure.mjs';

const ORIGIN = `https://${FICTIONAL_HOST}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms, what) => { const t0 = Date.now(); while (!f()) { if (Date.now() - t0 > ms) throw new Error(`timed out after ${ms} ms waiting for: ${what}`); await sleep(20); } };
// A watchdog: before the correction a body could stall for ever, so every step that should end is bounded here and reported as "did not end".
const ends = (p, ms, what) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(`DID NOT END within ${ms} ms: ${what}`)), ms); })]).finally(() => clearTimeout(t)); };
const timers = () => process.getActiveResourcesInfo().filter(x => x === 'Timeout').length;

const TEXT = `<rss version="2.0"><channel><title>Fictional</title>${'<item><title>Fictional story</title></item>'.repeat(400)}</channel></rss>`;
const ENC = { gzip: zlib.gzipSync, deflate: zlib.deflateSync, br: zlib.brotliCompressSync };
// A response whose headers and the first part of the body arrive, then nothing more (the connection stays open).
const stalled = enc => (req, res) => {
  res.writeHead(200, { 'content-type': 'application/rss+xml', ...(enc ? { 'content-encoding': enc } : {}) });
  res.write(enc ? ENC[enc](TEXT).subarray(0, 40) : TEXT.slice(0, 200));
};
// Bytes that claim to be gzip but are not; the connection stays open afterwards.
const malformed = (req, res) => { res.writeHead(200, { 'content-type': 'application/rss+xml', 'content-encoding': 'gzip' }); res.write(Buffer.from('this is not gzip data at all, fictional')); };
// A compressed body far larger, once decompressed, than any limit, sent for as long as the connection is open.
const huge = (req, res) => {
  res.writeHead(200, { 'content-type': 'application/rss+xml', 'content-encoding': 'gzip' });
  const gz = zlib.createGzip(); gz.pipe(res); const block = Buffer.alloc(64 * 1024, 0x61);
  const pump = () => { if (res.destroyed || res.writableEnded) return; while (gz.write(block)) { if (res.destroyed) return; } gz.once('drain', pump); };
  res.on('close', () => gz.destroy()); pump();
};
// The connection is dropped part-way through a compressed body.
const dropped = (req, res) => { res.writeHead(200, { 'content-type': 'application/rss+xml', 'content-encoding': 'gzip' }); res.write(zlib.gzipSync(TEXT).subarray(0, 60), () => setTimeout(() => req.socket.destroy(), 50)); };
const whole = enc => (req, res) => { res.writeHead(200, { 'content-type': 'application/rss+xml', ...(enc ? { 'content-encoding': enc } : {}) }); res.end(enc ? ENC[enc](TEXT) : TEXT); };
const ROUTES = {
  '/robots.txt': { status: 404, type: 'text/plain', body: 'none' },
  '/stall-gzip.xml': stalled('gzip'), '/stall-deflate.xml': stalled('deflate'), '/stall-br.xml': stalled('br'), '/stall-plain.xml': stalled(null),
  '/malformed.xml': malformed, '/huge.xml': huge, '/dropped.xml': dropped,
  '/ok-gzip.xml': whole('gzip'), '/ok-deflate.xml': whole('deflate'), '/ok-br.xml': whole('br'), '/ok-plain.xml': whole(null),
};

const S = {
  // GF-1: the fetcher's time limit ends a stalled body, decompression included, for every encoding; the connection is closed and the timer released.
  async 'GF-1'(pub) {
    for (const enc of ['gzip', 'deflate', 'br', 'plain']) {
      const t0 = timers(), f = createFetcher({ timeoutMs: 1500 }), start = performance.now();
      const r = await ends(f.get(`${ORIGIN}/stall-${enc}.xml`), 8000, `a stalled ${enc} body under a 1.5 s time limit`);
      const ms = performance.now() - start;
      assert.equal(r.status, 'error', enc); assert.equal(r.code, 'timeout', `${enc}: ${JSON.stringify(r)}`);
      assert.ok(ms >= 1400 && ms < 4000, `${enc}: ended after ${Math.round(ms)} ms, at the time limit`);
      await until(() => pub.openConnections() === 0, 3000, `${enc}: the connection closed`);
      assert.equal(timers(), t0, `${enc}: no timer left behind`);
      console.log(`TIMING GF-1 ${enc} ${Math.round(ms)} ms`);
    }
    // The same through collect()'s adapter (Public collection).
    const r = await ends(fetchSourceWith(createFetcher({ timeoutMs: 1500 }))({ feeds: [{ url: `${ORIGIN}/stall-gzip.xml` }] }), 8000, 'fetchSourceWith on a stalled gzip body');
    assert.deepEqual(r, { status: 'error', code: 'timeout' });
    await until(() => pub.openConnections() === 0, 3000, 'the adapter\'s connection closed');
  },
  // GF-2: a caller's own cancellation while the body is being read or decompressed: the reader gets an AbortError at once, the connection closes and
  // the transport's listener on the caller's signal is removed.
  async 'GF-2'(pub) {
    for (const enc of ['gzip', 'deflate', 'br', 'plain']) {
      const ac = new AbortController();
      const res = await ends(guardedFetch(`${ORIGIN}/stall-${enc}.xml`, { signal: ac.signal }), 5000, 'headers');
      assert.equal(res.status, 200);
      const reading = (async () => { for await (const c of res.body) void c; })();
      await sleep(150); const t = performance.now(); ac.abort();
      await assert.rejects(ends(reading, 3000, `reading a ${enc} body after the caller aborted`), e => e.name === 'AbortError', enc);
      assert.ok(performance.now() - t < 1000, `${enc}: the reader saw the abort at once`);
      await until(() => pub.openConnections() === 0, 3000, `${enc}: the connection closed`);
      assert.equal(getEventListeners(ac.signal, 'abort').length, 0, `${enc}: the listener on the caller's signal was removed`);
    }
  },
  // GF-3: malformed compressed data: the error reaches the reader, and the request and connection are closed although the server keeps it open.
  async 'GF-3'(pub) {
    const t0 = timers(), f = createFetcher({ timeoutMs: 10_000 }), start = performance.now();
    const r = await ends(f.get(`${ORIGIN}/malformed.xml`), 8000, 'malformed gzip through the fetcher');
    assert.equal(r.status, 'error'); assert.match(String(r.code), /^Z_|ERR_/, JSON.stringify(r)); assert.ok(performance.now() - start < 3000, 'at once, not at the time limit');
    await until(() => pub.openConnections() === 0, 3000, 'the connection to the server that kept it open was closed');
    assert.equal(timers(), t0, 'no timer left behind');
    const ac = new AbortController(), res = await guardedFetch(`${ORIGIN}/malformed.xml`, { signal: ac.signal });
    await assert.rejects(ends((async () => { for await (const c of res.body) void c; })(), 3000, 'reading malformed gzip directly'), e => e && e.name !== 'AbortError');
    await until(() => pub.openConnections() === 0, 3000, 'the direct request\'s connection closed');
    assert.equal(getEventListeners(ac.signal, 'abort').length, 0, 'listener removed after a failure');
  },
  // GF-4: an oversized response (decompressed size over the limit, the server still sending): stopped, connection closed, no timer left.
  async 'GF-4'(pub) {
    const t0 = timers(), f = createFetcher({ timeoutMs: 10_000, maxBytes: 256 * 1024 });
    const r = await ends(f.get(`${ORIGIN}/huge.xml`), 8000, 'an oversized compressed body');
    assert.deepEqual([r.status, r.code], ['error', 'too-large']);
    await until(() => pub.openConnections() === 0, 3000, 'the connection closed');
    assert.equal(timers(), t0, 'no timer left behind');
    // A caller that stops reading early (EASA's reader, or a break) without aborting: the body is destroyed and the connection closes.
    const ac = new AbortController(), res = await guardedFetch(`${ORIGIN}/huge.xml`, { signal: ac.signal });
    let n = 0; for await (const c of res.body) { n += c.length; if (n > 64 * 1024) break; }
    await until(() => pub.openConnections() === 0, 3000, 'abandoning the body closed the connection');
    assert.equal(getEventListeners(ac.signal, 'abort').length, 0, 'listener removed when the body was abandoned');
  },
  // GF-5: a connection dropped part-way through a compressed body: the reader gets an error at once, nothing waits for the time limit.
  async 'GF-5'(pub) {
    const t0 = timers(), f = createFetcher({ timeoutMs: 10_000 }), start = performance.now();
    const r = await ends(f.get(`${ORIGIN}/dropped.xml`), 8000, 'a dropped compressed body');
    assert.equal(r.status, 'error', JSON.stringify(r)); assert.notEqual(r.code, 'timeout'); assert.ok(performance.now() - start < 3000, 'at once');
    assert.equal(timers(), t0, 'no timer left behind');
    await until(() => pub.openConnections() === 0, 3000, 'no connection left');
  },
  // GF-6: unchanged on success: every encoding decompressed in full, listeners released, connections closed, no timer left, and the safeguards in
  // front of the transport still refuse (unsafe destination, non-default port) before any connection.
  async 'GF-6'(pub) {
    for (const enc of ['gzip', 'deflate', 'br', 'plain']) {
      const t0 = timers(), r = await ends(createFetcher({ timeoutMs: 5000 }).get(`${ORIGIN}/ok-${enc}.xml`), 8000, `a whole ${enc} body`);
      assert.equal(r.status, 200, enc); assert.equal(r.body.toString('utf8'), TEXT, `${enc}: decompressed exactly`);
      await until(() => pub.openConnections() === 0, 3000, `${enc}: connection closed`); assert.equal(timers(), t0, `${enc}: no timer left`);
      const ac = new AbortController(), res = await guardedFetch(`${ORIGIN}/ok-${enc}.xml`, { signal: ac.signal }); for await (const c of res.body) void c;
      assert.equal(getEventListeners(ac.signal, 'abort').length, 0, `${enc}: listener removed at the end of the body`);
    }
    for (const u of ['https://127.0.0.1/', `${ORIGIN}:8443/x`, 'https://10.0.0.1/', 'ftp://feeds.example.org/']) await assert.rejects(guardedFetch(u), e => e.code === 'EUNSAFEDEST', u);
    const before = pub.openConnections(); const ac = new AbortController(); ac.abort();
    await assert.rejects(guardedFetch(`${ORIGIN}/ok-plain.xml`, { signal: ac.signal }), e => e.name === 'AbortError', 'an already-aborted signal sends nothing');
    assert.equal(pub.openConnections(), before);
  },
  // GF-7: the EASA structure-inspection tool with the production transport (fictional host in place of the EASA host): a stalled compressed feed body
  // ends at the tool's reviewed 20 s time limit with stop "timeout", no further request, and the connection closed.
  async 'GF-7'(pub) {
    const map = u => u.replace(`https://${EASA_HOST}`, ORIGIN);
    const seen = [];
    const fetchImpl = (url, o) => { seen.push(url); return guardedFetch(map(url).replace(/\/newsroom-and-events\/news\/feed\.xml$/, '/stall-gzip.xml').replace(/\/robots\.txt$/, '/easa-robots.txt'), o); };
    const ID = { activatedAt: '2026-12-01T00:00:00Z', contactUrl: 'https://contact.example/observable', contactRouteMonitored: false };
    const today = new Date().toISOString().slice(0, 10);
    const { approval } = loadApproval({ approval: { id: 'easa-structure-fictional-gf', by: 'test', tool: TOOL, at: today, validFrom: today, validUntil: today, planHash: PLAN_HASH, urls: [...URLS], homeId: 'b'.repeat(24) } });
    assert.ok(approval, 'a fictional approval for this offline scenario only');
    const start = performance.now();
    const out = await ends(runInspection({ approval, identifierRecord: ID, homeId: 'b'.repeat(24), consume: async () => {}, version: '1.0.0', fetchImpl, sleep: async () => {}, clock: () => 0 }), 40_000, 'the EASA inspection on a stalled feed');
    const ms = performance.now() - start;
    assert.deepEqual(out.stopped, { seq: 2, code: 'timeout' }, JSON.stringify(out.stopped)); assert.equal(out.requestsMade, 2, 'no further request after the stop');
    assert.ok(ms >= PLAN.limits.timeoutMs - 500 && ms < PLAN.limits.timeoutMs + 5000, `ended at the reviewed time limit (${Math.round(ms)} ms)`);
    assert.deepEqual(seen.map(u => new URL(u).pathname), ['/robots.txt', '/newsroom-and-events/news/feed.xml']);
    await until(() => pub.openConnections() === 0, 3000, 'the connection closed');
    console.log(`TIMING GF-7 ${Math.round(ms)} ms`);
  },
  // GF-8 (caller audit): the EASA tool stops at a redirect without reading the body; the response must still be ended and its connection closed,
  // not left open until the server gives up.
  async 'GF-8'(pub) {
    const fetchImpl = (url, o) => guardedFetch(url.replace(`https://${EASA_HOST}`, ORIGIN).replace(/\/robots\.txt$/, '/redirect-open.txt'), o);
    const ID = { activatedAt: '2026-12-01T00:00:00Z', contactUrl: 'https://contact.example/observable', contactRouteMonitored: false };
    const today = new Date().toISOString().slice(0, 10);
    const { approval } = loadApproval({ approval: { id: 'easa-structure-fictional-gf8', by: 'test', tool: TOOL, at: today, validFrom: today, validUntil: today, planHash: PLAN_HASH, urls: [...URLS], homeId: 'b'.repeat(24) } });
    const t0 = timers();
    const out = await ends(runInspection({ approval, identifierRecord: ID, homeId: 'b'.repeat(24), consume: async () => {}, version: '1.0.0', fetchImpl, sleep: async () => {}, clock: () => 0 }), 10_000, 'the EASA inspection on a redirect');
    assert.deepEqual(out.stopped, { seq: 1, code: 'robots-redirect' }, JSON.stringify(out.stopped)); assert.equal(out.requestsMade, 1);
    await until(() => pub.openConnections() === 0, 3000, 'the redirect response was ended and its connection closed');
    assert.equal(timers(), t0, 'no timer left behind');
  },
};

const name = process.argv[2];
if (!S[name]) { console.error(`unknown scenario ${name}`); process.exit(2); }
const pub = await startFictionalPublisher({ ...ROUTES, '/redirect-open.txt': (req, res) => { res.writeHead(302, { location: `${ORIGIN}/elsewhere.txt`, 'content-type': 'text/plain' }); res.write('moved'); }, '/easa-robots.txt': { status: 200, type: 'text/plain', body: 'User-agent: *\nDisallow: /private/\n' } });
try { await S[name](pub); console.log(`PASS ${name}`); }
catch (e) { console.error(`FAIL ${name}: ${e && e.stack || e}`); process.exitCode = 1; }
finally { await pub.close(); }
process.exit(process.exitCode || 0);   // a stalled body left by a failure must not keep the process alive
