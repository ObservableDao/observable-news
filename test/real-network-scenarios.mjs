// The offline network scenarios, run one per process by test/personal-real-network.test.mjs (not itself a test file). Each process trusts only
// the throwaway test CA (NODE_EXTRA_CA_CERTS) and has the wire interceptor beneath the network guard (imported first), so the real production
// path runs down to a validated TLS connection to a fictional host, with no real network. Usage: node real-network-scenarios.mjs <scenario>
import { wire, FICTIONAL_HOST, FICTIONAL_ADDRESS, startFictionalPublisher } from './wire-interceptor.mjs';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import zlib from 'node:zlib';
import { getEventListeners } from 'node:events';
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { main } from '../src/personal/app/cli-real.mjs';
import { NetworkRefused, installNetworkGuard } from '../src/personal/app/guard.mjs';
import { createProductionTransport } from '../src/personal/app/real-transport.mjs';
import { openHome, readJson } from '../src/personal/app/home.mjs';
import { RUNS_DIR } from '../src/personal/app/real-run.mjs';
import { FETCH_STATE_FILE } from '../src/personal/app/fetch-state.mjs';
import { rssOf } from '../src/personal/app/feeds.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ORIGIN = `https://${FICTIONAL_HOST}`;
const VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version, UA = `ObservablePersonal/${VERSION}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms, what) => { const t0 = Date.now(); while (!f()) { if (Date.now() - t0 > ms) throw new Error(`timed out after ${ms} ms waiting for: ${what}`); await sleep(25); } };
// The reviewed RUSI proposal, with its publisher address replaced by the fictional host: the same configuration shape, identification, limits and plan.
const proposal = () => JSON.parse(readFileSync(join(ROOT, 'docs/sources/proposed-inactive/personal-rusi-real-configuration.json'), 'utf8').split('https://www.rusi.org').join(ORIGIN).split('www.rusi.org').join(FICTIONAL_HOST));
const HEADLINES = ['Sample: fictional publication headline', 'Sample: fictional commentary headline'];
const ROBOTS = { type: 'text/plain', body: 'User-agent: *\nAllow: /\n' };
const feed = (title, n) => ({ type: 'application/rss+xml', body: rssOf({ id: 'fictional', name: 'Fictional publisher', homepage: ORIGIN + '/' }, [{ title, link: `${ORIGIN}/commentary/fictional-${n}`, published: Date.now() - 3600_000 * n, summary: 'Fictional description that is never kept' }]) });
// A response that sends its headers and a first part of the body, then stalls (never ends).
const stalled = ({ gzip = false } = {}) => (req, res) => {
  res.writeHead(200, { 'content-type': 'application/rss+xml', ...(gzip ? { 'content-encoding': 'gzip' } : {}) });
  res.write(gzip ? zlib.gzipSync(`<rss version="2.0"><channel>${'x'.repeat(400)}`).subarray(0, 24) : '<rss version="2.0"><channel><title>Fictional</title>');
};

// The site build that opening starts runs npm in a child process; here it must fail at once, without any network: a stand-in npm-cli.js that exits 1.
const fakeNpm = join(mkdtempSync(join(tmpdir(), 'obs-fake-npm-')), 'npm-cli.js'); writeFileSync(fakeNpm, 'process.exit(1)\n');
process.env.npm_execpath = fakeNpm;

const call = (s, path, { method = 'GET', body } = {}) => new Promise((ok, bad) => {
  const headers = { host: `127.0.0.1:${s.port}`, ...(method === 'POST' ? { origin: `http://127.0.0.1:${s.port}`, 'content-type': 'application/json', 'x-obs-token': s.token, 'sec-fetch-site': 'same-origin' } : {}) };
  const q = http.request({ host: '127.0.0.1', port: s.port, path, method, headers }, m => { let b = ''; m.on('data', d => (b += d)); m.on('end', () => ok({ status: m.statusCode, text: b })); });
  q.on('error', bad); if (body !== undefined) q.write(JSON.stringify(body)); q.end();
});
async function preparedHome() {
  const dir = mkdtempSync(join(tmpdir(), 'obs-real-net-')), home = join(dir, 'personal'), quiet = { env: {}, out: () => {}, harness: true };
  const file = join(dir, 'proposal.json'); writeFileSync(file, JSON.stringify(proposal()));
  await main(['init', '--home', home], quiet);
  await main(['configure', '--home', home, '--file', file], quiet);
  await main(['identify', '--home', home, '--contact-route-monitored', 'no'], quiet);
  const p = await main(['plan', '--home', home, '--file', file], quiet);
  await main(['approve', '--home', home, '--hash', p.hash], quiet);
  return { home, quiet, hash: p.hash };
}
// Every direct route out is refused by the guard, including to the approved host itself, and none reaches the connection layer.
async function directRoutesRefused(what) {
  const before = wire.connects.length, refusedBefore = wire.refused.length, a = `${ORIGIN}${new URL(proposal().firstRunPlan.sources[0].feedUrl).pathname}`;
  assert.throws(() => https.request(`${ORIGIN}/robots.txt`), NetworkRefused, `https.request ${what}`);
  assert.throws(() => https.get(a), NetworkRefused, `https.get ${what}`);
  await assert.rejects(fetch(a), NetworkRefused, `fetch ${what}`);
  assert.throws(() => http.request(`http://${FICTIONAL_HOST}/`), NetworkRefused, `http.request ${what}`);
  assert.throws(() => net.connect({ host: FICTIONAL_HOST, port: 443 }), NetworkRefused, `net.connect to the approved host ${what}`);
  assert.throws(() => new net.Socket().connect({ host: FICTIONAL_HOST, port: 443, lookup: () => {} }), NetworkRefused, `socket.connect to the approved host ${what}`);
  assert.equal(wire.connects.length, before, `none reached the connection layer ${what}`); assert.equal(wire.refused.length, refusedBefore);
}
// A production transport for a one-source plan on the fictional host (the transport the real run entry uses; its own limits, real clock).
const transportPlan = (limits = {}) => { const now = Date.now(); return { version: 1, homeId: 'd'.repeat(24), createdAt: new Date(now - 60_000).toISOString(), expiresAt: new Date(now + 3600_000).toISOString(), sources: [{ sourceId: 'fictional-a', feedUrl: `${ORIGIN}/a.xml`, minIntervalMinutes: 60 }], limits: { maxBytes: 4096, timeoutMs: 5000, maxRedirects: 0, maxRequests: 3, defaultBackoffMinutes: 60, globalMinSpacingMs: 2000, originBatchMinutes: 60, ...limits } }; };
const production = (signal, limits) => { let st = null; return createProductionTransport({ plan: transportPlan(limits), userAgent: UA, load: () => st, save: x => { st = x; }, isPermitted: () => true, ...(signal ? { signal } : {}) }); };
const abortListeners = s => getEventListeners(s, 'abort').length;

const scenarios = {
  // The actual command line, Refresh, the real run entry and the production transport, end to end.
  async 'RN-1'() {
    const P = proposal().firstRunPlan, [a, b] = P.sources.map(s => s.feedUrl);
    const publisher = await startFictionalPublisher({ '/robots.txt': ROBOTS, [new URL(a).pathname]: feed(HEADLINES[0], 1), [new URL(b).pathname]: feed(HEADLINES[1], 2) });
    const { home, quiet, hash } = await preparedHome();
    let s = null, down = null;
    try {
      await main(['start', '--home', home, '--port', '0'], { ...quiet, onSession: (x, d) => { s = x; down = d; } });
      await sleep(300);
      assert.deepEqual(wire.connects, [], 'opening made no connection'); assert.deepEqual(wire.requests, [], 'opening made no request');
      assert.equal((await main(['status', '--home', home], quiet)).approval, 'approved and unused');
      const r = JSON.parse((await call(s, '/api/refresh', { method: 'POST', body: {} })).text); await s.idle();
      const st = JSON.parse((await call(s, '/api/state')).text);
      assert.equal(st.lastAttempt.kind, 'ok', `the approved run read both sources: ${JSON.stringify(st.lastAttempt)}`); assert.equal(st.lastAttempt.ok, 2); assert.equal(r.status, 'ok');
      assert.deepEqual(wire.requests.map(q => q.path), ['/robots.txt', new URL(a).pathname, new URL(b).pathname]);
      for (const q of wire.requests) { assert.equal(q.method, 'GET'); assert.equal(q.userAgent, UA); assert.equal(q.cookie, undefined); assert.equal(q.referer, undefined); assert.equal(q.servername, FICTIONAL_HOST, 'TLS server name sent'); }
      assert.equal(wire.connects.length, 3, 'one connection per request, no reuse');
      for (const c of wire.connects) { assert.equal(c.host, FICTIONAL_HOST); assert.equal(c.port, 443); assert.equal(c.viaLookup, true); assert.equal(c.address, FICTIONAL_ADDRESS); }
      assert.deepEqual(wire.refused, [], 'nothing tried to reach any other host');
      const live = (await call(s, '/live/')).text; for (const h of HEADLINES) assert.ok(live.includes(h), `Reading now shows ${h}`);
      const again = JSON.parse((await call(s, '/api/refresh', { method: 'POST', body: {} })).text); await s.idle();
      assert.equal(again.status, 'no-approved-run'); assert.equal(wire.requests.length, 3); assert.equal(wire.connects.length, 3);
      assert.match((await main(['status', '--home', home], quiet)).approval, /not usable \(approval-already-used\)/);
      await directRoutesRefused('after the run');
      const ctx = openHome(home), runs = readdirSync(join(home, RUNS_DIR)), rec = readJson(ctx, `${RUNS_DIR}/${runs[0]}`, null);
      assert.equal(runs.length, 1); assert.equal(rec.planHash, hash); assert.equal(rec.requests, 3);
      assert.deepEqual(rec.wire, { attempted: 3, answered: 3, refusedLocally: 0, noAnswer: 0 });
      assert.ok(!JSON.stringify(rec).includes('Sample:'), 'no wording in the run record');
      assert.ok(!readFileSync(join(home, FETCH_STATE_FILE), 'utf8').includes('Sample:'));
    } finally { if (down) await down(); await publisher.close(); }
  },

  // A stalled body ends within the configured time limit, on the production transport, with and without the session's stop signal, plain and
  // compressed; listeners are released and the connection closed.
  async 'RN-6'() {
    installNetworkGuard();
    for (const [name, gzip, withSignal] of [['plain, with the session stop signal', false, true], ['plain, without a stop signal', false, false], ['gzip, with the session stop signal', true, true], ['gzip, without a stop signal', true, false]]) {
      const publisher = await startFictionalPublisher({ '/robots.txt': ROBOTS, '/a.xml': stalled({ gzip }) });
      const stop = new AbortController(), t = production(withSignal ? stop.signal : null, { timeoutMs: 5000 });
      const t0 = Date.now(), r = await Promise.race([t.get(`${ORIGIN}/a.xml`), sleep(9000).then(() => 'still-hanging')]);
      const took = Date.now() - t0;
      assert.notEqual(r, 'still-hanging', `${name}: the stalled body was still being read after 9 s (time limit 5 s)`);
      assert.equal(r.code, 'timeout', `${name}: ${JSON.stringify(r)}`);
      assert.ok(took < 5000 + 1500, `${name}: ended ${took} ms after the request began (time limit 5000 ms, measured from before the 2000 ms spacing wait)`);
      assert.equal(abortListeners(stop.signal), 0, `${name}: no listener left on the stop signal`);
      await until(() => publisher.openConnections() === 0, 2000, `${name}: the connection is closed`);
      assert.deepEqual(t.stats().wire, { attempted: 2, answered: 2, refusedLocally: 0, noAnswer: 0 }, `${name}: robots.txt and the feed both answered (headers), then the body timed out`);
      t.close(); await publisher.close();
    }
  },

  // Listener and connection clean-up on success, an oversized body, and a connection that fails mid-body.
  async 'RN-9'() {
    installNetworkGuard();
    const cases = [
      ['success', () => feed('Sample: fictional ok', 1), r => assert.equal(r.status, 200)],
      ['oversized body (limit 4096 bytes)', () => (req, res) => { res.writeHead(200, { 'content-type': 'application/rss+xml' }); const chunk = 'x'.repeat(1024); let n = 0; const more = () => { while (n < 1000) { n++; if (!res.write(chunk)) return res.once('drain', more); } res.end(); }; more(); }, r => assert.equal(r.code, 'too-large')],
      ['oversized compressed body (decompressed beyond the limit)', () => (req, res) => { res.writeHead(200, { 'content-type': 'application/rss+xml', 'content-encoding': 'gzip' }); res.end(zlib.gzipSync('x'.repeat(1_000_000))); }, r => assert.equal(r.code, 'too-large')],
      ['connection dropped mid-body', () => (req, res) => { res.writeHead(200, { 'content-type': 'application/rss+xml' }); res.write('<rss version="2.0"><channel>'); setTimeout(() => req.socket.destroy(), 100); }, r => assert.equal(r.status, 'error')],
    ];
    for (const [name, route, check] of cases) {
      const publisher = await startFictionalPublisher({ '/robots.txt': ROBOTS, '/a.xml': route() });
      const stop = new AbortController(), t = production(stop.signal);
      const r = await Promise.race([t.get(`${ORIGIN}/a.xml`), sleep(9000).then(() => 'still-hanging')]);
      assert.notEqual(r, 'still-hanging', name); check(r);
      assert.equal(abortListeners(stop.signal), 0, `${name}: no listener left on the stop signal`);
      await until(() => publisher.openConnections() === 0, 2000, `${name}: the connection is closed`);
      t.close(); await publisher.close();
    }
  },

  // The actual session closed while a feed body is stalled: the in-flight body is aborted, no later request is made, nothing is adopted, the run
  // ends and records it; and while the connector is LIVE with that request held in flight, every direct route out is still refused.
  async 'RN-7'() {
    const P = proposal().firstRunPlan, [a, b] = P.sources.map(s => s.feedUrl);
    const publisher = await startFictionalPublisher({ '/robots.txt': ROBOTS, [new URL(a).pathname]: stalled(), [new URL(b).pathname]: feed(HEADLINES[1], 2) });
    const { home, quiet } = await preparedHome();
    let s = null, down = null;
    try {
      await main(['start', '--home', home, '--port', '0'], { ...quiet, onSession: (x, d) => { s = x; down = d; } });
      const pressed = call(s, '/api/refresh', { method: 'POST', body: {} }).catch(e => ({ closedWhileWaiting: e.code || true }));
      await until(() => wire.requests.some(q => q.path === new URL(a).pathname), 10_000, 'the first feed request is in flight');
      await sleep(300);   // its body has started and is stalled; the approved connector is live
      await directRoutesRefused('while the approved connector is live with a request in flight');
      const closedAt = Date.now(); await down(); down = null;
      await until(() => existsSync(join(home, RUNS_DIR)) && readdirSync(join(home, RUNS_DIR)).length === 1, 3000, 'the run ends and writes its record after the session closes');
      const ctx = openHome(home), rec = readJson(ctx, `${RUNS_DIR}/${readdirSync(join(home, RUNS_DIR))[0]}`, null);
      assert.ok(Date.now() - closedAt < 3000);
      await sleep(2500);   // longer than the spacing: a later request would have been made by now
      assert.deepEqual(wire.requests.map(q => q.path), ['/robots.txt', new URL(a).pathname], 'the second feed was never requested');
      assert.equal(rec.sources[P.sources[0].sourceId].status, 'error'); assert.match(JSON.stringify(rec.sources), /session-closed/);
      assert.equal(publisher.openConnections(), 0, 'the in-flight connection was closed');
      assert.match((await main(['status', '--home', home], quiet)).approval, /approval-already-used/, 'the approval stays spent');
      assert.equal(readJson(ctx, 'state/health.json', { lastSuccessfulRefresh: null }).lastSuccessfulRefresh, null, 'nothing was adopted or counted as read');
      await pressed;
    } finally { if (down) await down(); await publisher.close(); }
  },

  // TLS validation on the production path: an untrusted certificate, and a trusted one for another host name, are both refused, and no HTTP
  // request reaches the fictional publisher (the TCP connection does: the refusal is TLS validation itself).
  async 'RN-8'() {
    installNetworkGuard();
    for (const [cert, expected] of [['untrusted', /UNABLE_TO_VERIFY_LEAF_SIGNATURE|SELF_SIGNED|UNABLE_TO_GET_ISSUER/], ['wrong-host', /ERR_TLS_CERT_ALTNAME_INVALID/]]) {
      const publisher = await startFictionalPublisher({ '/robots.txt': ROBOTS, '/a.xml': feed('Sample: never fetched', 1) }, { cert });
      const before = wire.requests.length, connectsBefore = wire.connects.length, stop = new AbortController(), t = production(stop.signal);
      const r = await t.get(`${ORIGIN}/a.xml`);
      assert.equal(r.status, 'blocked', `${cert}: ${JSON.stringify(r)}`); assert.match(r.code, expected, `${cert}: ${r.code}`);
      assert.equal(wire.requests.length, before, `${cert}: no HTTP request reached the publisher`);
      assert.equal(wire.connects.length, connectsBefore + 1, `${cert}: the connection was made and refused at TLS validation`);
      assert.deepEqual(t.stats().wire, { attempted: 1, answered: 0, refusedLocally: 0, noAnswer: 1 }, `${cert}: an attempt without an HTTP response`);
      assert.equal(abortListeners(stop.signal), 0);
      t.close(); await publisher.close();
    }
  },
};

const name = process.argv[2];
if (!scenarios[name]) { console.error(`unknown scenario ${name}`); process.exit(2); }
try { await scenarios[name](); process.exit(0); } catch (e) { console.error(e && e.stack || e); process.exit(1); }
