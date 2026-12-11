// The real session's network path, end to end and offline (11 December 2026). The first controlled RUSI trial attempt failed because the process-wide
// network guard installed by the real command line also refused the authorised production transport ("robots.txt unreachable (network-disabled)").
// These tests drive the ACTUAL command line (init, configure, identify, plan, approve, start), press Refresh through the session's own API, and let
// the real run entry and the PRODUCTION transport run unmodified, down to the connection itself. Below the guard, a test-only interceptor
// (wire-interceptor.mjs, imported first) answers DNS for one fictional host and turns its connections into loopback connections to a local TLS
// server with a certificate for that host. No real publisher is contacted and nothing reaches the internet.
import { wire, FICTIONAL_HOST, FICTIONAL_ADDRESS, startFictionalPublisher } from './wire-interceptor.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { mkdtempSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { main } from '../src/personal/app/cli-real.mjs';
import * as guard from '../src/personal/app/guard.mjs';
const { NetworkRefused } = guard;
import { openHome, readJson } from '../src/personal/app/home.mjs';
import { RUNS_DIR } from '../src/personal/app/real-run.mjs';
import { FETCH_STATE_FILE } from '../src/personal/app/fetch-state.mjs';
import { rssOf } from '../src/personal/app/feeds.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ORIGIN = `https://${FICTIONAL_HOST}`;
// The reviewed RUSI proposal, with its publisher address replaced by the fictional host: the same configuration shape, identification, limits and plan.
const proposal = () => JSON.parse(readFileSync(join(ROOT, 'docs/sources/proposed-inactive/personal-rusi-real-configuration.json'), 'utf8').split('https://www.rusi.org').join(ORIGIN).split('www.rusi.org').join(FICTIONAL_HOST));
const HEADLINES = ['Sample: fictional publication headline', 'Sample: fictional commentary headline'];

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
  return { home, quiet, plan: p.plan, hash: p.hash };
}

test('RN-1 the actual command line, Refresh, the real run entry and the PRODUCTION transport reach the guarded connection boundary: exactly robots.txt and the two approved feeds, once, identified, over validated TLS', { timeout: 120_000 }, async () => {
  const P = proposal().firstRunPlan, [a, b] = P.sources.map(s => s.feedUrl);
  const item = (t, n) => ({ title: t, link: `${ORIGIN}/commentary/fictional-${n}`, published: Date.now() - 3600_000 * n, summary: 'Fictional description that is never kept' });
  const publisher = await startFictionalPublisher({
    '/robots.txt': { type: 'text/plain', body: 'User-agent: *\nAllow: /\n' },
    [new URL(a).pathname]: { type: 'application/rss+xml', body: rssOf({ id: 'fictional', name: 'Fictional publisher', homepage: ORIGIN + '/' }, [item(HEADLINES[0], 1)]) },
    [new URL(b).pathname]: { type: 'application/rss+xml', body: rssOf({ id: 'fictional', name: 'Fictional publisher', homepage: ORIGIN + '/' }, [item(HEADLINES[1], 2)]) },
  });
  const { home, quiet, hash } = await preparedHome();
  let s = null, down = null;
  try {
    await main(['start', '--home', home, '--port', '0'], { ...quiet, onSession: (x, d) => { s = x; down = d; } });
    // Opening makes no request: nothing at the connection boundary, nothing at the publisher, the approval unspent.
    await new Promise(r => setTimeout(r, 300));
    assert.deepEqual(wire.connects, [], 'opening made no connection'); assert.deepEqual(wire.requests, [], 'opening made no request');
    assert.equal((await main(['status', '--home', home], quiet)).approval, 'approved and unused');

    const r = JSON.parse((await call(s, '/api/refresh', { method: 'POST', body: {} })).text); await s.idle();
    const st = JSON.parse((await call(s, '/api/state')).text);
    assert.equal(st.lastAttempt.kind, 'ok', `the approved run read both sources: ${JSON.stringify(st.lastAttempt)}`); assert.equal(st.lastAttempt.ok, 2); assert.equal(r.status, 'ok');
    // Exactly the approved requests, in order, each once, with the product-only identifier and nothing personal.
    assert.deepEqual(wire.requests.map(q => q.path), ['/robots.txt', new URL(a).pathname, new URL(b).pathname]);
    for (const q of wire.requests) { assert.equal(q.method, 'GET'); assert.equal(q.userAgent, `ObservablePersonal/${JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version}`); assert.equal(q.cookie, undefined); assert.equal(q.referer, undefined); assert.equal(q.servername, FICTIONAL_HOST, 'TLS server name sent'); }
    // Each request went through the guard's connection boundary: its own socket (no reuse), port 443, resolved by the guarded lookup to a public address.
    assert.equal(wire.connects.length, 3, 'one connection per request, no reuse');
    for (const c of wire.connects) { assert.equal(c.host, FICTIONAL_HOST); assert.equal(c.port, 443); assert.equal(c.viaLookup, true); assert.equal(c.address, FICTIONAL_ADDRESS); }
    assert.deepEqual(wire.refused, [], 'nothing tried to reach any other host');
    // Reading-only stories are shown in Reading now, from memory.
    const live = (await call(s, '/live/')).text; for (const h of HEADLINES) assert.ok(live.includes(h), `Reading now shows ${h}`);

    // Replay: the approval is spent; a second Refresh makes no request.
    const again = JSON.parse((await call(s, '/api/refresh', { method: 'POST', body: {} })).text); await s.idle();
    assert.equal(again.status, 'no-approved-run'); assert.equal(wire.requests.length, 3); assert.equal(wire.connects.length, 3);
    assert.match((await main(['status', '--home', home], quiet)).approval, /not usable \(approval-already-used\)/);

    // While the session runs, the guard still refuses every direct route out, including to the approved host itself.
    assert.throws(() => https.request(`${ORIGIN}/robots.txt`), NetworkRefused);
    assert.throws(() => https.get(a), NetworkRefused);
    await assert.rejects(fetch(a), NetworkRefused);
    assert.throws(() => http.request(`http://${FICTIONAL_HOST}/`), NetworkRefused);
    assert.throws(() => net.connect({ host: FICTIONAL_HOST, port: 443 }), NetworkRefused, 'a socket the connector did not make is refused even to the approved host');
    assert.equal(wire.connects.length, 3, 'none of those reached the connection layer');

    // The content-free run record: requests attempted, and how many of them the publisher answered (evidence it received them).
    const ctx = openHome(home), runs = readdirSync(join(home, RUNS_DIR)), rec = readJson(ctx, `${RUNS_DIR}/${runs[0]}`, null);
    assert.equal(runs.length, 1); assert.equal(rec.planHash, hash); assert.equal(rec.requests, 3);
    assert.deepEqual(rec.wire, { attempted: 3, answered: 3, refusedLocally: 0, noAnswer: 0 });
    assert.ok(!JSON.stringify(rec).includes('Sample:'), 'no wording in the run record');
    assert.ok(!readFileSync(join(home, FETCH_STATE_FILE), 'utf8').includes('Sample:'));
  } finally { if (down) await down(); await publisher.close(); }
});

test('RN-2 the approved connector is a narrow capability: exact addresses only, its own sockets only, public hosts by name over https on 443, refused once revoked', async () => {
  // (The guard is installed by RN-1's command line in this process; install order does not matter for these checks.)
  const { issueApprovedConnector } = guard; assert.equal(typeof issueApprovedConnector, 'function', 'the guard issues approved connectors');
  for (const bad of [[], ['http://feeds.fictional-publisher.example/a.xml'], ['https://127.0.0.1/a.xml'], ['https://localhost/a.xml'], ['https://printer.local/a.xml'], ['https://feeds.fictional-publisher.example:8443/a.xml'], ['https://user:pw@feeds.fictional-publisher.example/a.xml'], [42]])
    assert.throws(() => issueApprovedConnector(bad), NetworkRefused, JSON.stringify(bad));
  const c = issueApprovedConnector([`${ORIGIN}/robots.txt`]);
  for (const other of [`${ORIGIN}/other.xml`, `${ORIGIN}/robots.txt?x=1`, `${ORIGIN}/robots.txt#f`, 'https://elsewhere.example/robots.txt', `http://${FICTIONAL_HOST}/robots.txt`, new URL(`${ORIGIN}/robots.txt`)])
    await assert.rejects(c.request(other), NetworkRefused, String(other));
  assert.equal(c.stats().connecting, 0, 'none of those was handed to a connection');
  c.revoke();
  await assert.rejects(c.request(`${ORIGIN}/robots.txt`), NetworkRefused, 'a revoked connector refuses its own address');
  assert.equal(c.stats().connecting, 0);
});

test('RN-3 only the production transport can obtain a connector, and nothing on the fictional preview path can reach it', () => {
  const walk = d => readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]);
  const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  const files = [...walk(join(ROOT, 'src')), ...walk(join(ROOT, 'scripts'))].filter(f => f.endsWith('.mjs'));
  const users = files.filter(f => /issueApprovedConnector/.test(strip(readFileSync(f, 'utf8')))).map(f => f.slice(ROOT.length).replace(/^[\\/]/, '').split(/[\\/]/).join('/')).sort();
  assert.deepEqual(users, ['src/personal/app/guard.mjs', 'src/personal/app/real-transport.mjs'], 'defined in the guard, used only by the production transport');
  const t = strip(readFileSync(join(ROOT, 'src/personal/app/real-transport.mjs'), 'utf8'));
  assert.equal((t.match(/issueApprovedConnector\(/g) || []).length, 1, 'one call, inside createProductionTransport');
  // The preview command line and server import neither the real run nor the production transport (the chain to a connector).
  for (const f of ['src/personal/app/cli.mjs', 'src/personal/app/server.mjs']) assert.doesNotMatch(strip(readFileSync(join(ROOT, f), 'utf8')), /real-run|real-transport|issueApprovedConnector/, f);
});

test('RN-4 the guard refuses every form of socket connection to a non-loopback host, including the internal form net.connect and tls.connect use (which it did not read before 11 December 2026)', async () => {
  guard.installNetworkGuard();
  const tls = await import('node:tls');
  const before = wire.refused.length;
  for (const [name, open] of [
    ['net.connect(options)', () => net.connect({ host: 'example.com', port: 443 })],
    ['net.createConnection(port, host)', () => net.createConnection(443, 'example.com')],
    ['net.connect to the approved host itself', () => net.connect({ host: FICTIONAL_HOST, port: 443 })],
    ['tls.connect(options)', () => tls.connect({ host: 'example.com', port: 443, servername: 'example.com' })],
    ['socket.connect(port, host)', () => new net.Socket().connect(443, 'example.com')],
    ['socket.connect(options) with a lookup', () => new net.Socket().connect({ host: 'example.com', port: 443, lookup: () => {} })],
  ]) assert.throws(open, NetworkRefused, name);
  assert.equal(wire.refused.length, before, 'refused by the guard itself: nothing reached the layer beneath it');
  // loopback is still allowed (the local server, the session's own API)
  const srv = net.createServer(c => c.end()); await new Promise(r => srv.listen(0, '127.0.0.1', r));
  await new Promise((ok, bad) => net.connect({ host: '127.0.0.1', port: srv.address().port }, ok).on('error', bad)); srv.close();
});

test('RN-5 the run record tells attempts apart: answered by the publisher, refused inside this program (nothing sent), or sent without an answer', async () => {
  const { createTransportCore } = await import('../src/personal/app/real-transport.mjs');
  const P = proposal().firstRunPlan, now = Date.now();
  const plan = { ...P, homeId: 'c'.repeat(24), createdAt: new Date(now - 60_000).toISOString(), expiresAt: new Date(now + 3600_000).toISOString() };
  const UA = `ObservablePersonal/${JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version}`;
  const run = async fetchImpl => { let st = null; const t = createTransportCore({ plan, userAgent: UA, fetchImpl, load: () => st, save: x => { st = x; }, sleep: async () => {} }); await t.get(plan.sources[0].feedUrl); return t.stats().wire; };
  // the guard refusing (what happened in the first trial attempt): counted as an attempt, recorded as refused locally, nothing answered
  assert.deepEqual(await run(async () => { throw new NetworkRefused('https.request'); }), { attempted: 1, answered: 0, refusedLocally: 1, noAnswer: 0 });
  assert.deepEqual(await run(async () => { throw Object.assign(new Error('unsafe destination'), { code: 'EUNSAFEDEST' }); }), { attempted: 1, answered: 0, refusedLocally: 1, noAnswer: 0 });
  // a connection or TLS failure: sent, no answer (whether the publisher saw it is unknown)
  assert.deepEqual(await run(async () => { throw Object.assign(new Error('reset'), { code: 'ECONNRESET' }); }), { attempted: 1, answered: 0, refusedLocally: 0, noAnswer: 1 });
  // an HTTP answer: robots.txt 404 (no robots.txt), then the feed: two answered
  const answer = (status, type, body) => ({ status, headers: { get: k => (k === 'content-type' ? type : null) }, body: [Buffer.from(body)] });
  assert.deepEqual(await run(async u => u.endsWith('/robots.txt') ? answer(404, 'text/plain', '') : answer(200, 'application/rss+xml', '<rss/>')), { attempted: 2, answered: 2, refusedLocally: 0, noAnswer: 0 });
});
