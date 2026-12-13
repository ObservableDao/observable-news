// P5A: the validators and back-off state a real transport keeps in the Personal home (state/fetch-state.json). Kept apart from the transport so
// that the server can clear it without importing anything that can reach a network.
//
// Deleting a source's kept stories also clears that source's validators: otherwise a conditional request could be answered "not modified" and the
// stories the person just deleted would not come back on the next eligible refresh, although the feed still offers them (a deletion is not a ban;
// see docs/product/P4-ACCEPTANCE-RECORD.md). Back-off (Retry-After) is deliberately NOT cleared: it is the publisher's request, not the person's data.
//
// Integrity (review of PR #65, finding D). Every intervals, Retry-After, origin batch, hold and review the publisher's answers set lives in this file,
// so it is never silently reset:
//   - readFetchState: a missing file is an empty state (nothing has been requested yet); a file that exists but cannot be read or is not the expected
//     shape is REFUSED ('retrieval-state-unreadable'), never treated as empty. Nothing is requested, and nothing writes over it, until it is repaired.
//   - updateFetchState: every change is a read-modify-write of the CURRENT file under the home's 'fetch-state' lock, so two writers (a collection's
//     reservation in one process, a deletion clearing validators in another session) can never lose each other's changes. It is the innermost lock:
//     nothing else is taken while it is held, and it is held for one read and one write only (no network, no wait). The lock file is created
//     exclusively; a lock file older than ten minutes can only be left by a crash during that single write and is removed.
import { openSync, closeSync, statSync, rmSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
import { dirname, basename, join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { atomicWrite, pathIn, rel } from './home.mjs';

export const FETCH_STATE_FILE = 'state/fetch-state.json';
export const emptyFetchState = () => ({ sources: {}, origins: {}, requests: 0 });
export class FetchStateRefused extends Error { constructor(code, detail) { super(`retrieval state: ${code}${detail ? ` (${detail})` : ''}`); this.name = 'FetchStateRefused'; this.code = code; } }
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);

export function readFetchState(ctx) {
  const f = ctx.resolveRead(pathIn(ctx, FETCH_STATE_FILE));
  if (!existsSync(f)) return emptyFetchState();
  let st; try { st = JSON.parse(readFileSync(f, 'utf8')); } catch (e) { throw new FetchStateRefused('retrieval-state-unreadable', e.code || 'not valid JSON'); }
  if (!isObj(st) || (st.sources !== undefined && !isObj(st.sources)) || (st.origins !== undefined && !isObj(st.origins))) throw new FetchStateRefused('retrieval-state-unreadable', 'not the expected shape');
  const why = invalidField(st);
  if (why) throw new FetchStateRefused('retrieval-state-unreadable', why);
  st.sources ||= {}; st.origins ||= {};
  return st;
}
// The fields that decide whether a request may be made (intervals, back-off, origin batches, holds and reviews) must be what this program writes, or the
// file is refused (final review of #65, C): a malformed one could otherwise read as "no restriction". Every field is optional, so files written by
// earlier versions (no `origins`, no `reservedAt`, no `lastWireAt`) are read as before; fields this program does not know are left alone.
const time = v => v === undefined || (typeof v === 'number' && Number.isFinite(v) && v >= 0);
const text = v => v === undefined || typeof v === 'string';
const restriction = v => v === undefined || (isObj(v) && typeof v.code === 'string' && v.code.length > 0 && (v.httpStatus === undefined || v.httpStatus === null || Number.isInteger(v.httpStatus)) && text(v.at));
function invalidField(st) {
  if (!time(st.requests) || !time(st.lastWireAt) || (st.clearances !== undefined && !Array.isArray(st.clearances))) return 'counters';
  for (const [id, r] of Object.entries(st.sources || {})) {
    if (!isObj(r)) return `source ${id}`;
    if (!time(r.lastRequestAt) || !time(r.reservedAt) || !time(r.unsentAt) || !text(r.etag) || !text(r.lastModified) || !restriction(r.hold)) return `source ${id}`;
  }
  for (const [o, r] of Object.entries(st.origins || {})) {
    if (!isObj(r)) return `origin ${o}`;
    if (!time(r.blockedUntil) || !time(r.batchAt) || !text(r.batchRun) || !restriction(r.review)) return `origin ${o}`;
  }
  return null;
}
const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
// `fn(state)` changes the state in place; returning false means "nothing to write". Returns what fn returned. Synchronous: one read, one write.
export function updateFetchState(ctx, fn) {
  // The lock's FOLDER is resolved (and checked to be inside the home), then the name joined: resolving the path of a lock file that another process
  // is deleting can fail on Windows (found by the Windows CI run of RV-D4).
  const folder = ctx.resolveWrite(pathIn(ctx, dirname(rel.lock))); mkdirSync(folder, { recursive: true });
  const lock = join(folder, `${basename(rel.lock)}.fetch-state`);
  const t0 = performance.now(); let fd;
  for (;;) {
    try { fd = openSync(lock, 'wx'); break; }
    catch (e) {
      // EEXIST: another writer holds it. On Windows a lock file that its holder is deleting cannot be opened at all for a moment (EPERM, EACCES,
      // EBUSY): that is the same "held, wait" (found by the Windows CI run of RV-D4).
      if (!['EEXIST', 'EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
      try { if (Date.now() - statSync(lock).mtimeMs > 600_000) { rmSync(lock, { force: true }); continue; } } catch { /* gone meanwhile */ }
      if (performance.now() - t0 > 5000) throw new FetchStateRefused('retrieval-state-busy', 'another process holds the retrieval-state lock');
      pause(2);
    }
  }
  try {
    const st = readFetchState(ctx);
    const r = fn(st);
    if (r !== false) atomicWrite(ctx, FETCH_STATE_FILE, st);
    return r;
  } finally { closeSync(fd); rmSync(lock, { force: true }); }
}

export function clearValidators(ctx, sourceIds) {
  if (!existsSync(ctx.resolveRead(pathIn(ctx, FETCH_STATE_FILE)))) return false;
  return updateFetchState(ctx, st => {
    let changed = false;
    for (const id of sourceIds) { const s = st.sources[id]; if (s && (s.etag !== undefined || s.lastModified !== undefined)) { delete s.etag; delete s.lastModified; changed = true; } }
    return changed;
  });
}

// A source or origin that is held is not requested again until the owner clears it:
//   - a source whose feed answered with a redirect (the reviewed address may have moved);
//   - a source SUSPENDED by the publisher's answer (401, 403, 410 or 451), and for 401, 403 and 451 its origin as well;
//   - an origin whose Retry-After was beyond the supported bound.
// Nothing in the application calls this: it is the owner's step after looking at the publisher's answer. A clearance needs a stated, reviewed basis
// (for example, a corrected reviewed address, or the publisher's explicit permission to resume) and a review date, and it is recorded; without one
// nothing is cleared. A refresh, a restart or a configuration reload never clears a hold.
export class HoldClearRefused extends Error { constructor(code) { super(code); this.code = code; } }
export function clearHold(ctx, { sourceId = null, origin = null, basis, reviewedAt } = {}) {
  if (typeof basis !== 'string' || basis.trim().length < 10 || basis.length > 400) throw new HoldClearRefused('a-reviewed-basis-is-required');
  if (typeof reviewedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(reviewedAt)) throw new HoldClearRefused('a-review-date-is-required');
  if (!existsSync(ctx.resolveRead(pathIn(ctx, FETCH_STATE_FILE)))) return false;
  return updateFetchState(ctx, st => {
    let changed = false; const cleared = [];
    if (sourceId && st.sources[sourceId] && st.sources[sourceId].hold) { cleared.push({ sourceId, hold: st.sources[sourceId].hold }); delete st.sources[sourceId].hold; changed = true; }
    if (origin && st.origins[origin] && st.origins[origin].review) { cleared.push({ origin, review: st.origins[origin].review }); delete st.origins[origin].review; changed = true; }
    if (changed) st.clearances = (st.clearances || []).concat(cleared.map(c => ({ ...c, basis: basis.trim(), reviewedAt }))).slice(-50);
    return changed;
  });
}

// What is held now, for the interface: per source, whether it is suspended or under review (its own hold, or its feed origin's review), and why.
// Content-free: codes, HTTP statuses and dates only. A state that cannot be read holds EVERY source (scope 'state'): it never reads as "no holds".
export function holdsFor(ctx, sources) {
  let st; try { st = readFetchState(ctx); } catch (e) { return Object.fromEntries(sources.map(s => [s.id, { code: 'retrieval-state-unreadable', httpStatus: null, at: null, scope: 'state' }])); }
  const out = {};
  for (const s of sources) {
    const own = st.sources && st.sources[s.id] && st.sources[s.id].hold;
    const origins = ((s.scope && s.scope.feedUrls) || []).map(u => { try { return new URL(u).origin; } catch { return null; } }).filter(Boolean);
    const ob = origins.map(o => st.origins && st.origins[o] && st.origins[o].review).find(Boolean);
    const h = own || ob; if (h) out[s.id] = { code: h.code, httpStatus: h.httpStatus || null, at: h.at || null, scope: own ? 'source' : 'origin' };
  }
  return out;
}
