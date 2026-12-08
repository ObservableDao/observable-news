// P5A: the permission-gated transport for a FUTURE real Personal collection. It is built and tested here against local fictional servers only;
// nothing in P5A authorises or performs a real outbound request, and no code path in this repository selects a real publisher address.
//
// What it enforces, in order, for every request (a refusal before the network is touched is always the first outcome where one applies):
//   1. exact approved endpoints: only a feed address named by the approved plan (and the robots.txt of those exact origins) may be requested;
//      a redirect is followed only to another exact approved address, up to the plan's limit; anything else is refused
//   2. HTTPS only, certificate and host validation on (never switched off; a process that disables it is refused)
//   3. public destinations only: the shared guard (src/ingest/netguard.mjs) checks the URL and every DNS answer at connect time
//   4. the plan's request budget, per-source minimum interval, global spacing between requests, and Retry-After (never retried sooner)
//   5. timeouts, a response-size cap while streaming, decompression inside that cap, an XML content-type allowlist
//   6. conditional requests (If-None-Match, If-Modified-Since) from validators kept in the Personal home, cleared when a source's kept stories are deleted
//   7. permission withdrawn mid-run: checked immediately before each request
// robots.txt is honoured for every origin (shared fetcher, verification mode: a robots.txt redirect or any 4xx other than 404 and 410 means stop).
import { createFetcher, guardedFetch } from '../../ingest/fetcher.mjs';
import { PRODUCT_TOKEN } from './operator-id.mjs';
import { validatePlan } from './run-plan.mjs';

export class RealTransportRefused extends Error { constructor(code, detail) { super(`real transport refused: ${code}${detail ? ` (${detail})` : ''}`); this.name = 'RealTransportRefused'; this.code = code; } }

const XML_TYPES = /^(application|text)\/(rss\+xml|atom\+xml|rdf\+xml|xml)\b/i;
const MAX_RETRY_AFTER_MS = 7 * 86_400_000;
export { FETCH_STATE_FILE, emptyFetchState } from './fetch-state.mjs';   // { sources: { [id]: { etag, lastModified, lastRequestAt } }, origins: { [origin]: { blockedUntil } }, requests: n }
import { emptyFetchState } from './fetch-state.mjs';

// Retry-After is either whole seconds or an HTTP date. Anything else (missing, malformed, negative, absurdly long) falls back to the plan's
// conservative back-off, or is capped at seven days. Returns the number of milliseconds to wait.
export function retryAfterMs(header, now, defaultBackoffMinutes) {
  const fallback = defaultBackoffMinutes * 60_000;
  if (header === null || header === undefined || String(header).trim() === '') return fallback;
  const h = String(header).trim();
  if (/^\d{1,9}$/.test(h)) return Math.min(Number(h) * 1000, MAX_RETRY_AFTER_MS);
  if (/^[A-Za-z]{3},/.test(h)) { const t = Date.parse(h); if (!Number.isNaN(t)) return Math.min(Math.max(t - now, 0), MAX_RETRY_AFTER_MS); }
  return fallback;
}

// The core takes its low-level connection (`fetchImpl`) as a dependency so that tests can route to local fictional servers. It is NOT exported
// through any route a run uses: the production binding below fixes it to the guarded fetch.
export function createTransportCore({ plan, userAgent, fetchImpl, load, save, now = () => Date.now(), sleep = ms => new Promise(r => setTimeout(r, ms)), isPermitted = () => true }) {
  validatePlan(plan);
  if (typeof userAgent !== 'string' || !userAgent.startsWith(`${PRODUCT_TOKEN}/`)) throw new RealTransportRefused('no-identifier');
  if (typeof fetchImpl !== 'function' || typeof load !== 'function' || typeof save !== 'function') throw new RealTransportRefused('incomplete-dependencies');
  const L = plan.limits, byUrl = new Map(plan.sources.map(s => [s.feedUrl, s]));
  const robotsUrls = new Set([...byUrl.keys()].map(u => `${new URL(u).origin}/robots.txt`));
  let requests = 0, redirects = 0, lastWire = 0, lastStatusSeen = null;
  const pending429 = [];   // responses seen during one get() that ask us to back off: { origin, header }
  let state = null;

  // Every request that reaches the wire goes through here: budget, redirect limit, Retry-After capture, and the global spacing.
  const wire = async (url, o) => {
    if (requests >= L.maxRequests) throw Object.assign(new Error('budget'), { code: 'request-budget-exhausted' });
    requests++; state.requests = (state.requests || 0) + 1;
    const wait = lastWire + L.globalMinSpacingMs - now();
    if (wait > 0) await sleep(wait);
    lastWire = now();
    const res = await fetchImpl(url, o);
    lastStatusSeen = res.status;
    if (res.status === 429 || res.status === 503) pending429.push({ origin: new URL(url).origin, header: res.headers.get('retry-after') });
    if (res.status >= 300 && res.status < 400 && res.status !== 304 && ++redirects > L.maxRedirects) throw Object.assign(new Error('redirects'), { code: 'too-many-redirects' });
    return res;
  };
  const approved = url => { try { const h = new URL(url).href; return byUrl.has(h) || robotsUrls.has(h); } catch { return false; } };
  const fetcher = createFetcher({ fetchImpl: wire, userAgent, agentToken: PRODUCT_TOKEN, timeoutMs: L.timeoutMs, maxBytes: L.maxBytes, requestGate: approved, robotsMode: 'verification' });

  async function doGet(url) {
    if (typeof url !== 'string') return { status: 'error', code: 'not-approved' };                // an object that merely converts to an approved address is not one
    let href; try { href = new URL(url).href; } catch { return { status: 'error', code: 'not-approved' }; }
    const src = byUrl.get(href);
    if (!src) return { status: 'error', code: 'not-approved' };                                   // 1. exact endpoints; nothing sent
    state = load() || emptyFetchState(); state.sources ||= {}; state.origins ||= {};
    const t = now(), st = state.sources[src.sourceId] || (state.sources[src.sourceId] = {}), origin = new URL(href).origin, ob = state.origins[origin];
    if (!isPermitted(src.sourceId)) return { status: 'error', code: 'permission-withdrawn' };     // 7.
    if (ob && ob.blockedUntil && t < ob.blockedUntil) return { status: 'error', code: 'retry-after', until: new Date(ob.blockedUntil).toISOString() };
    const gap = src.minIntervalMinutes * 60_000;
    if (st.lastRequestAt && t - st.lastRequestAt < gap) return { status: 'error', code: 'interval-not-reached', until: new Date(st.lastRequestAt + gap).toISOString() };
    if (requests >= L.maxRequests) return { status: 'error', code: 'request-budget-exhausted' };
    redirects = 0; pending429.length = 0; lastStatusSeen = null;
    const headers = { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml', ...(st.etag ? { 'If-None-Match': st.etag } : {}), ...(st.lastModified ? { 'If-Modified-Since': st.lastModified } : {}) };
    const r = await fetcher.get(href, headers);
    const after = now();
    let out;
    if (lastStatusSeen !== null || r.status !== 'error') st.lastRequestAt = after;                 // a request left: the interval runs from now, success or not
    for (const p of pending429) { const until = after + retryAfterMs(p.header, after, L.defaultBackoffMinutes); const o = state.origins[p.origin] || (state.origins[p.origin] = {}); o.blockedUntil = Math.max(o.blockedUntil || 0, until); }
    if (r.status === 200) {
      if (!XML_TYPES.test(String(r.contentType || ''))) out = { status: 'error', code: 'wrong-content-type' };
      else { st.etag = r.etag || undefined; st.lastModified = r.lastModified || undefined; out = { status: 200, body: r.body, etag: r.etag || undefined, lastModified: r.lastModified || undefined }; }
    } else if (r.status === 304) out = { status: 304 };
    else if (r.status === 'blocked') out = { status: 'blocked', code: r.code };
    else if (r.status === 'error') out = { status: 'error', code: r.code || 'network' };
    else if (r.status === 429 || r.status === 503) { const o = state.origins[origin]; out = { status: 'error', code: `http-${r.status}`, until: o && o.blockedUntil ? new Date(o.blockedUntil).toISOString() : undefined }; }
    else if (typeof r.status === 'number' && r.status >= 300 && r.status < 400) out = { status: 'error', code: 'redirect-not-followed' };
    else out = { status: 'error', code: `http-${r.status}` };
    save(state);
    return out;
  }

  // One request at a time, in order: the rate limits are about the whole run, not about each source.
  let chain = Promise.resolve();
  const get = url => { const run = chain.then(() => doGet(url), () => doGet(url)); chain = run.catch(() => {}); return run; };
  return { get, stats: () => ({ requests, userAgent }), fetcher };
}

// The binding a run uses. The connection is the shared guarded fetch (public destinations only, node:https with certificate validation), fixed
// here. The one environment variable this module reads is the one that would switch certificate validation off: if it does, nothing is built.
export function createProductionTransport({ plan, userAgent, load, save, isPermitted }) {
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') throw new RealTransportRefused('tls-verification-disabled');
  return createTransportCore({ plan, userAgent, fetchImpl: guardedFetch, load, save, isPermitted });
}
