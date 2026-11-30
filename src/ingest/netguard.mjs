// Network-destination guard for every outbound request the pipeline makes
// (feeds, robots.txt, terms pages) and for every redirect hop.
//
// Two layers:
//  1. checkUrl(): before a request is made, the URL must use http(s) on the
//     default port, name a host that is not local by convention, and, when the
//     host is an IP literal, that address must be public. The WHATWG URL parser
//     has already normalised tricks such as http://2130706433/, http://0x7f.1/
//     and http://127.1/ to 127.0.0.1, so they are caught here.
//  2. guardedLookup(): when a hostname is resolved, EVERY address returned must
//     be public, and the connection is made to the address that was checked.
//     Checking at connect time (not in a separate earlier lookup) means a DNS
//     answer cannot change between the check and the connection (rebinding).
//
// "Public" is an allowlist: IPv4 outside the special-purpose registry blocks,
// and IPv6 only inside global unicast 2000::/3, minus its special blocks.
// Addresses that embed IPv4 (mapped, NAT64, 6to4) are judged by the IPv4 inside.
import { BlockList, isIP } from 'node:net';
import { lookup as dnsLookup } from 'node:dns';

const v4 = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8],        // "this network"
  ['10.0.0.0', 8],       // private
  ['100.64.0.0', 10],    // carrier-grade NAT
  ['127.0.0.0', 8],      // loopback
  ['169.254.0.0', 16],   // link-local, including cloud metadata 169.254.169.254
  ['172.16.0.0', 12],    // private
  ['192.0.0.0', 24],     // IETF protocol assignments
  ['192.0.2.0', 24],     // documentation
  ['192.88.99.0', 24],   // 6to4 relay anycast (deprecated)
  ['192.168.0.0', 16],   // private
  ['198.18.0.0', 15],    // benchmarking
  ['198.51.100.0', 24],  // documentation
  ['203.0.113.0', 24],   // documentation
  ['224.0.0.0', 4],      // multicast
  ['240.0.0.0', 4],      // reserved, including broadcast 255.255.255.255
]) v4.addSubnet(net, bits, 'ipv4');

const v6 = new BlockList();
for (const [net, bits] of [
  ['2001::', 23],        // IETF protocol assignments (Teredo 2001::/32, ORCHIDv2, benchmarking)
  ['2001:db8::', 32],    // documentation
  ['2002::', 16],        // 6to4: handled by its embedded IPv4 below, blocked here as a whole
  ['3fff::', 20],        // documentation (RFC 9637)
]) v6.addSubnet(net, bits, 'ipv6');
const globalUnicast = new BlockList();
globalUnicast.addSubnet('2000::', 3, 'ipv6');

// Expand an IPv6 address to its 8 groups.
function groups6(addr) {
  let a = addr.toLowerCase().replace(/%.*$/, '');
  const dotted = a.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) {
    const p = dotted[1].split('.').map(Number);
    a = a.slice(0, -dotted[1].length) + ((p[0] << 8) | p[1]).toString(16) + ':' + ((p[2] << 8) | p[3]).toString(16);
  }
  const [head, tail] = a.includes('::') ? a.split('::') : [a, null];
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const fill = tail === null ? [] : Array(8 - h.length - t.length).fill('0');
  return [...h, ...fill, ...t].map(x => parseInt(x || '0', 16));
}
const v4From = (hi, lo) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

// Returns null when the address is public, otherwise a short reason.
export function unsafeAddress(address) {
  const ip = String(address).replace(/^\[|\]$/g, '');
  const fam = isIP(ip);
  if (fam === 4) return v4.check(ip, 'ipv4') ? `non-public IPv4 ${ip}` : null;
  if (fam !== 6) return `not an IP address: ${ip}`;
  const g = groups6(ip);
  // ::ffff:a.b.c.d (mapped), ::a.b.c.d (compatible), 64:ff9b::/96 (NAT64)
  if (g.slice(0, 5).every(x => x === 0) && (g[5] === 0xffff || g[5] === 0) && (g[6] || g[7])) return unsafeAddress(v4From(g[6], g[7])) && `embedded ${unsafeAddress(v4From(g[6], g[7]))}`;
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every(x => x === 0)) return unsafeAddress(v4From(g[6], g[7])) && `NAT64 ${unsafeAddress(v4From(g[6], g[7]))}`;
  if (!globalUnicast.check(ip, 'ipv6')) return `non-global IPv6 ${ip}`; // ::, ::1, fc00::/7, fe80::/10, ff00::/8 and the rest
  if (v6.check(ip, 'ipv6')) return `special-purpose IPv6 ${ip}`;
  return null;
}

const LOCAL_SUFFIXES = ['.localhost', '.local', '.localdomain', '.internal', '.intranet', '.lan', '.home', '.corp', '.home.arpa', '.arpa'];

// Returns null when the URL may be requested, otherwise a short reason.
export function checkUrl(url) {
  let u;
  try { u = new URL(url); } catch { return 'bad URL'; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return `scheme ${u.protocol}`;
  if (u.username || u.password) return 'credentials in URL';
  if (u.port !== '') return `non-default port ${u.port}`;       // publisher feeds use 80 and 443
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (isIP(host.replace(/^\[|\]$/g, ''))) return unsafeAddress(host);
  if (!host.includes('.')) return `single-label host ${host}`;  // would resolve through local search domains
  if (host === 'localhost' || LOCAL_SUFFIXES.some(s => host.endsWith(s))) return `local host name ${host}`;
  return null;
}

// A lookup function for node:http/https that refuses non-public answers.
// resolver(host, { all: true }, cb) defaults to dns.lookup; tests inject one.
export function guardedLookup(resolver = dnsLookup) {
  return function lookup(hostname, options, callback) {
    if (typeof options === 'function') { callback = options; options = {}; }
    resolver(hostname, { all: true, family: options.family || 0 }, (err, addresses) => {
      if (err) return callback(err);
      const list = Array.isArray(addresses) ? addresses : [{ address: addresses, family: isIP(addresses) }];
      if (!list.length) return callback(Object.assign(new Error(`no address for ${hostname}`), { code: 'ENOTFOUND' }));
      for (const a of list) {
        const why = unsafeAddress(a.address);
        if (why) return callback(Object.assign(new Error(`unsafe destination: ${hostname} resolves to ${why}`), { code: 'EUNSAFEDEST' }));
      }
      if (options.all) return callback(null, list.map(a => ({ address: a.address, family: a.family })));
      callback(null, list[0].address, list[0].family);
    });
  };
}
