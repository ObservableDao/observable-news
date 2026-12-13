// P5A: the permission-gated transport for a FUTURE real Personal collection. It is built and tested here against local fictional servers only;
// nothing in P5A authorises or performs a real outbound request, and no code path in this repository selects a real publisher address.
//
// What it enforces, in order, for every request (a refusal before the network is touched is always the first outcome where one applies):
//   1. exact approved endpoints: only the feed address of the source being fetched, and the robots.txt of that exact origin, may be requested.
//      NO redirect is ever followed (the plan's redirect limit must be 0): a 3xx answer is reported for manual review and the source is held, so
//      nothing is sent to a redirect destination and no validator can reach one
//   2. HTTPS only, certificate and host validation on (never switched off; a process that disables it is refused)
//   3. public destinations only: the shared guard (src/ingest/netguard.mjs) checks the URL and every DNS answer at connect time
//   4. the plan's request budget, per-source minimum interval, global spacing between requests, and Retry-After (never retried sooner; a valid
//      period beyond the supported bound is never shortened: the origin is held for manual review)
//   5. timeouts, a response-size cap while streaming, decompression inside that cap, an XML content-type allowlist
//   6. conditional requests (If-None-Match, If-Modified-Since) only for a source that currently keeps its stories and has some kept (otherwise a 304
//      would leave it empty); validators are kept by the refresh, under the state lock, only after the body was read and kept
//   7. permission, subscription, exact endpoint, applicable conditions and the run's own validity are checked by `isPermitted` immediately before
//      EVERY request that reaches the wire (robots.txt included), after any wait, on the real clock
// robots.txt is honoured for every origin (shared fetcher, verification mode: a robots.txt redirect or any 4xx other than 404 and 410 means stop).
import { randomBytes } from 'node:crypto';
import { createFetcher } from '../../ingest/fetcher.mjs';
import { issueApprovedConnector } from './guard.mjs';
import { PRODUCT_TOKEN } from './operator-id.mjs';
import { validatePlan } from './run-plan.mjs';

export class RealTransportRefused extends Error { constructor(code, detail) { super(`real transport refused: ${code}${detail ? ` (${detail})` : ''}`); this.name = 'RealTransportRefused'; this.code = code; } }

const XML_TYPES = /^(application|text)\/(rss\+xml|atom\+xml|rdf\+xml|xml)\b/i;
const MAX_RETRY_AFTER_MS = 7 * 86_400_000;
export { FETCH_STATE_FILE, emptyFetchState } from './fetch-state.mjs';   // { sources: { [id]: { etag, lastModified, lastRequestAt } }, origins: { [origin]: { blockedUntil } }, requests: n }
import { emptyFetchState } from './fetch-state.mjs';
import { performance } from 'node:perf_hooks';

// Retry-After is either whole seconds or an HTTP date (any of the three formats HTTP allows). A VALID value is never shortened: there is no cap, and
// a value beyond the supported bound (seven days) is reported as such so the caller can fail closed and ask for a manual review instead of waiting
// less than the publisher asked. Anything else (missing, malformed, negative, fractional) is not a server-provided period and falls back to the
// plan's conservative back-off. Returns { ms, valid, beyondBound }.
export const RETRY_AFTER_BOUND_MS = MAX_RETRY_AFTER_MS;
const HTTP_DATE = /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)(?:day|sday|nesday|rsday|urday)?,?\s|^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+[A-Z][a-z]{2}\s/;
// The latest time a Date can hold (ms since the epoch). A wait that would end later than this is held at this time: the origin is held for manual review
// (beyondBound), never given a shorter default wait because the value was too large to represent.
const MAX_DATE_MS = 8.64e15;
export const clampUntil = (at, ms) => Math.min(at + ms, MAX_DATE_MS);
export function parseRetryAfter(header, now, defaultBackoffMinutes) {
  const fallback = { ms: defaultBackoffMinutes * 60_000, valid: false, beyondBound: false };
  if (header === null || header === undefined || String(header).trim() === '') return fallback;
  const h = String(header).trim();
  const beyond = { ms: MAX_DATE_MS - now, valid: true, beyondBound: true };   // a well-formed value too large to represent: the longest wait there is
  let ms = null;
  if (/^\d+$/.test(h)) { ms = Number(h) * 1000; if (!Number.isFinite(ms)) return beyond; }
  else if (HTTP_DATE.test(h)) {
    const t = Date.parse(h);
    if (!Number.isNaN(t)) ms = Math.max(t - now, 0);
    else if (/\s\d{5,}\s+\d{2}:\d{2}:\d{2}/.test(h)) return beyond;     // a date in a year too far ahead for a Date
  }
  if (ms === null || !Number.isFinite(ms)) return fallback;
  return { ms, valid: true, beyondBound: ms > RETRY_AFTER_BOUND_MS };
}
export const retryAfterMs = (header, now, defaultBackoffMinutes) => parseRetryAfter(header, now, defaultBackoffMinutes).ms;

// The core takes its low-level connection (`fetchImpl`) as a dependency so that tests can route to local fictional servers. It is NOT exported
// through any route a run uses: the production binding below fixes it to the guarded fetch and the real clock.
//
// `isPermitted(sourceId, { url, kind })` is asked immediately before EVERY request that reaches the wire (kind 'robots' or 'feed'), after any
// spacing wait, and answers true, false or { ok: false, code }. `mayUseValidators(sourceId)` says whether a conditional request may be made for a
// source now (default: never). Both are called with nothing the network supplied.
const SUSPEND = new Set([401, 403, 410, 451]);
const ROBOTS_REFUSAL = new Set([401, 403, 451]);
// A body whose consumer is followed to the end: `release` runs once it is read to the end, abandoned (return), or fails, whichever comes first.
async function* heldUntilDone(body, release) { try { for await (const chunk of body) yield chunk; } finally { release(); } }

// Standing collection (PR 2, 12 December 2026; corrected after the review of PR #65) adds, for every request that would reach the wire:
//   - `startCutoffAt`: no request starts at or after it, checked AFTER the spacing wait and the permission check, immediately before the
//     reservation ('refresh-start-cutoff', nothing sent);
//   - `deadlineAt`: a request still in flight then is aborted, body and decompression included ('refresh-deadline');
//   - both on the MONOTONIC clock `mono` (finding E: the wall clock can be set back or forward during a Refresh; it is used only for the dates the
//     publisher's rules are kept in), measured from the press by the caller;
//   - `sourceSignal(sourceId)`: an AbortSignal for one source (an in-app withdrawal of its standing approval: 'approval-withdrawn');
// each with its own reason code, apart from 'session-closed' (the session's stop signal). `setTimer` exists for the offline seam only.
// It also RESERVES every attempt in the persisted fetch state before the connection is opened: the source's interval, the origin's batch and the
// global spacing are written first, then the request is sent, then the record is reconciled with what happened. A process that ends while a request
// is in flight therefore leaves the attempt recorded (with `reservedAt`), conservatively; a reservation does not mean the publisher received
// anything, and nothing is invented about an answer that never arrived.
// A restriction the publisher's answer sets (Retry-After on 429 or 503, a cessation answer, a redirect, a refusing robots.txt) is persisted the
// moment the response HEADERS arrive, before the body is read or the fetch completes (finding D), so a crash, a stalled body or a cancellation
// cannot lose it. The end of the request applies the same restriction again (idempotent: later times and existing holds are kept).
// State access: `update(fn)` changes the CURRENT persisted state under the retrieval-state lock and `read()` reads it, refusing an unreadable file
// (fetch-state.mjs). The older `load`/`save` pair is still accepted by the offline tests' own transports.
// `attempted(sourceId)` says whether a request for that source actually left (for honest attempt times).
// `wireMark` ({ mono }), shared by the transports of one Refresh, holds the monotonic time of the Refresh's last request: the spacing between requests
// is kept on the monotonic clock as well as from the persisted wall-clock time, so setting the clock forward can never shorten it (finding E).
export function createTransportCore({ plan, userAgent, fetchImpl, load, save, update = null, read = null, now = () => Date.now(), mono = null, wireMark = null, sleep = ms => new Promise(r => setTimeout(r, ms)), isPermitted = () => true, mayUseValidators = () => false, signal = null, startCutoffAt = null, deadlineAt = null, sourceSignal = null, setTimer = (f, ms) => { const t = setTimeout(f, ms); return () => clearTimeout(t); } }) {
  validatePlan(plan);
  if (typeof userAgent !== 'string' || !userAgent.startsWith(`${PRODUCT_TOKEN}/`)) throw new RealTransportRefused('no-identifier');
  if (typeof fetchImpl !== 'function') throw new RealTransportRefused('incomplete-dependencies');
  if (!(typeof update === 'function' && typeof read === 'function') && !(typeof load === 'function' && typeof save === 'function')) throw new RealTransportRefused('incomplete-dependencies');
  const readState = typeof read === 'function' ? read : () => { const st = load() || emptyFetchState(); st.sources ||= {}; st.origins ||= {}; return st; };
  const updateState = typeof update === 'function' ? update : fn => { const st = readState(); if (fn(st) !== false) save(st); };
  const monoNow = typeof mono === 'function' ? mono : now;   // the offline seam's simulated clock serves both when no separate monotonic clock is given
  const attemptedIds = new Set(), mark = wireMark && typeof wireMark === 'object' ? wireMark : { mono: null };
  // A write to the retrieval state that failed (a full disk, a lock that could not be taken, an unreadable file): the program knows a restriction or a
  // reservation may not be on disk, so it sends nothing more and says so.
  const PERSIST_FAILED = 'retrieval-state-write-failed';
  let persistFailure = null, persistDetail = null;
  const persistenceFailed = e => { if (!persistFailure) { persistFailure = PERSIST_FAILED; persistDetail = (e && e.code) || 'error'; } };
  const L = plan.limits, byUrl = new Map(plan.sources.map(s => [s.feedUrl, s]));
  const runId = randomBytes(8).toString('hex');   // this transport's run: the reviewed feeds of one origin are one batch only within one run
  // What each attempted request became, for the content-free run record (11 December 2026): `answered` means an HTTP response arrived (evidence
  // the publisher received the request); `refusedLocally` means it was refused inside this program before anything was sent (the network guard
  // or the public-destination check); `noAnswer` means the attempt produced no HTTP response. noAnswer does NOT establish that an HTTP request was
  // sent or reached the publisher: a DNS, connection or TLS failure comes before any HTTP request is transmitted, while a timeout or cancellation
  // may come after. `requests` (attempts) still counts every one against the budget and intervals.
  const outcome = { answered: 0, refusedLocally: 0, noAnswer: 0 };
  let requests = 0, lastWire = 0, attempted = false, refusal = null, current = null, getRequests = 0, spacingLoaded = false, robotsRefusal = null;
  const pending429 = [];   // responses seen during one get() that ask us to back off: { origin, header }
  const pendingValidators = new Map();   // sourceId -> { etag, lastModified }: handed to the refresh, which keeps them only after the body was kept
  let state = null;
  const coded = code => Object.assign(new Error(code), { code });
  const verdict = async (sourceId, req) => { const r = await isPermitted(sourceId, req); return r === true || (r && r.ok === true) ? null : (r && typeof r === 'object' && r.code) || 'permission-withdrawn'; };

  // The reservation: the attempt is written to the CURRENT persisted state before anything is sent (the source's interval runs from now, the origin's
  // batch is this run's, the global spacing is from now) and marked `reservedAt` until doGet reconciles it. If writing fails, nothing is sent.
  const reserve = (cur, at) => updateState(fresh => {
    const fs = fresh.sources[cur.src.sourceId] || (fresh.sources[cur.src.sourceId] = {});
    fs.lastRequestAt = Math.max(Number(fs.lastRequestAt) || 0, at); fs.reservedAt = at;
    fresh.lastWireAt = Math.max(Number(fresh.lastWireAt) || 0, at);
    const ob = fresh.origins[cur.origin] || (fresh.origins[cur.origin] = {}); if (ob.batchRun !== runId) { ob.batchAt = at; ob.batchRun = runId; }
  });
  // The publisher's restriction in an answer, known from its status and headers alone: { blockedUntil, review, hold } for this origin and source.
  const restrictionOf = (cur, kind, status, retryAfter, at) => {
    const out = {};
    if (status === 429 || status === 503) { const ra = parseRetryAfter(retryAfter, at, L.defaultBackoffMinutes); out.blockedUntil = clampUntil(at, ra.ms); if (ra.beyondBound) out.review = { code: 'retry-after-beyond-supported-bound' }; }
    if (kind === 'robots' && ROBOTS_REFUSAL.has(status)) out.review = { code: `suspended-robots-http-${status}`, httpStatus: status, at: new Date(at).toISOString() };
    if (kind === 'feed' && SUSPEND.has(status)) { out.hold = { code: `suspended-http-${status}`, httpStatus: status, at: new Date(at).toISOString() }; if (status !== 410) out.review = { code: `suspended-http-${status}`, httpStatus: status }; }
    if (kind === 'feed' && status >= 300 && status < 400 && status !== 304) out.hold = { code: 'redirect', httpStatus: status, at: new Date(at).toISOString() };   // 304 is "not modified", not a redirect
    return out;
  };
  // Persist it now. Holds and reviews already recorded are kept (a refresh never clears one); a back-off only ever moves later.
  const applyRestriction = (fresh, cur, x) => {
    const o = fresh.origins[cur.origin] || (fresh.origins[cur.origin] = {});
    if (x.blockedUntil) o.blockedUntil = Math.max(o.blockedUntil || 0, x.blockedUntil);
    if (x.review && !o.review) o.review = { code: x.review.code, ...(x.review.httpStatus ? { httpStatus: x.review.httpStatus } : {}), at: x.review.at || new Date(now()).toISOString() };
    if (x.hold) { const fs = fresh.sources[cur.src.sourceId] || (fresh.sources[cur.src.sourceId] = {}); if (!fs.hold) fs.hold = x.hold; }
  };
  // Every request that reaches the wire goes through here, in this order: the exact endpoint, the global spacing wait, the permission check (so a
  // withdrawal during the wait, or during the previous request, stops this one), the budget, and only then the connection.
  const wire = async (url, o) => {
    if (persistFailure) { refusal = PERSIST_FAILED; throw coded(PERSIST_FAILED); }   // after a known persistence failure nothing more is sent
    const cur = current;
    const kind = !cur ? null : url === cur.href ? 'feed' : url === `${cur.origin}/robots.txt` ? 'robots' : null;
    if (!kind) throw coded('not-approved');
    const wallWait = Math.min(lastWire + L.globalMinSpacingMs - now(), L.globalMinSpacingMs);   // never longer than the spacing itself (a clock that went backwards cannot stall the run)
    const monoWait = mark.mono === null ? 0 : L.globalMinSpacingMs - (monoNow() - mark.mono);  // within this Refresh: the monotonic clock, which no clock setting moves
    const wait = Math.max(wallWait, monoWait);
    if (wait > 0) await sleep(wait);
    const why = await verdict(cur.src.sourceId, { url, kind });
    if (why) { refusal = why; throw coded(why); }
    if (requests >= L.maxRequests) throw coded('request-budget-exhausted');
    if (signal && signal.aborted) { refusal = 'session-closed'; throw coded('session-closed'); }
    const ss = typeof sourceSignal === 'function' ? sourceSignal(cur.src.sourceId) : null;
    if (ss && ss.aborted) { refusal = 'approval-withdrawn'; throw coded('approval-withdrawn'); }
    // The time limits, last of all, at the request boundary itself (after the wait and the permission check, which can take time).
    if (startCutoffAt !== null && monoNow() >= startCutoffAt) { refusal = 'refresh-start-cutoff'; throw coded('refresh-start-cutoff'); }
    if (deadlineAt !== null && monoNow() >= deadlineAt) { refusal = 'refresh-deadline'; throw coded('refresh-deadline'); }
    const sentAt = now();
    // Persisted before the connection is opened. If it cannot be written, nothing is sent and the collection stops (a known persistence failure).
    try { reserve(cur, sentAt); } catch (e) { persistenceFailed(e); refusal = PERSIST_FAILED; throw coded(PERSIST_FAILED); }
    // The reservation can wait on the retrieval-state lock and write files: the stop conditions and the time limits are checked AGAIN now, immediately
    // before the connection is initiated (final review of #65, A). A reservation not followed by a request keeps its interval (conservative), is
    // marked `unsentAt`, and is never counted or reported as a request: the publisher received nothing.
    const late = (signal && signal.aborted) ? 'session-closed' : (ss && ss.aborted) ? 'approval-withdrawn'
      : (startCutoffAt !== null && monoNow() >= startCutoffAt) ? 'refresh-start-cutoff' : (deadlineAt !== null && monoNow() >= deadlineAt) ? 'refresh-deadline' : null;
    if (late) {
      outcome.reservedNotSent = (outcome.reservedNotSent || 0) + 1; refusal = late;   // reported only when it happened, so earlier records keep their shape
      try { updateState(fresh => { const fs = fresh.sources[cur.src.sourceId] || (fresh.sources[cur.src.sourceId] = {}); fs.unsentAt = sentAt; }); } catch (e) { persistenceFailed(e); }
      throw coded(late);
    }
    requests++; getRequests++; attempted = true; lastWire = sentAt; mark.mono = monoNow(); attemptedIds.add(cur.src.sourceId);
    // A stop signal (the session closing) also aborts a request already on the wire.
    // A stop signal (the session closing) also aborts a request already on the wire. The two signals (the fetcher's time limit and the stop) are
    // joined by hand, and the listeners removed when the request ends.
    // The joined signal (the fetcher's time limit, and the stop) must govern the WHOLE response, body and decompression included, so its listeners
    // stay attached until the body is finished (read to the end, abandoned, too large, failed or aborted), not only until the headers arrive
    // (corrected 11 December 2026, second review: a stalled body outlived both the time limit and the session's stop).
    let res, abortResponse = () => {};
    try {
      {
        // The session's stop, the source's own withdrawal and the Refresh deadline are joined with the fetcher's time limit by hand; each keeps its
        // own reason, and all of them govern the WHOLE response (body and decompression), with listeners removed when the body is finished.
        const ac = new AbortController(), inner = o && o.signal;
        const onStop = () => { if (!refusal) refusal = 'session-closed'; ac.abort(); }, onWithdraw = () => { if (!refusal) refusal = 'approval-withdrawn'; ac.abort(); }, onAbort = () => ac.abort();
        const clearDeadline = deadlineAt === null ? () => {} : setTimer(() => { if (!refusal) refusal = 'refresh-deadline'; ac.abort(); }, Math.max(deadlineAt - monoNow(), 0));
        let released = false;
        const release = () => { if (released) return; released = true; clearDeadline(); if (signal) signal.removeEventListener('abort', onStop); if (ss) ss.removeEventListener('abort', onWithdraw); if (inner) inner.removeEventListener('abort', onAbort); };
        if ((signal && signal.aborted) || (inner && inner.aborted)) ac.abort();
        if (signal) signal.addEventListener('abort', onStop, { once: true }); if (ss) ss.addEventListener('abort', onWithdraw, { once: true }); if (inner) inner.addEventListener('abort', onAbort, { once: true });
        try { res = await fetchImpl(url, { ...o, signal: ac.signal }); } catch (e) { release(); throw e; }
        if (res && res.body) res = { ...res, body: heldUntilDone(res.body, release) }; else release();
        abortResponse = () => ac.abort();
      }
    } catch (e) {
      if (e && (e.code === 'network-disabled' || e.code === 'EUNSAFEDEST')) outcome.refusedLocally++; else outcome.noAnswer++;
      throw e;
    }
    outcome.answered++;
    if (res.status === 429 || res.status === 503) pending429.push({ origin: cur.origin, header: res.headers.get('retry-after') });
    // The headers are in: a restriction they carry is written now, before the body is read (finding D).
    const known = restrictionOf(cur, kind, res.status, res.headers.get('retry-after'), now());
    // If it cannot be written, the program knows it: the response is abandoned, the collection stops and the failure is reported (final review of
    // #65, C). Only a crash between the headers and this write can lose it unnoticed, and the reservation already on disk keeps the interval then.
    if (known.blockedUntil || known.review || known.hold) {
      try { updateState(fresh => applyRestriction(fresh, cur, known)); }
      catch (e) { persistenceFailed(e); refusal = PERSIST_FAILED; abortResponse(); throw coded(PERSIST_FAILED); }
    }
    // The shared fetcher turns a refusing robots.txt into a plain "blocked" (no feed request is made, as before); the Personal transport keeps the
    // original status, because 401, 403 and 451 on robots.txt refuse this program at that origin. (404 and 410 mean "no robots.txt" under the
    // reviewed robots policy and are not refusals; 429 and 503 are back-off.)
    if (kind === 'robots' && ROBOTS_REFUSAL.has(res.status)) robotsRefusal = res.status;
    return res;
  };
  const approved = url => { try { return !!current && (new URL(url).href === current.href || new URL(url).href === `${current.origin}/robots.txt`); } catch { return false; } };
  const fetcher = createFetcher({ fetchImpl: wire, userAgent, agentToken: PRODUCT_TOKEN, timeoutMs: L.timeoutMs, maxBytes: L.maxBytes, requestGate: approved, robotsMode: 'verification' });

  async function doGet(url) {
    if (typeof url !== 'string') return { status: 'error', code: 'not-approved' };                // an object that merely converts to an approved address is not one
    let href; try { href = new URL(url).href; } catch { return { status: 'error', code: 'not-approved' }; }
    const src = byUrl.get(href);
    if (!src) return { status: 'error', code: 'not-approved' };                                   // 1. exact endpoints; nothing sent
    try { state = readState(); } catch (e) { return { status: 'error', code: e.code || 'retrieval-state-unreadable' }; }   // never treated as empty
    if (!spacingLoaded) { spacingLoaded = true; lastWire = Math.max(lastWire, Number(state.lastWireAt) || 0); }   // the spacing between outbound requests also holds across runs
    const t = now(), st = state.sources[src.sourceId] || {}, origin = new URL(href).origin, ob = state.origins[origin];
    const no = await verdict(src.sourceId, { url: href, kind: 'feed' });
    if (no) return { status: 'error', code: no };                                                 // 7. (checked again before each request below)
    if (st.hold) return { status: 'error', code: 'manual-review-required', reason: st.hold.code };
    if (ob && ob.review) return { status: 'error', code: 'manual-review-required', reason: ob.review.code };
    if (ob && ob.blockedUntil && t < ob.blockedUntil) return { status: 'error', code: 'retry-after', until: new Date(ob.blockedUntil).toISOString() };
    const gap = src.minIntervalMinutes * 60_000;
    if (st.lastRequestAt && t - st.lastRequestAt < gap) return { status: 'error', code: 'interval-not-reached', until: new Date(st.lastRequestAt + gap).toISOString() };
    // One collection batch per origin per originBatchMinutes: the first request of a run to an origin starts a batch, the reviewed feeds of that origin may all
    // be collected within that run, and no other run may visit the origin until the period has passed. Kept in the home, so it holds across separate runs.
    if (ob && ob.batchAt && ob.batchRun !== runId && t - ob.batchAt < L.originBatchMinutes * 60_000) return { status: 'error', code: 'origin-batch-interval-not-reached', until: new Date(ob.batchAt + L.originBatchMinutes * 60_000).toISOString() };
    if (requests >= L.maxRequests) return { status: 'error', code: 'request-budget-exhausted' };
    pending429.length = 0; attempted = false; refusal = null; robotsRefusal = null; getRequests = 0; current = { src, href, origin };
    const useValidators = !!(st.etag || st.lastModified) && mayUseValidators(src.sourceId) === true;
    const headers = { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml', ...(useValidators && st.etag ? { 'If-None-Match': st.etag } : {}), ...(useValidators && st.lastModified ? { 'If-Modified-Since': st.lastModified } : {}) };
    let r;
    try { r = await fetcher.get(href, headers, { follow: false }); } finally { current = null; }   // B. no redirect is ever followed
    const after = now();
    let out, hold = null, review = null;
    for (const p of pending429) { const ra = parseRetryAfter(p.header, after, L.defaultBackoffMinutes); p.until = clampUntil(after, ra.ms); if (ra.beyondBound) review = { origin: p.origin, code: 'retry-after-beyond-supported-bound' }; }
    if (refusal) out = { status: 'error', code: refusal };
    else if (robotsRefusal) {
      // robots.txt itself answered 401, 403 or 451: the ORIGIN is suspended persistently (every reviewed feed there stops), as for a feed answering
      // 401, 403 or 451. Cleared only on a recorded, reviewed basis (fetch-state.mjs, clearHold).
      out = { status: 'error', code: 'suspended-by-publisher-answer', httpStatus: robotsRefusal, at: 'robots.txt' };
      review = { origin, code: `suspended-robots-http-${robotsRefusal}`, httpStatus: robotsRefusal, at: new Date(after).toISOString() };
    }
    else if (r.status === 200) {
      if (!XML_TYPES.test(String(r.contentType || ''))) out = { status: 'error', code: 'wrong-content-type' };
      else { out = { status: 200, body: r.body, etag: r.etag || undefined, lastModified: r.lastModified || undefined }; if (r.etag || r.lastModified) pendingValidators.set(src.sourceId, { etag: r.etag || undefined, lastModified: r.lastModified || undefined }); }
    } else if (r.status === 304) out = useValidators ? { status: 304 } : { status: 'error', code: 'unexpected-304' };
    else if (r.status === 'blocked') out = { status: 'blocked', code: r.code };
    else if (r.status === 'error') out = { status: 'error', code: r.code || 'network' };
    else if (r.status === 429 || r.status === 503) { const p = pending429.find(x => x.origin === origin); out = { status: 'error', code: `http-${r.status}`, until: p ? new Date(p.until).toISOString() : undefined }; }
    else if (typeof r.status === 'number' && r.status >= 300 && r.status < 400) { out = { status: 'error', code: 'redirect-requires-review', httpStatus: r.status }; hold = { code: 'redirect', httpStatus: r.status, at: new Date(after).toISOString() }; }
    else if (SUSPEND.has(r.status)) {
      // Automatic cessation (9 December 2026, 21:43). The publisher's answer refuses this program: the source is SUSPENDED, persistently, and is not
      // requested again until the owner clears it on a recorded, reviewed basis (fetch-state.mjs, clearHold). 401, 403 and 451 also put the ORIGIN under
      // review, because they usually refuse the requester rather than one address, so the other reviewed feeds of that origin stop too. 410 (gone)
      // suspends only this source. A refresh never clears a suspension.
      out = { status: 'error', code: 'suspended-by-publisher-answer', httpStatus: r.status };
      hold = { code: `suspended-http-${r.status}`, httpStatus: r.status, at: new Date(after).toISOString() };
      if (r.status !== 410) review = { origin, code: `suspended-http-${r.status}`, httpStatus: r.status };
    }
    else out = { status: 'error', code: `http-${r.status}` };
    // Written onto the CURRENT state under the retrieval-state lock (not the copy read at the start), so a deletion made while the request was in flight
    // is not undone, and a change another process makes meanwhile is not lost. If it cannot be written, the reservation already on disk stays (the
    // interval is kept), the response is not used, and the collection stops.
    try { updateState(fresh => {
      const fs = fresh.sources[src.sourceId] || (fresh.sources[src.sourceId] = {});
      delete fs.reservedAt;                                                                          // reconciled: the attempt's outcome is known
      if (attempted) {
        fs.lastRequestAt = Math.max(Number(fs.lastRequestAt) || 0, after);                           // a request left: the interval runs from now, answer or no answer
        fresh.lastWireAt = Math.max(Number(fresh.lastWireAt) || 0, lastWire);
        const o = fresh.origins[origin] || (fresh.origins[origin] = {}); if (o.batchRun !== runId) { o.batchAt = t; o.batchRun = runId; }   // (set already by the reservation)
      }
      if (!useValidators && (fs.etag !== undefined || fs.lastModified !== undefined) && mayUseValidators(src.sourceId) !== true) { delete fs.etag; delete fs.lastModified; }
      if (hold) fs.hold = hold;
      for (const p of pending429) { const o = fresh.origins[p.origin] || (fresh.origins[p.origin] = {}); o.blockedUntil = Math.max(o.blockedUntil || 0, p.until); }
      if (review) (fresh.origins[review.origin] || (fresh.origins[review.origin] = {})).review = { code: review.code, ...(review.httpStatus ? { httpStatus: review.httpStatus } : {}), at: new Date(after).toISOString() };
      fresh.requests = (fresh.requests || 0) + getRequests;
    }); } catch (e) { persistenceFailed(e); out = { status: 'error', code: PERSIST_FAILED }; }
    return out;
  }

  // One request at a time, in order: the rate limits are about the whole run, not about each source.
  let chain = Promise.resolve();
  const get = url => { const run = chain.then(() => doGet(url), () => doGet(url)); chain = run.catch(() => {}); return run; };
  const takeValidators = () => { const o = Object.fromEntries(pendingValidators); pendingValidators.clear(); return o; };
  return { get, stats: () => ({ requests, userAgent, wire: { attempted: requests, ...outcome }, ...(persistFailure ? { persistenceFailure: persistFailure, persistenceDetail: persistDetail } : {}) }), attempted: id => attemptedIds.has(id), fetcher, takeValidators, close: () => {} };
}

// The binding a run uses. The connection is the network guard's APPROVED CONNECTOR (guard.mjs), issued here, and only here, for exactly this plan's
// addresses: each feed address and its origin's robots.txt. It connects only to those addresses, through the guarded public-address lookup, with TLS
// certificate validation forced on and no connection reuse, and the guard refuses every other outbound connection of the process meanwhile.
// close() revokes it; the run entry calls close() when the run ends, whatever happened. The one environment variable this module reads is the one
// that would switch certificate validation off: if it does, nothing is built.
// `startCutoffAt` and `deadlineAt` are on the monotonic clock (performance.now()), which is fixed here.
// `wireMark` is the Refresh's shared monotonic spacing marker (created by the standing run once per Refresh and passed to every origin's transport, so
// the spacing between the last request of one origin and the first of the next is kept on the monotonic clock too: final review of #65, A).
export function createProductionTransport({ plan, userAgent, load, save, update, read, isPermitted, mayUseValidators, signal = null, startCutoffAt = null, deadlineAt = null, sourceSignal = null, wireMark = null }) {
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') throw new RealTransportRefused('tls-verification-disabled');
  validatePlan(plan);
  const addresses = [...new Set(plan.sources.flatMap(s => [s.feedUrl, `${new URL(s.feedUrl).origin}/robots.txt`]))];
  const connector = issueApprovedConnector(addresses);
  // No clock or sleep is accepted here: a real run always uses the real clock (simulated time exists only in the offline test seam).
  let core;
  try { core = createTransportCore({ plan, userAgent, fetchImpl: connector.request, load, save, update, read, mono: () => performance.now(), wireMark, isPermitted, mayUseValidators, signal, startCutoffAt, deadlineAt, sourceSignal }); }
  catch (e) { connector.revoke(); throw e; }
  return { ...core, close: () => connector.revoke() };
}
