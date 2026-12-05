// P3 network guard. Personal feed responses come ONLY from an explicitly injected transport (fictional fixtures in P3); real outbound
// collection is disabled. The application modules import no network client, and this guard additionally makes the process refuse an outbound
// request: fetch, http(s).request/get, and a socket connect to anything but this machine's loopback. (The one-time `npm ci` for the site
// build runs as a separate child process and is the only thing that may use the network.)
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

export class NetworkRefused extends Error { constructor(what) { super(`outbound network refused in Personal P3: ${what}`); this.name = 'NetworkRefused'; this.code = 'network-disabled'; } }
let installed = false;
export function installNetworkGuard() {
  if (installed) return; installed = true;
  globalThis.fetch = async (u) => { throw new NetworkRefused(`fetch ${String(u && u.url || u).slice(0, 80)}`); };
  const refuse = name => () => { throw new NetworkRefused(name); };
  https.request = refuse('https.request'); https.get = refuse('https.get');
  const loopback = h => h === '127.0.0.1' || h === '::1' || h === 'localhost';
  const origReq = http.request, origGet = http.get;
  const check = (a, name) => { const o = typeof a === 'string' ? new URL(a) : a instanceof URL ? a : a || {}; const host = o.hostname || o.host || 'localhost'; if (!loopback(String(host).replace(/:\d+$/, ''))) throw new NetworkRefused(`${name} ${host}`); };
  http.request = (a, ...r) => { check(a, 'http.request'); return origReq(a, ...r); };
  http.get = (a, ...r) => { check(a, 'http.get'); return origGet(a, ...r); };
  const origConnect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function (...args) {
    const o = args[0]; const host = o && typeof o === 'object' ? (o.host || o.path || 'localhost') : (typeof args[1] === 'string' ? args[1] : 'localhost');
    if (!(o && typeof o === 'object' && o.path) && !loopback(host)) throw new NetworkRefused(`socket ${host}`);
    return origConnect.apply(this, args);
  };
}
