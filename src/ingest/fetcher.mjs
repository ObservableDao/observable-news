// Polite HTTP fetching for publisher sites.
// * robots.txt is checked BEFORE every request, including every redirect hop,
//   and per origin (a redirect to another host checks that host's robots.txt).
// * robots.txt handling follows RFC 9309: a 2xx file is parsed; a 4xx means no
//   restrictions; a 5xx, a network failure or a timeout means everything is
//   disallowed. robots.txt itself may redirect (up to 5 hops).
// * Redirects are followed manually (at most 5), http(s) only.
// * Every request and every redirect hop, robots.txt included, must go to a
//   public network destination (netguard.mjs): no loopback, private,
//   link-local, metadata or other special-purpose addresses, checked on the URL
//   and again on every DNS answer at connect time.
// * One identified user agent; response size and time limits.
// Two opt-in controls exist for tools that may contact ONLY an approved list (feed verification). Neither is on by
// default, so production collection behaves exactly as above:
//  * requestGate(url): called before EVERY request, robots.txt included; a false answer means the request is not made.
//  * robotsMode 'verification': robots.txt redirects are not followed (a redirect could lead to a host nobody
//    approved) and only 404 and 410 mean "no robots.txt". Any other 4xx (401, 403, 429 included) means everything is
//    disallowed. Reasoning: RFC 9309 lets a crawler treat "unavailable" 4xx answers as no restrictions, but a 401 or
//    403 on robots.txt usually means a bot-blocking layer and 429 means we are being rate-limited; neither is a
//    statement that the site welcomes us, and a verification run can afford to stop and ask a person.
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import { pipeline, PassThrough } from 'node:stream';
import { MAX_FEED_BYTES } from './xml.mjs';
import { checkUrl, guardedLookup } from './netguard.mjs';

export const USER_AGENT = 'ObservableNewsM0/0.1 (+https://github.com/ObservableDao/observable-news)';
export const AGENT_TOKEN = 'ObservableNewsM0';
const MAX_REDIRECTS = 5;

// The most specific matching rule wins; Allow wins ties. Group chosen by product token, else "*".
export function robotsAllows(txt, agentToken, path) {
  const groups = []; let cur = null, lastWasAgent = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim(); if (!line) continue;
    const i = line.indexOf(':'); if (i < 0) continue;
    const key = line.slice(0, i).trim().toLowerCase(), val = line.slice(i + 1).trim();
    if (key === 'user-agent') { if (!lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); } cur.agents.push(val.toLowerCase()); lastWasAgent = true; continue; }
    lastWasAgent = false;
    if (cur && (key === 'allow' || key === 'disallow')) cur.rules.push({ allow: key === 'allow', path: val });
  }
  const token = agentToken.toLowerCase();
  const named = groups.filter(g => g.agents.some(a => a !== '*' && token.includes(a)));
  const rules = (named.length ? named : groups.filter(g => g.agents.includes('*'))).flatMap(g => g.rules).filter(r => r.path !== '');
  let best = null;
  for (const r of rules) {
    const re = new RegExp('^' + r.path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
    if (re.test(path) && (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow))) best = r;
  }
  return !best || best.allow;
}

// The default transport: node:http(s) with the guarded DNS lookup, no automatic
// redirects, no connection reuse, and decompression inside the size limit.
// Returns the subset of the fetch Response the fetcher uses.
// The signal governs the WHOLE response, not only the wait for headers (corrected 15 December 2026, as PR #63 corrected the Personal connector):
// aborting it while the body is being read or decompressed destroys the request, the response and the body stream, so the reader gets an
// AbortError at once and the socket closes. The body always runs through stream.pipeline (a decompressor, or a pass-through), so an error or a
// destruction at either end (malformed compressed data, a dropped connection, a reader that stops early) ends both, and the connection with them.
// The listener on the signal is removed when the body closes, however it ends (read to the end, abandoned, too large, failed or aborted).
export function guardedFetch(url, { headers = {}, signal, lookup = guardedLookup() } = {}) {
  return new Promise((resolve, reject) => {
    const why = checkUrl(url);
    if (why) return reject(Object.assign(new Error(`unsafe destination: ${why}`), { code: 'EUNSAFEDEST' }));
    const aborted = () => Object.assign(new Error('The operation was aborted'), { name: 'AbortError', code: 'ABORT_ERR' });
    if (signal && signal.aborted) return reject(aborted());
    const u = new URL(url);
    const mod = u.protocol === 'https:' ? https : http;
    let req = null, res = null, body = null, released = false;
    const onAbort = () => { const e = aborted(); if (body) body.destroy(e); if (res) res.destroy(e); if (req) req.destroy(e); };
    const release = () => { if (released) return; released = true; if (signal) signal.removeEventListener('abort', onAbort); };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    req = mod.request(u, { method: 'GET', headers: { 'Accept-Encoding': 'gzip, deflate, br', ...headers }, agent: false, lookup }, r => {
      res = r;
      const enc = String(res.headers['content-encoding'] || '').toLowerCase();
      const step = enc === 'gzip' ? zlib.createGunzip() : enc === 'deflate' ? zlib.createInflate() : enc === 'br' ? zlib.createBrotliDecompress() : new PassThrough();
      body = pipeline(res, step, () => {});   // errors and destruction travel both ways; the reader sees them through the body
      body.once('close', () => { release(); if (!req.destroyed) req.destroy(); });
      resolve({ status: res.statusCode, headers: { get: k => { const v = res.headers[k.toLowerCase()]; return v === undefined ? null : Array.isArray(v) ? v.join(', ') : String(v); } }, body });
    });
    // Before the headers: reject. After them the body carries the error, and it is ended so the reader learns of it.
    req.on('error', e => { if (body) body.destroy(e); else { release(); reject(e); } });
    req.end();
  });
}

export function createFetcher({ fetchImpl = guardedFetch, userAgent = USER_AGENT, agentToken = AGENT_TOKEN, timeoutMs = 20_000, maxBytes = MAX_FEED_BYTES, requestGate = null, robotsMode = 'standard' } = {}) {
  if (robotsMode !== 'standard' && robotsMode !== 'verification') throw new RangeError(`unknown robotsMode ${robotsMode}`);
  const robots = new Map(); // origin -> Promise<{ kind: 'rules'|'allow-all'|'disallow-all', txt?, reason }>
  const log = [];           // every request made, for tests and reports

  const refusedByGate = [];  // URLs the gate stopped, for tests and reports
  async function raw(url, headers = {}) {
    if (requestGate && !requestGate(url)) { refusedByGate.push(url); return { status: 'error', code: 'not-approved', ms: 0 }; }
    log.push(url);
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), timeoutMs);
    const t0 = performance.now();
    try {
      const res = await fetchImpl(url, { headers: { 'User-Agent': userAgent, ...headers }, redirect: 'manual', signal: ctl.signal });
      const chunks = []; let size = 0;
      if (res.body) for await (const c of res.body) { size += c.length; if (size > maxBytes) { ctl.abort(); return { status: 'error', code: 'too-large', ms: Math.round(performance.now() - t0) }; } chunks.push(Buffer.from(c)); }
      return { status: res.status, location: res.headers.get('location'), etag: res.headers.get('etag'), lastModified: res.headers.get('last-modified'), contentType: res.headers.get('content-type'), body: Buffer.concat(chunks), ms: Math.round(performance.now() - t0) };
    } catch (e) { return { status: 'error', code: e.name === 'AbortError' ? 'timeout' : (e.code || e.name || 'network'), message: e.code === 'EUNSAFEDEST' ? e.message : undefined, ms: Math.round(performance.now() - t0) }; }
    finally { clearTimeout(timer); }
  }

  function robotsFor(origin) {
    if (!robots.has(origin)) robots.set(origin, (async () => {
      let url = `${origin}/robots.txt`;
      for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        const unsafe = checkUrl(url);
        if (unsafe) return { kind: 'disallow-all', reason: `robots.txt at an unsafe destination (${unsafe})` };
        const r = await raw(url, { Accept: 'text/plain' });
        if (typeof r.status === 'number' && r.status >= 300 && r.status < 400) {
          if (robotsMode === 'verification') return { kind: 'disallow-all', reason: `robots.txt redirected (${r.status}); not followed in verification mode` };
          if (r.location) { url = new URL(r.location, url).toString(); continue; }
        }
        if (typeof r.status === 'number' && r.status >= 200 && r.status < 300) return { kind: 'rules', txt: r.body.toString('utf8'), reason: 'robots.txt' };
        if (robotsMode === 'verification' && typeof r.status === 'number' && r.status >= 400 && r.status < 500 && r.status !== 404 && r.status !== 410) return { kind: 'disallow-all', reason: `robots.txt ${r.status}; verification mode treats this as disallowed` };
        if (typeof r.status === 'number' && r.status >= 400 && r.status < 500) return { kind: 'allow-all', reason: `robots.txt ${r.status}` };
        return { kind: 'disallow-all', reason: `robots.txt unreachable (${r.status === 'error' ? r.code : r.status})` };
      }
      return { kind: 'disallow-all', reason: 'robots.txt redirect loop' };
    })());
    return robots.get(origin);
  }

  async function allowed(url) {
    const u = new URL(url);
    const r = await robotsFor(u.origin);
    if (r.kind === 'allow-all') return { ok: true, reason: r.reason };
    if (r.kind === 'disallow-all') return { ok: false, reason: r.reason };
    const ok = robotsAllows(r.txt, agentToken, u.pathname + u.search);
    return { ok, reason: ok ? 'allowed by robots.txt' : 'disallowed by robots.txt' };
  }

  // `follow: false` returns a redirect response as it is (after the robots.txt check of the URL asked for), so
  // a caller that may contact only an approved list never reaches a host it did not name.
  async function get(url, headers = {}, { follow = true } = {}) {
    let current = url;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      let u; try { u = new URL(current); } catch { return { status: 'error', code: 'bad-url', url: current }; }
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return { status: 'error', code: 'bad-scheme', url: current };
      const unsafe = checkUrl(current);   // before robots.txt, so nothing at all is sent to an unsafe host
      if (unsafe) return { status: 'blocked', code: `unsafe destination: ${unsafe}`, url: current, redirects: hop };
      const a = await allowed(current);
      if (!a.ok) return { status: 'blocked', code: a.reason, url: current, redirects: hop };
      const r = await raw(current, headers);
      if (r.status === 'error' && r.code === 'EUNSAFEDEST') return { status: 'blocked', code: r.message || 'unsafe destination', url: current, redirects: hop };
      if (typeof r.status === 'number' && r.status >= 300 && r.status < 400 && r.status !== 304 && r.location && follow) { current = new URL(r.location, current).toString(); continue; }
      return { ...r, finalUrl: current, redirects: hop, robots: a.reason };
    }
    return { status: 'error', code: 'too-many-redirects', url: current };
  }

  return { get, allowed, robotsFor, log, refusedByGate };
}

// Adapter to collect()'s fetchSource interface.
export function fetchSourceWith(fetcher) {
  return async (source, meta = {}) => {
    const url = source.feeds.find(f => f.url)?.url;
    if (!url) return { status: 'error', code: 'no-feed-url' };
    const r = await fetcher.get(url, { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml', ...(meta.etag ? { 'If-None-Match': meta.etag } : {}), ...(meta.lastModified ? { 'If-Modified-Since': meta.lastModified } : {}) });
    if (r.status === 200) return { status: 200, body: r.body, etag: r.etag, lastModified: r.lastModified };
    if (r.status === 304) return { status: 304 };
    if (r.status === 'blocked') return { status: 'blocked', code: r.code };
    return { status: 'error', code: r.code || r.status };
  };
}
