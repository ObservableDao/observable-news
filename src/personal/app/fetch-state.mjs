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

// A source (a redirect was answered) or an origin (a Retry-After beyond the supported bound) held for a MANUAL REVIEW is not requested again until
// the owner clears the hold. Nothing in the application calls this: it is the owner's step after looking at the publisher's answer and, if needed,
// correcting the reviewed address or waiting out the period.
export function clearHold(ctx, { sourceId = null, origin = null } = {}) {
  const st = readJson(ctx, FETCH_STATE_FILE, null); if (!st) return false;
  let changed = false;
  if (sourceId && st.sources && st.sources[sourceId] && st.sources[sourceId].hold) { delete st.sources[sourceId].hold; changed = true; }
  if (origin && st.origins && st.origins[origin] && st.origins[origin].review) { delete st.origins[origin].review; changed = true; }
  if (changed) atomicWrite(ctx, FETCH_STATE_FILE, st);
  return changed;
}
