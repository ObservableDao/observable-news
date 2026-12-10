// P5A: the validators and back-off state a real transport keeps in the Personal home (state/fetch-state.json). Kept apart from the transport so
// that the server can clear it without importing anything that can reach a network.
//
// Deleting a source's kept stories also clears that source's validators: otherwise a conditional request could be answered "not modified" and the
// stories the person just deleted would not come back on the next eligible refresh, although the feed still offers them (a deletion is not a ban;
// see docs/product/P4-ACCEPTANCE-RECORD.md). Back-off (Retry-After) is deliberately NOT cleared: it is the publisher's request, not the person's data.
import { atomicWrite, readJson } from './home.mjs';

export const FETCH_STATE_FILE = 'state/fetch-state.json';
export const emptyFetchState = () => ({ sources: {}, origins: {}, requests: 0 });

export function clearValidators(ctx, sourceIds) {
  const st = readJson(ctx, FETCH_STATE_FILE, null);
  if (!st || !st.sources) return false;
  let changed = false;
  for (const id of sourceIds) { const s = st.sources[id]; if (s && (s.etag !== undefined || s.lastModified !== undefined)) { delete s.etag; delete s.lastModified; changed = true; } }
  if (changed) atomicWrite(ctx, FETCH_STATE_FILE, st);
  return changed;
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
  const st = readJson(ctx, FETCH_STATE_FILE, null); if (!st) return false;
  let changed = false; const cleared = [];
  if (sourceId && st.sources && st.sources[sourceId] && st.sources[sourceId].hold) { cleared.push({ sourceId, hold: st.sources[sourceId].hold }); delete st.sources[sourceId].hold; changed = true; }
  if (origin && st.origins && st.origins[origin] && st.origins[origin].review) { cleared.push({ origin, review: st.origins[origin].review }); delete st.origins[origin].review; changed = true; }
  if (changed) { st.clearances = (st.clearances || []).concat(cleared.map(c => ({ ...c, basis: basis.trim(), reviewedAt }))).slice(-50); atomicWrite(ctx, FETCH_STATE_FILE, st); }
  return changed;
}

// What is held now, for the interface: per source, whether it is suspended or under review (its own hold, or its feed origin's review), and why.
// Content-free: codes, HTTP statuses and dates only.
export function holdsFor(ctx, sources) {
  const st = readJson(ctx, FETCH_STATE_FILE, null) || emptyFetchState(), out = {};
  for (const s of sources) {
    const own = st.sources && st.sources[s.id] && st.sources[s.id].hold;
    const origins = ((s.scope && s.scope.feedUrls) || []).map(u => { try { return new URL(u).origin; } catch { return null; } }).filter(Boolean);
    const ob = origins.map(o => st.origins && st.origins[o] && st.origins[o].review).find(Boolean);
    const h = own || ob; if (h) out[s.id] = { code: h.code, httpStatus: h.httpStatus || null, at: h.at || null, scope: own ? 'source' : 'origin' };
  }
  return out;
}
