// P5A item C: how reading-only stories get from a real run to the local interface WITHOUT being kept.
//
// A source whose permission allows reading but not keeping (read-display and transient, no store) has its stories fetched, shown and then gone. The run's
// result is therefore split in two:
//   - the CONTENT-FREE part (counts, statuses, the run record): ordinary data, safe to log or write;
//   - the transient stories, which exist only inside the process: `takeTransient()` hands them over exactly once, as a function (so that serialising
//     or logging the result cannot carry any wording), and a second call returns nothing.
// The interface (the server's session) holds them in memory and re-decides them against the current permissions whenever its state is recomputed, which every request whose inputs changed triggers (reassessTransient in
// server.mjs). They are never written to the store, state, health, run record, snapshot, generated pages, search index or any log, and a restart ends them.
//
// After an approved run, the session adopts the result with `adoptRun(session, result)` (below), which takes the stories through the one-shot
// `takeTransient()` and hands them to `adoptTransient`; the preview refresh path uses `adoptTransient` directly. Nothing here starts a run: the real
// entry (real-run.mjs, runApprovedRefresh) stays inactive until P5C is approved, and the server does not import it.
export function holdTransient(items) {
  let held = Array.isArray(items) ? items.slice() : [], taken = false;
  const take = () => { taken = true; const out = held; held = []; return out; };
  Object.defineProperty(take, 'taken', { get: () => taken, enumerable: false });
  return take;
}
// Stories of a source that was just fetched replace that source's earlier ones; other sources' stories are untouched.
export function adoptTransient(session, fetchedIds, items) {
  const ids = new Set(fetchedIds);
  session.transient = session.transient.filter(x => !ids.has(x.source)).concat(items);
  return session.transient.length;
}

// Adopt an approved run's result into the session, once. Returns a COUNT only.
//   - A result that is not a run result (no one-shot hand-over), or whose hand-over was already taken, is refused: a second adoption cannot clear or
//     replace what the first one showed, and a copy of a result (JSON, a log) carries no hand-over at all.
//   - A superseded run hands over nothing, and its hand-over is spent.
//   - Only sources the run actually read (status "ok") are replaced, and only stories of those sources are adopted.
// What is adopted is decided again against the current permissions whenever the interface's state is recomputed (server.mjs, reconcile and reassessTransient): a withdrawal, an unsubscription,
// a changed address or the end of the program ends it. Nothing is written.
export class HandoverRefused extends Error { constructor(code) { super(code); this.code = code; } }
export function adoptRun(session, result) {
  const take = result && result.takeTransient;
  if (typeof take !== 'function') throw new HandoverRefused('not-a-run-result');
  if (take.taken) throw new HandoverRefused('hand-over-already-taken');
  const items = take();
  if (result.superseded) return 0;
  const ok = new Set(Object.entries(result.sources || {}).filter(([, v]) => v && v.status === 'ok').map(([k]) => k));
  adoptTransient(session, ok, items.filter(x => x && ok.has(x.source)));
  return session.transient.length;
}
