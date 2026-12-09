// P5A item C: how reading-only stories get from a real run to the local interface WITHOUT being kept.
//
// A source whose permission allows reading but not keeping (read-display and transient, no store) has its stories fetched, shown and then gone. The run's
// result is therefore split in two:
//   - the CONTENT-FREE part (counts, statuses, the run record): ordinary data, safe to log or write;
//   - the transient stories, which exist only inside the process: `takeTransient()` hands them over exactly once, as a function (so that serialising
//     or logging the result cannot carry any wording), and a second call returns nothing.
// The interface (the server's session) holds them in memory and re-decides them at every request against the current permissions (reassessTransient in
// server.mjs). They are never written to the store, state, health, run record, snapshot, generated pages, search index or any log, and a restart ends them.
//
// P5C (not started) calls `adoptTransient(session, fetchedIds, run.takeTransient())` after an approved run; the preview refresh path uses the same function.
export function holdTransient(items) {
  let held = Array.isArray(items) ? items.slice() : [];
  return () => { const out = held; held = []; return out; };
}
// Stories of a source that was just fetched replace that source's earlier ones; other sources' stories are untouched.
export function adoptTransient(session, fetchedIds, items) {
  const ids = new Set(fetchedIds);
  session.transient = session.transient.filter(x => !ids.has(x.source)).concat(items);
  return session.transient.length;
}
