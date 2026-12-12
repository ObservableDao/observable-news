// One collection run: fetch (or replay) every source whose Fetch right is
// confirmed, parse, validate, apply rights, deduplicate, group, prune, snapshot.
import { parseFeed } from './feed.mjs';
import { requireStamp } from '../product/stamp.mjs';
import { trustState, isTrustedState, isTrustedRegister } from '../product/collected.mjs';
import { normaliseItem } from './normalise.mjs';
import { applyRights } from './rights.mjs';
import { Grouper, WINDOW_MS } from './group.mjs';
import { decideCopies, sweepState, applyDecisionToRecord, productionItemPolicy, mayGroup, effectiveHistory, narrowRecord } from './item-policy.mjs';
import { applyHolds, productionHolds, heldRightCount } from '../sources/holds.mjs';
import { needsByline } from '../sources/attribution.mjs';
import { applyTitle, newRecordExtras, enforceHistoryBudget, productionSignals, signalSourceProblems } from './revisions.mjs';

// State size. STATE_BYTE_LIMIT is the hard ceiling (the M0 state limit, 25 MiB) and is never raised. STATE_TARGET_BYTES is the
// M2 full-volume acceptance target (18 MiB): previous headlines (and, if that is not enough, observed times) are dropped,
// oldest published first, to stay within it; current data is never dropped to make room for history. If current data alone
// exceeds the target, stats.stateOverTarget says so (and stateOverCeiling for the hard ceiling); nothing else is dropped.
export const STATE_BYTE_LIMIT = 25 * 1024 * 1024;
export const STATE_TARGET_BYTES = 18 * 1024 * 1024;
export const RETENTION_DAYS = 14;   // M0 benchmark decision: 30 days exceeded the 25 MB state limit
// The stored record keeps only what later steps need. Text is kept only where a
// right allows it: the title for display or grouping, the excerpt already cut to
// its licensed length. Source type, sections and owner come from the register.
export function compact(item, groupId, hash, org = null, orgFrom = null, extras = null) {
  const rec = { id: item.id, sourceId: item.sourceId, url: item.url, publishedAt: item.publishedAt, groupId, ownerGroup: item.ownerGroup };
  if (item.display.headline || item.groupText) rec.title = item.title;
  if (item.display.excerpt) rec.excerpt = item.display.excerpt;
  if (item.categories && item.categories.length) rec.cats = item.categories;   // already limited to analysable sources
  if (hash !== null && hash !== undefined) rec.sh = hash.toString(16);
  // Only for sources under an item policy: the organisation(s) the item named, and the rule they were read by, so that a
  // later run can re-decide this item and never mistake a value read one way for evidence under another.
  if (org) { rec.org = org; rec.orgFrom = orgFrom; }
  // A3: time fields and a correction signal, each only where the caller found it permitted and supported (see collect()).
  if (extras && rec.title !== undefined && item.display.headline) Object.assign(rec, extras);
  return rec;
}

export const emptyState = (stamp = { product: 'public' }) => trustState({ ...stamp, version: 1, nextGroupId: 1, items: {}, groups: {}, sources: {}, quarantine: {} }, stamp.product);

async function pool(list, n, fn) {
  const out = new Array(list.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k]); } }));
  return out;
}

// fetchSource(source, { etag, lastModified }) → { status: 200|304|error code, body?, etag?, lastModified? }
// itemPolicy: per-item permissions (item-policy.mjs). The default is the PRODUCTION policy (config/item-policy.json), so a
// caller that says nothing is protected; only an explicit NO_ITEM_POLICY (tests) applies source-level rights alone.
// admitResponse(source): OPTIONAL, and only ever narrowing. Asked immediately before a successful response is parsed; anything but true leaves that
// response unparsed (counted as `refused`, the source's previous health is kept), so nothing of it can reach the state. Public passes none and is
// unchanged: every response is parsed exactly as before (Personal PR 2, review of PR #65, finding C).
export async function collect({ register, state, fetchSource, now = Date.now(), concurrency = 8, retentionDays = RETENTION_DAYS, itemPolicy = productionItemPolicy(), signals = productionSignals(), stateTarget = STATE_TARGET_BYTES, holds = productionHolds(), stamp = { product: 'public' }, admitResponse = undefined }) {
  if (admitResponse !== undefined && typeof admitResponse !== 'function') throw new Error('admitResponse must be a function');
  // The state must carry exactly the stamp of the product this run is for (defence in depth; see src/product/stamp.mjs). A Public run
  // given Personal state, or the reverse, stops here rather than mixing the two. State written before P1 has no stamp and stays
  // readable by Public only, and only when it came through a trusted route (a fresh emptyState(), a previous trusted run, or the intake).
  const callerRegister = register;
  const inputTrusted = isTrustedState(state, stamp.product);
  requireStamp(state, stamp, 'state', { legacyPublic: inputTrusted });
  // Documentary holds (holds.mjs): the live pipeline works from the EFFECTIVE register, in which a held right is pending. Nothing
  // below can see the recorded status of a held right, so a held source is neither fetched nor retained nor shown.
  const heldRights = heldRightCount(register, holds);
  register = applyHolds(register, holds);
  const stats = { feeds: 0, ok: 0, notModified: 0, blocked: 0, failed: 0, parsed: 0, newItems: 0, duplicates: 0, stale: 0, quarantined: 0, groupsCreated: 0, joinedExisting: 0, comparisons: 0, excluded: 0, excludedByReason: {} };
  if (heldRights) stats.heldRights = heldRights;
  const oldest = now - retentionDays * 86400_000;
  const sources = register.sources.filter(s => s.rights.fetch.status === 'confirmed');
  const badMappings = signalSourceProblems(signals, register);
  if (badMappings.length) throw new Error(badMappings.join('; '));

  // Retained items first follow the CURRENT permissions: anything narrowed is stripped, anything withdrawn or no longer
  // decidable is removed, before it can seed grouping, be counted or reach a snapshot.
  stats.sweep = sweepState(state, register, itemPolicy, now, signals);

  // Rebuild the grouping index from items still inside the window.
  // Group ids must stay unique across all retained history, even when nothing
  // was collected for longer than the grouping window: continue from the stored
  // counter, and never below the highest id already in state.
  let highest = 0;
  for (const id in state.groups) { const n = Number(id.slice(1)); if (Number.isFinite(n) && n > highest) highest = n; }
  const grouper = new Grouper({ nextId: Math.max(state.nextGroupId || 1, highest + 1) });
  const recent = Object.values(state.items).filter(it => now - Date.parse(it.publishedAt) <= WINDOW_MS).sort((a, b) => a.publishedAt < b.publishedAt ? -1 : 1);
  for (const it of recent) grouper.seed(it, it.groupId);

  const results = await pool(sources, concurrency, async s => {
    const meta = state.sources[s.id] || {};
    try { return { s, r: await fetchSource(s, { etag: meta.etag, lastModified: meta.lastModified }) }; } catch (e) { return { s, r: { status: 'error', code: e.code || e.message } }; }
  });

  // GATHER, THEN DECIDE, THEN ADMIT. Every copy of every item is read first, grouped by item and by source, so nothing is
  // decided from the order copies happen to arrive in. Same-source copies are decided together (decideCopies): an exclusion
  // or unresolved permission on any copy prevails, and otherwise the narrowest rights apply. A copy from ANOTHER source keeps
  // its own, independent permission and never inherits or loses another source's. Then two passes: pass 1 re-decides every
  // retained item its own source lists again (a permission change can arrive in any feed); each item that is removed or loses
  // its grouping right leaves the grouping index at once. Only when ALL such changes are applied does pass 2 admit new items,
  // so no new grouping decision, in any feed order, can be influenced by an item whose permission has just narrowed, ended or
  // been withdrawn, and an item removed in pass 1 is not admitted again in this run by any copy from the same source.
  const seen = new Map();   // item id -> Map(source id -> { s, copies: [{ raw, n, stale, seq }] }), in order of first appearance
  let seq = 0;
  for (const { s, r } of results) {
    stats.feeds++;
    const meta = state.sources[s.id] || { failStreak: 0 };
    if (r.status === 'blocked') { stats.blocked++; meta.health = 'blocked'; meta.lastError = String(r.code || 'robots'); state.sources[s.id] = meta; continue; }
    if (r.status === 304) { stats.notModified++; meta.failStreak = 0; meta.health = 'ok'; state.sources[s.id] = meta; continue; }
    if (r.status !== 200) { stats.failed++; meta.failStreak = (meta.failStreak || 0) + 1; meta.health = meta.failStreak >= 3 ? 'failing' : 'degraded'; meta.lastError = String(r.code || r.status); state.sources[s.id] = meta; continue; }
    if (admitResponse && (await admitResponse(s)) !== true) { stats.refused = (stats.refused || 0) + 1; continue; }   // not parsed, nothing kept
    let feed;
    try { feed = parseFeed(r.body); } catch (e) { stats.failed++; state.quarantine['parse-error'] = (state.quarantine['parse-error'] || 0) + 1; meta.failStreak = (meta.failStreak || 0) + 1; state.sources[s.id] = meta; continue; }
    stats.ok++; meta.failStreak = 0; meta.health = 'ok'; meta.etag = r.etag; meta.lastModified = r.lastModified; state.sources[s.id] = meta;
    for (const raw of feed.items) {
      stats.parsed++;
      let n;
      try { n = normaliseItem(raw, s, now); } catch { n = { quarantine: 'item-error' }; } // one bad item never stops the run
      if (n.quarantine) { stats.quarantined++; state.quarantine[n.quarantine] = (state.quarantine[n.quarantine] || 0) + 1; continue; }
      // Items older than retention are never admitted, or they would be pruned and re-added on every run. A stale copy still
      // takes part in the permission decision for its item: it cannot be used to slip past an exclusion on a newer copy.
      const stale = Date.parse(n.item.publishedAt) < oldest;
      if (stale) stats.stale++;
      let bySource = seen.get(n.item.id); if (!bySource) seen.set(n.item.id, bySource = new Map());
      let g = bySource.get(s.id); if (!g) bySource.set(s.id, g = { s, copies: [] });
      g.copies.push({ raw, n, stale, seq: seq++ });
    }
  }

  const verdicts = new Map();
  const verdictOf = (id, g) => { let v = verdicts.get(g); if (!v) { v = decideCopies({ source: g.s, raws: g.copies.map(c => c.raw), policy: itemPolicy, now }); verdicts.set(g, v); if (v.conflict) stats.sameSourceConflicts = (stats.sameSourceConflicts || 0) + 1; } return v; };
  const freshOf = g => g.copies.filter(c => !c.stale);
  const handled = new Set();   // source groups settled in pass 1: pass 2 never looks at them again
  const nowIso = new Date(now).toISOString();
  // A3. The same source lists a stored item again: its CURRENT headline follows what the feed now says, exactly, and the
  // optional extras follow their own permissions. Only the headline right is needed to keep the current wording up to date;
  // previous wording is kept only under the separate history right (applyTitle). Copies that disagree with one another
  // change nothing, so the order of copies never decides. Group membership is never touched: a title change does not
  // regroup (the stored fingerprint and group id stay).
  //
  // What the feed's copies say about a publisher correction mark, for ONE item and ONE source, in exactly one state:
  //   barred     the item's effective fetch, headline and analyse rights are not all confirmed: the field is not read at all;
  //   none       every copy was read and none carries a reviewed marker;
  //   signal     every copy was read and all carry the same one reviewed marker;
  //   ambiguous  a copy matches more than one mapping (e.g. a correction value and a retraction value): nothing is guessed;
  //   conflict   the copies of the item disagree with one another.
  // An item that is NOT in a later feed is none of these: it is simply not looked at, and its retained mark is neither
  // confirmed nor removed. Absence from a feed never produces, confirms or clears a mark.
  const mayReadSignal = rights => rights.fetch === 'confirmed' && rights.headline === 'confirmed' && rights.analyse === 'confirmed';
  const signalOf = (g, rights) => {
    if (!mayReadSignal(rights)) return { state: 'barred' };
    const reads = freshOf(g).map(c => signals.read(g.s.id, c.raw.categories, now));
    if (!reads.length) return { state: 'barred' };
    if (reads.some(r => r.state === 'ambiguous')) return { state: 'ambiguous' };
    const one = JSON.stringify(reads[0]);
    if (reads.some(r => JSON.stringify(r) !== one)) return { state: 'conflict' };
    return reads[0];
  };
  const tally = k => { stats[k] = (stats[k] || 0) + 1; };
  // The mark a record carries after this listing. An unchanged mark keeps the time Observable first saw it; a changed one (a
  // different kind, mapping or version) is a new observation with its own time. Anything but a clear, agreed mark removes it.
  const withSignal = (rec, sig) => {
    if (sig.state === 'signal') {
      if (rec.corr && rec.corr.kind === sig.kind && rec.corr.signal === sig.signal && typeof rec.corr.seen === 'string') return rec;
      tally('signalsSet'); return { ...rec, corr: { kind: sig.kind, signal: sig.signal, seen: nowIso } };
    }
    if (sig.state === 'ambiguous') tally('signalsAmbiguous'); else if (sig.state === 'conflict') tally('signalsConflicting');
    if (!rec.corr) return rec;
    tally(sig.state === 'none' ? 'signalsCleared' : 'signalsSuppressed');
    const out = { ...rec }; delete out.corr; return out;
  };
  const agreedStated = fresh => {
    const titles = new Set(fresh.map(c => c.n.item.title)), times = new Set(fresh.map(c => c.n.item.stated || ''));
    return titles.size === 1 && times.size === 1 ? ([...times][0] || null) : null;
  };
  // The author credit a source's attribution block asks for (attribution.mjs). Read only for such a source, only under the
  // headline right it is shown with, from the byline field (never `author`, which the item policy reads as an organisation).
  // The listing's own statement is current: copies that agree set it; copies that disagree, or a listing with no usable name,
  // remove it, and an item without it cannot be displayed (creditFor). Only the name is kept, never an address or a link.
  const agreedByline = fresh => { const names = new Set(fresh.map(c => c.n.item.byline || '')); return names.size === 1 ? ([...names][0] || null) : null; };
  const withByline = (rec, g, rights) => {
    if (!needsByline(g.s) || rights.headline !== 'confirmed') { if (rec.by === undefined) return rec; const o = { ...rec }; delete o.by; return o; }
    const fresh = freshOf(g); if (!fresh.length) return rec;
    const by = agreedByline(fresh);
    for (const c of fresh) tally(c.n.item.byline ? 'bylinePresent' : c.n.item.bylineState === 'discarded' ? 'bylineDiscarded' : 'bylineAbsent');
    if (by === rec.by) return rec;
    const o = { ...rec }; if (by) o.by = by; else delete o.by; return o;
  };
  const refresh = (rec, g, rights, history) => {
    // Without the headline right nothing display-only is kept (a grouping-only item carries no time or correction field).
    if (rights.headline !== 'confirmed') return narrowRecord(rec, rights, history);
    if (rec.title === undefined) return rec;
    const fresh = freshOf(g); if (!fresh.length) return rec;
    let out = rec;
    const titles = new Set(fresh.map(c => c.n.item.title));
    if (titles.size === 1) {
      const before = rec;
      out = applyTitle(rec, [...titles][0], { now, history, stated: agreedStated(fresh) });
      if (out.title !== before.title) { stats.titleUpdates = (stats.titleUpdates || 0) + 1; if (out.rev && out.rev !== before.rev) stats.revisions = (stats.revisions || 0) + 1; }
    }
    return withByline(withSignal(out, signalOf(g, rights)), g, rights);
  };

  // PASS 1. A URL already stored by the SAME source, under an item policy, is decided again from ALL of that source's copies,
  // so that an item whose organisation has changed, or has become excluded or unresolved, cannot be kept by deduplication.
  // Only the record of the SAME source is touched: a copy from another feed never replaces the stored record's source,
  // owner or provenance.
  for (const [id, bySource] of seen) {
    const stored = state.items[id];
    if (!stored) continue;
    const g = bySource.get(stored.sourceId);
    if (!g || !itemPolicy.sources.has(g.s.id)) continue;
    handled.add(g);
    stats.duplicates += freshOf(g).length;
    const v = verdictOf(id, g);
    const gone = reason => { delete state.items[id]; grouper.detach(id); stats.removedOnRecheck = (stats.removedOnRecheck || 0) + 1; stats.excludedByReason[reason] = (stats.excludedByReason[reason] || 0) + 1; const key = `removed:${reason}`; state.quarantine[key] = (state.quarantine[key] || 0) + 1; };
    if (v.decision === 'exclude') { gone(v.reason); continue; }
    // The feed now says what it says: record it, read by the current rule, and narrow what is kept to it.
    const res = applyDecisionToRecord(state, { ...stored, org: v.org, orgFrom: v.orgFrom }, g.s, itemPolicy, now, () => grouper.allocateId());
    if (res.drop) { gone(res.drop); continue; }
    state.items[id] = refresh(res.rec, g, res.rights, res.history);
    // An item that may no longer be grouped must leave the index too: its fingerprint, its URL association and its
    // place in (and ownership of) the group it was in.
    if (!mayGroup(res.rights)) grouper.detach(id);
  }

  // PASS 2. Decide every remaining source group, then admit in the order the admitted copies were read.
  const admits = [];
  for (const [id, bySource] of seen) {
    let admitted = null;
    for (const g of bySource.values()) {
      if (handled.has(g)) continue;
      const fresh = freshOf(g);
      if (!fresh.length) continue;
      const v = verdictOf(id, g);
      // Item-level permission, BEFORE rights are applied, grouping, storage or anything is counted. An excluded item
      // leaves only a count by reason: no text, link or title is kept.
      if (v.decision === 'exclude') {
        stats.excluded += fresh.length; stats.excludedByReason[v.reason] = (stats.excludedByReason[v.reason] || 0) + fresh.length;
        const key = `excluded:${v.reason}`; state.quarantine[key] = (state.quarantine[key] || 0) + fresh.length;
        continue;
      }
      // Another source's copy (or the same source's stored one) already holds this URL: this one is a duplicate. Whether an
      // independently permitted copy of another source is admitted never depends on what a different source decided.
      if (state.items[id] || admitted) {
        stats.duplicates += fresh.length;
        const stored = state.items[id];
        if (stored && stored.sourceId === g.s.id) state.items[id] = refresh(stored, g, v.rights, effectiveHistory({ source: g.s, decision: v, policy: itemPolicy }));
        continue;
      }
      admitted = { id, g, v, copy: fresh[0] };
      stats.duplicates += fresh.length - 1;
    }
    if (admitted) admits.push(admitted);
  }
  admits.sort((a, b) => a.copy.seq - b.copy.seq);
  for (const { g, v, copy } of admits) {
    const s = g.s, n = copy.n;
    const item = applyRights(n.item, s, v.rights);
    const existingGroups = grouper.created;
    const groupId = grouper.add(item);
    if (grouper.created > existingGroups) stats.groupsCreated++; else stats.joinedExisting++;
    const history = effectiveHistory({ source: s, decision: v, policy: itemPolicy });
    // Everything beyond the current headline follows the item's EFFECTIVE rights: nothing is built for an item that may only be
    // grouped. (compact() also refuses extras without a displayable headline; this keeps them from being built at all.)
    const extras = newRecordExtras({ history, headline: v.rights.headline, stated: agreedStated(freshOf(g)), now });
    const sig = signalOf(g, v.rights);
    if (sig.state === 'signal') extras.corr = { kind: sig.kind, signal: sig.signal, seen: nowIso };
    else if (sig.state === 'ambiguous') tally('signalsAmbiguous'); else if (sig.state === 'conflict') tally('signalsConflicting');
    if (needsByline(s) && v.rights.headline === 'confirmed') {
      const by = agreedByline(freshOf(g));
      for (const c of freshOf(g)) tally(c.n.item.byline ? 'bylinePresent' : c.n.item.bylineState === 'discarded' ? 'bylineDiscarded' : 'bylineAbsent');
      if (by) extras.by = by;
    }
    state.items[item.id] = compact(item, groupId, grouper.lastHash, itemPolicy.sources.has(s.id) ? v.org : null, itemPolicy.sources.has(s.id) ? v.orgFrom : null, extras); stats.newItems++;
  }
  stats.comparisons = grouper.comparisons;
  state.nextGroupId = Math.max(state.nextGroupId || 1, grouper.next);   // one counter hands out every id in a run, so this never regresses

  // Prune old items, then recount every group's summary from the reports the
  // state still holds. A group's itemCount, publishers (independent
  // organisations: distinct ownerGroup), firstSeen and lastSeen always describe
  // its retained reports, whether or not it received anything new in this run.
  // A group with no retained report is removed. Grouping itself is unchanged.
  const cutoff = now - retentionDays * 86400_000;
  let pruned = 0;
  const summary = new Map();
  for (const [id, it] of Object.entries(state.items)) {
    if (Date.parse(it.publishedAt) < cutoff) { delete state.items[id]; pruned++; continue; }
    if (!it.groupId) continue;
    let s = summary.get(it.groupId);
    if (!s) summary.set(it.groupId, s = { firstSeen: it.publishedAt, lastSeen: it.publishedAt, itemCount: 0, owners: new Set() });
    s.itemCount++; s.owners.add(it.ownerGroup);
    if (it.publishedAt < s.firstSeen) s.firstSeen = it.publishedAt;
    if (it.publishedAt > s.lastSeen) s.lastSeen = it.publishedAt;
  }
  for (const id of Object.keys(state.groups)) if (!summary.has(id)) delete state.groups[id];
  for (const [id, s] of summary) {
    const g = state.groups[id], publishers = s.owners.size;
    if (g && g.firstSeen === s.firstSeen && g.lastSeen === s.lastSeen && g.itemCount === s.itemCount && g.publishers === publishers) continue;
    state.groups[id] = { id, firstSeen: s.firstSeen, lastSeen: s.lastSeen, itemCount: s.itemCount, publishers };
  }
  stats.pruned = pruned;
  // History is dropped, never current data, to stay within the acceptance target; the hard ceiling is reported, never raised.
  if (Object.values(state.items).some(r => r.rev || r.ts !== undefined)) {
    const dropped = enforceHistoryBudget(state, stateTarget);
    if (dropped) stats.historyDropped = dropped;
    const bytes = Buffer.byteLength(JSON.stringify(state));
    stats.stateBytes = bytes;
    if (bytes > stateTarget) stats.stateOverTarget = true;
    if (bytes > STATE_BYTE_LIMIT) stats.stateOverCeiling = true;
  }
  stats.groupsTotal = Object.keys(state.groups).length;
  stats.itemsTotal = Object.keys(state.items).length;
  stats.newGroupsThisRun = grouper.created;
  // Trust is carried forward, never conferred by the stamp: only trusted input (and, for Public, a register that came through the intake)
  // gives trusted output. Anything else still runs, but the Public snapshot path will refuse its result.
  if (inputTrusted && (stamp.product !== 'public' || isTrustedRegister(callerRegister))) trustState(state, stamp.product);
  return { state, stats };
}
