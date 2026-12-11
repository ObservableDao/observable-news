// Personal network guard. The process refuses outbound network use by default: fetch, http(s).request/get, and a socket connect to anything but
// this machine's loopback. (The one-time `npm ci` for the site build runs as a separate child process and is the only other thing that may use the
// network.)
//
// The one exception (11 December 2026, after the first controlled RUSI trial attempt was refused by this guard): an APPROVED CONNECTOR, issued by
// issueApprovedConnector() for the exact addresses of one approved plan and used only by the production transport of the approved run
// (real-transport.mjs, createProductionTransport; tests pin that nothing else calls it). It is a capability, not a mode: the guard stays installed
// and keeps refusing everything else while a connector is live, including direct https.request calls and sockets to the very same host. A connector:
//   - accepts only the exact URLs it was issued for (each https, default port, no credentials, a public host), compared as whole normalised strings;
//   - connects only through the guarded lookup (every DNS answer must be public, checked at connect time), on port 443, with a fresh agent per
//     request (no connection reuse) and TLS certificate and host-name validation forced on (rejectUnauthorized: true, the server name set);
//   - marks the sockets it creates; the guard lets a non-loopback socket connect only if it carries a live connector's mark for exactly that host,
//     port and lookup. Every other socket is refused as before;
//   - is revoked when the run ends (the transport's close()); after that it, and any socket it marked, is refused.
// The transport's own safeguards (exact endpoints, permission and identifier rechecks before every request, robots.txt, the request budget,
// spacing, intervals, no redirects, no retries, cancellation) are unchanged and come first; the connector is a second, independent check of the
// destination at the connection itself.
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import zlib from 'node:zlib';
import { pipeline, PassThrough } from 'node:stream';
import { checkUrl, guardedLookup } from '../../ingest/netguard.mjs';

export class NetworkRefused extends Error { constructor(what) { super(`outbound network refused in Personal: ${what}`); this.name = 'NetworkRefused'; this.code = 'network-disabled'; } }

let installed = false, original = null;   // the functions the guard replaced, captured when it is installed; a connector uses these
const loopback = h => h === '127.0.0.1' || h === '::1' || h === 'localhost';
const marked = new WeakMap();   // socket -> { grant, host, lookup }: module-private, so no other code can mark a socket

// socket.connect is called either directly, as (options[, callback]) or (port[, host][, callback]), or by Node's own net.connect, tls.connect and
// agents with one internal [options, callback] array. Both forms are read; before 11 December 2026 the array form was read as "no host" (loopback)
// and net.connect() to a public host was not refused.
function targetOf(args) {
  const a = Array.isArray(args[0]) ? args[0] : args, o = a[0];
  if (o && typeof o === 'object') return { o, path: o.path, host: o.path ? null : (o.host || 'localhost') };
  return { o: null, path: null, host: typeof a[1] === 'string' ? a[1] : 'localhost' };
}

export function installNetworkGuard() {
  if (installed) return; installed = true;
  original = { httpsRequest: https.request, connect: net.Socket.prototype.connect };
  globalThis.fetch = async (u) => { throw new NetworkRefused(`fetch ${String(u && u.url || u).slice(0, 80)}`); };
  const refuse = name => () => { throw new NetworkRefused(name); };
  https.request = refuse('https.request'); https.get = refuse('https.get');
  const origReq = http.request, origGet = http.get;
  const check = (a, name) => { const o = typeof a === 'string' ? new URL(a) : a instanceof URL ? a : a || {}; const host = o.hostname || o.host || 'localhost'; if (!loopback(String(host).replace(/:\d+$/, ''))) throw new NetworkRefused(`${name} ${host}`); };
  http.request = (a, ...r) => { check(a, 'http.request'); return origReq(a, ...r); };
  http.get = (a, ...r) => { check(a, 'http.get'); return origGet(a, ...r); };
  const origConnect = original.connect;
  net.Socket.prototype.connect = function (...args) {
    const t = targetOf(args);
    if (t.path || loopback(t.host)) return origConnect.apply(this, args);
    const m = marked.get(this);
    if (m && !m.grant.revoked && t.o && t.o.host === m.host && Number(t.o.port) === 443 && t.o.lookup === m.lookup) return origConnect.apply(this, args);
    throw new NetworkRefused(`socket ${t.host}`);
  };
}

// The exact, normalised https address of an approvable URL, or the reason it is not one.
function approvable(url) {
  if (typeof url !== 'string') return { why: 'not a string' };
  let u; try { u = new URL(url); } catch { return { why: 'bad URL' }; }
  if (u.protocol !== 'https:') return { why: `scheme ${u.protocol}` };
  if (u.hash) return { why: 'fragment' };
  const why = checkUrl(u.href); if (why) return { why };           // default port, no credentials, a public host by name or a public IP literal
  return { href: u.href, host: u.hostname };
}

// A per-request agent: one socket, no keep-alive, made by this connector and marked for exactly its host.
class ApprovedAgent extends https.Agent {
  constructor(grant, host, lookup) { super({ keepAlive: false, maxSockets: 1 }); this.grant = grant; this.host = host; this.lookup = lookup; }
  createConnection(options) {
    const host = options.host || options.hostname;
    if (this.grant.revoked) throw new NetworkRefused('connector revoked');
    if (host !== this.host || !this.grant.hosts.has(host) || Number(options.port) !== 443) throw new NetworkRefused(`connector not issued for ${host}:${options.port}`);
    const raw = new net.Socket();
    marked.set(raw, { grant: this.grant, host, lookup: this.lookup });
    raw.connect({ host, port: 443, lookup: this.lookup });
    // TLS over the marked socket: chain and host name are validated, forced on whatever the environment says.
    return tls.connect({ socket: raw, servername: host, host, rejectUnauthorized: true, ALPNProtocols: ['http/1.1'] });
  }
}

// Issued for the exact addresses of one approved plan (its feed addresses and their origins' robots.txt). Returns { request, revoke, stats }.
// request(url, { headers, signal }) resolves, when the response headers arrive, to the part of a fetch Response the shared fetcher uses.
// The signal governs the WHOLE response, not only the wait for headers (corrected 11 December 2026, second review): aborting it while the body
// is being read, or decompressed, destroys the request, the response and the body stream, so the reader gets an error at once and the socket
// closes. The body always runs through stream.pipeline (a decompressor, or a pass-through), so destroying either end destroys both; the signal's
// listener is removed when the body closes, however it ends (read to the end, abandoned, too large, failed or aborted).
export function issueApprovedConnector(urls) {
  if (!Array.isArray(urls) || !urls.length) throw new NetworkRefused('a connector needs the exact approved addresses');
  const hrefs = new Set(), hosts = new Set();
  for (const u of urls) { const a = approvable(u); if (a.why) throw new NetworkRefused(`not an approvable address (${a.why})`); hrefs.add(a.href); hosts.add(a.host); }
  const grant = { hrefs, hosts, revoked: false };
  const counts = { refused: 0, connecting: 0 };   // requests refused here (nothing sent) / requests handed to a connection
  const request = (url, { headers = {}, signal } = {}) => new Promise((resolve, reject) => {
    const no = what => { counts.refused++; reject(new NetworkRefused(what)); };
    if (grant.revoked) return no('connector revoked');
    const a = approvable(url);
    if (a.why) return no(`not an approvable address (${a.why})`);
    if (!grant.hrefs.has(a.href) || a.href !== url) return no(`not an approved address: ${String(url).slice(0, 120)}`);
    const aborted = () => Object.assign(new Error('The operation was aborted'), { name: 'AbortError', code: 'ABORT_ERR' });
    if (signal && signal.aborted) return reject(aborted());
    const lookup = guardedLookup(), agent = new ApprovedAgent(grant, a.host, lookup);
    const send = installed ? original.httpsRequest : https.request;   // never the guard's refusing replacement
    let req = null, res = null, body = null;
    const onAbort = () => { const e = aborted(); if (body) body.destroy(e); if (res) res.destroy(e); if (req) req.destroy(e); };
    const release = () => { if (signal) signal.removeEventListener('abort', onAbort); };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    counts.connecting++;
    req = send(new URL(a.href), { method: 'GET', headers: { 'Accept-Encoding': 'gzip, deflate, br', ...headers }, agent, lookup, servername: a.host, rejectUnauthorized: true }, r => {
      res = r;
      const enc = String(res.headers['content-encoding'] || '').toLowerCase();
      const step = enc === 'gzip' ? zlib.createGunzip() : enc === 'deflate' ? zlib.createInflate() : enc === 'br' ? zlib.createBrotliDecompress() : new PassThrough();
      body = pipeline(res, step, () => {});   // errors and destruction travel both ways; the reader sees them through the body
      body.once('close', release);
      resolve({ status: res.statusCode, headers: { get: k => { const v = res.headers[k.toLowerCase()]; return v === undefined ? null : Array.isArray(v) ? v.join(', ') : String(v); } }, body });
    });
    req.on('error', e => { release(); reject(e); });   // before the headers: reject; after them the body carries the error (this reject is then a no-op)
    req.end();
  });
  return { request, revoke: () => { grant.revoked = true; }, stats: () => ({ ...counts }), isRevoked: () => grant.revoked };
}
