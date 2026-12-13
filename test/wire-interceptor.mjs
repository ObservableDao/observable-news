// Test-only wire-level interception, BENEATH the Personal network guard (11 December 2026). Not itself a test file. Import it FIRST, before
// anything that installs the guard, so the guard captures these functions as the "originals" it delegates to.
//
// It lets an end-to-end test drive the real production path (command line, session, Refresh, approved run entry, production transport, the
// guard's connection boundary, the guarded DNS lookup, TLS with certificate validation) without any real network:
//   - DNS: the one FICTIONAL host answers a public-looking address (so the production lookup's public-address check runs and passes); every other
//     name fails with ENOTFOUND. Nothing is ever sent to that address.
//   - sockets: a connection to the fictional host is redirected to a local TLS server on loopback, after the socket's own lookup was used; any other
//     non-loopback connection that reaches this layer is refused and recorded, so a test can never touch the internet.
//   - TLS: the local server presents a certificate for the fictional host from a throwaway CA made at test time (tls-test-cert.mjs). The scenario
//     process trusts that CA through NODE_EXTRA_CA_CERTS, which every Node release reads at start (no newer TLS API is needed), and the client
//     validates chain and host name as it would for a publisher.
import { performance } from 'node:perf_hooks';
import net from 'node:net';
import dns from 'node:dns';
import https from 'node:https';
import { syncBuiltinESMExports } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const FICTIONAL_HOST = 'feeds.fictional-publisher.example';
// Further fictional hosts (independent origins) for the standing Refresh scenarios; each resolves and connects exactly like FICTIONAL_HOST.
export const FICTIONAL_HOSTS = [FICTIONAL_HOST, ...['b', 'c', 'd', 'e'].map(x => `feeds-${x}.fictional-publisher.example`)];
const FICTIONAL = new Set(FICTIONAL_HOSTS);
export const FICTIONAL_ADDRESS = '1.2.3.4';   // a public address by the guard's rules; the interceptor never connects to it
export const wire = { lookups: [], connects: [], refused: [], requests: [] };

const realLookup = dns.lookup;
dns.lookup = function (hostname, options, callback) {
  if (typeof options === 'function') { callback = options; options = {}; }
  if (net.isIP(hostname) || hostname === 'localhost') return realLookup.call(dns, hostname, options, callback);   // loopback and literals: no network
  wire.lookups.push(hostname);
  if (!FICTIONAL.has(hostname)) return process.nextTick(() => callback(Object.assign(new Error(`getaddrinfo ENOTFOUND ${hostname} (offline test)`), { code: 'ENOTFOUND' })));
  const list = [{ address: FICTIONAL_ADDRESS, family: 4 }];
  process.nextTick(() => (options && options.all) ? callback(null, list) : callback(null, list[0].address, 4));
};
syncBuiltinESMExports();   // so `import { lookup } from 'node:dns'` (the guarded lookup's default resolver) sees the stub

let serverPort = null;
const realConnect = net.Socket.prototype.connect;
const loopback = h => h === '127.0.0.1' || h === '::1' || h === 'localhost';
net.Socket.prototype.connect = function (...args) {
  // Node's own net.connect / tls.connect / agents pass one internal [options, callback] array; a direct call passes (options, callback).
  const norm = Array.isArray(args[0]) ? args[0] : args, o = norm[0], cb = typeof norm[norm.length - 1] === 'function' ? norm[norm.length - 1] : undefined;
  const host = o && typeof o === 'object' ? (o.host || o.path || 'localhost') : (typeof norm[1] === 'string' ? norm[1] : 'localhost');
  if ((o && typeof o === 'object' && o.path) || loopback(host)) return realConnect.apply(this, args);
  if (!FICTIONAL.has(host) || serverPort === null) { wire.refused.push(String(host)); throw new Error(`wire interceptor: no real network in tests (${host})`); }
  // The socket's own lookup (the production guarded lookup) decides the address; only then is the connection redirected to loopback.
  const record = { host, port: Number(o.port), viaLookup: typeof o.lookup === 'function', address: null };
  wire.connects.push(record);
  const go = (err, address) => {
    if (err) { process.nextTick(() => this.destroy(err)); return; }
    record.address = address;
    realConnect.call(this, { host: '127.0.0.1', port: serverPort }, cb);
  };
  if (typeof o.lookup === 'function') o.lookup(host, {}, (err, address) => go(err, address)); else go(null, null);
  return this;
};

// The fictional publisher: a local TLS server for FICTIONAL_HOST, with responses supplied by the test. `cert` picks the server certificate from the
// scenario folder written by writeTestTls (OBS_TEST_TLS_DIR): 'trusted' (the CA the process trusts through NODE_EXTRA_CA_CERTS), 'wrong-host'
// (another host name, same CA) or 'untrusted' (a CA that is never trusted). Returns { close, openConnections }.
export async function startFictionalPublisher(routes, { cert = 'trusted' } = {}) {
  const dir = process.env.OBS_TEST_TLS_DIR;
  if (!dir) throw new Error('the offline network scenarios run in their own process (test/personal-real-network.test.mjs starts it with OBS_TEST_TLS_DIR and NODE_EXTRA_CA_CERTS)');
  const server = https.createServer({ key: readFileSync(join(dir, `${cert}.key.pem`)), cert: readFileSync(join(dir, `${cert}.cert.pem`)) }, (req, res) => {
    wire.requests.push({ mono: performance.now(), host: req.socket.servername, path: req.url, method: req.method, servername: req.socket.servername, userAgent: req.headers['user-agent'], cookie: req.headers.cookie, referer: req.headers.referer, accept: req.headers.accept, at: Date.now() });
    // A route is keyed by host and path ('feeds-b.fictional-publisher.example/a.xml'), or by path alone for FICTIONAL_HOST (as before).
    const r = routes[`${req.socket.servername}${req.url}`] || (req.socket.servername === FICTIONAL_HOST || !req.socket.servername ? routes[req.url] : undefined);
    if (!r) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('not found'); }
    if (typeof r === 'function') return r(req, res);   // a test-supplied handler (for example a response that stalls part-way)
    res.writeHead(r.status || 200, { 'content-type': r.type }); res.end(r.body);
  });
  const sockets = new Set(); server.on('connection', so => { sockets.add(so); so.on('close', () => sockets.delete(so)); });
  server.on('tlsClientError', () => {});   // a client refusing the certificate is expected in the TLS scenarios
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  serverPort = server.address().port;
  return { openConnections: () => sockets.size, close: () => new Promise(ok => { serverPort = null; for (const so of sockets) so.destroy(); server.close(() => ok()); }) };
}
export const restoreDnsForCleanup = () => { dns.lookup = realLookup; syncBuiltinESMExports(); };
