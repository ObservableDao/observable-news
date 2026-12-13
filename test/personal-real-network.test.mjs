// The real session's network path, end to end and offline (11 December 2026). The first controlled RUSI trial attempt failed because the process-wide
// network guard installed by the real command line also refused the authorised production transport ("robots.txt unreachable (network-disabled)").
//
// RN-1 and RN-6 to RN-9 drive the real production path down to a validated TLS connection: the ACTUAL command line (init, configure, identify,
// plan, approve, start), Refresh through the session's own API, the real run entry and the PRODUCTION transport, unmodified. Each runs in its own
// Node process (test/real-network-scenarios.mjs) that trusts only a throwaway test CA made here, through NODE_EXTRA_CA_CERTS (read by every Node
// release at start, so no newer TLS API is needed and nothing is skipped on any supported Node 22 or later), with a test-only interceptor beneath
// the network guard (wire-interceptor.mjs) that answers DNS for one fictional host and turns its connections into loopback connections to a local
// TLS server. RN-2 to RN-5 run here. No real publisher is contacted and nothing reaches the internet.
import { wire, FICTIONAL_HOST, FICTIONAL_HOSTS } from './wire-interceptor.mjs';   // first: a safety net beneath the guard in this process too
import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import * as guard from '../src/personal/app/guard.mjs';
import { writeTestTls } from './tls-test-cert.mjs';

const { NetworkRefused } = guard;
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ORIGIN = `https://${FICTIONAL_HOST}`;
const proposal = () => JSON.parse(readFileSync(join(ROOT, 'docs/sources/proposed-inactive/personal-rusi-real-configuration.json'), 'utf8').split('https://www.rusi.org').join(ORIGIN).split('www.rusi.org').join(FICTIONAL_HOST));

// One folder of test TLS material for all scenarios; each scenario process is told to trust its CA, and nothing else is added.
const TLS_DIR = mkdtempSync(join(tmpdir(), 'obs-test-tls-')), CA_FILE = writeTestTls(TLS_DIR, FICTIONAL_HOST, FICTIONAL_HOSTS.slice(1));
const scenario = name => new Promise(ok => {
  const env = { ...process.env, OBS_TEST_TLS_DIR: TLS_DIR, NODE_EXTRA_CA_CERTS: CA_FILE }; delete env.NODE_TEST_CONTEXT;
  const c = spawn(process.execPath, [join(ROOT, 'test/real-network-scenarios.mjs'), name], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let out = ''; c.stdout.on('data', d => (out += d)); c.stderr.on('data', d => (out += d));
  c.on('close', code => ok({ code, out }));
});
const run = name => async () => { const r = await scenario(name); for (const l of r.out.split('\n').filter(x => x.startsWith('TIMING '))) console.log(l); assert.equal(r.code, 0, `scenario ${name} failed:\n${r.out}`); };

test('RN-1 the actual command line, Refresh, the real run entry and the PRODUCTION transport reach the guarded connection boundary: exactly robots.txt and the two approved feeds, once, identified, over validated TLS', { timeout: 120_000 }, run('RN-1'));
test('RN-6 a stalled response body ends within the configured time limit on the production transport, with and without the session stop signal, plain and compressed; listeners released, connection closed', { timeout: 120_000 }, run('RN-6'));
test('RN-7 closing the actual session while a feed body is stalled aborts it, makes no later request, adopts nothing and ends the run; while the connector is live with that request in flight, every direct route out is still refused', { timeout: 120_000 }, run('RN-7'));
test('RN-8 production TLS validation: an untrusted certificate and a certificate for another host name are refused, and no HTTP request reaches the publisher', { timeout: 120_000 }, run('RN-8'));
test('RN-9 listeners and connections are released on success, an oversized body, an oversized compressed body and a connection dropped mid-body', { timeout: 120_000 }, run('RN-9'));

test('RN-S1 everyday Refresh, end to end in real time: the actual command line (start), the standing entry, the production transport and connector over validated TLS; two fast feeds at one origin, 2 s apart, readable within the target', { timeout: 120_000 }, run('RN-S1'));
test('RN-S2 everyday Refresh, end to end in real time: five independent origins, one batch each, readable origin by origin, ten requests', { timeout: 120_000 }, run('RN-S2'));
test('RN-S4 (final review of #65, A) the production binding keeps the 2 s spacing on the monotonic clock across origins: moving the wall clock forward between origins does not shorten it', { timeout: 120_000 }, run('RN-S4'));
test('RN-S3 everyday Refresh, end to end in real time: withdrawal from the page while a body is stalled on the wire aborts it; nothing of it is kept or shown; the other origins are read', { timeout: 120_000 }, run('RN-S3'));

test('RN-2 the approved connector is a narrow capability: exact addresses only, its own sockets only, public hosts by name over https on 443, refused once revoked', async () => {
  // (These checks do not depend on whether the guard is installed.)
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
