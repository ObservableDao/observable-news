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
