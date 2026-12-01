// One collection run: fetch (or replay) every source whose Fetch right is
// confirmed, parse, validate, apply rights, deduplicate, group, prune, snapshot.
import { parseFeed } from './feed.mjs';
import { normaliseItem } from './normalise.mjs';
import { applyRights } from './rights.mjs';
import { Grouper, WINDOW_MS } from './group.mjs';
import { decideItem, sweepState, applyDecisionToRecord, productionItemPolicy } from './item-policy.mjs';

export const RETENTION_DAYS = 14;   // M0 benchmark decision: 30 days exceeded the 25 MB state limit
// The stored record keeps only what later steps need. Text is kept only where a
// right allows it: the title for display or grouping, the excerpt already cut to
// its licensed length. Source type, sections and owner come from the register.
export function compact(item, groupId, hash, org = null, orgFrom = null) {
  const rec = { id: item.id, sourceId: item.sourceId, url: item.url, publishedAt: item.publishedAt, groupId, ownerGroup: item.ownerGroup };
  if (item.display.headline || item.groupText) rec.title = item.title;
  if (item.display.excerpt) rec.excerpt = item.display.excerpt;
  if (item.categories && item.categories.length) rec.cats = item.categories;   // already limited to analysable sources
  if (hash !== null && hash !== undefined) rec.sh = hash.toString(16);
  // Only for sources under an item policy: the organisation(s) the item named, and the rule they were read by, so that a
  // later run can re-decide this item and never mistake a value read one way for evidence under another.
  if (org) { rec.org = org; rec.orgFrom = orgFrom; }
  return rec;
}

export const emptyState = () => ({ version: 1, nextGroupId: 1, items: {}, groups: {}, sources: {}, quarantine: {} });

async function pool(list, n, fn) {
  const out = new Array(list.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k]); } }));
  return out;
}

// fetchSource(source, { etag, lastModified }) → { status: 200|304|error code, body?, etag?, lastModified? }
// itemPolicy: per-item permissions (item-policy.mjs). The default is the PRODUCTION policy (config/item-policy.json), so a
// caller that says nothing is protected; only an explicit NO_ITEM_POLICY (tests) applies source-level rights alone.
export async function collect({ register, state, fetchSource, now = Date.now(), concurrency = 8, retentionDays = RETENTION_DAYS, itemPolicy = productionItemPolicy() }) {
  const stats = { feeds: 0, ok: 0, notModified: 0, blocked: 0, failed: 0, parsed: 0, newItems: 0, duplicates: 0, stale: 0, quarantined: 0, groupsCreated: 0, joinedExisting: 0, comparisons: 0, excluded: 0, excludedByReason: {} };
  const oldest = now - retentionDays * 86400_000;
  const sources = register.sources.filter(s => s.rights.fetch.status === 'confirmed');

  // Retained items first follow the CURRENT permissions: anything narrowed is stripped, anything withdrawn or no longer
  // decidable is removed, before it can seed grouping, be counted or reach a snapshot.
  stats.sweep = sweepState(state, register, itemPolicy, now);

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

  // TWO PASSES. Pass 1 reads every feed and re-decides every retained item the feeds list again (a permission change can
  // arrive in any feed); each item that is removed or loses its grouping right leaves the grouping index at once. Only
  // when ALL such changes are applied does pass 2 admit new items, so no new grouping decision, in any feed order, can be
  // influenced by an item whose permission has just narrowed, ended or been withdrawn.
  const queue = [];
  for (const { s, r } of results) {
    stats.feeds++;
    const meta = state.sources[s.id] || { failStreak: 0 };
    if (r.status === 'blocked') { stats.blocked++; meta.health = 'blocked'; meta.lastError = String(r.code || 'robots'); state.sources[s.id] = meta; continue; }
    if (r.status === 304) { stats.notModified++; meta.failStreak = 0; meta.health = 'ok'; state.sources[s.id] = meta; continue; }
    if (r.status !== 200) { stats.failed++; meta.failStreak = (meta.failStreak || 0) + 1; meta.health = meta.failStreak >= 3 ? 'failing' : 'degraded'; meta.lastError = String(r.code || r.status); state.sources[s.id] = meta; continue; }
    let feed;
    try { feed = parseFeed(r.body); } catch (e) { stats.failed++; state.quarantine['parse-error'] = (state.quarantine['parse-error'] || 0) + 1; meta.failStreak = (meta.failStreak || 0) + 1; state.sources[s.id] = meta; continue; }
    stats.ok++; meta.failStreak = 0; meta.health = 'ok'; meta.etag = r.etag; meta.lastModified = r.lastModified; state.sources[s.id] = meta;
    for (const raw of feed.items) {
      stats.parsed++;
      let n;
      try { n = normaliseItem(raw, s, now); } catch { n = { quarantine: 'item-error' }; } // one bad item never stops the run
      if (n.quarantine) { stats.quarantined++; state.quarantine[n.quarantine] = (state.quarantine[n.quarantine] || 0) + 1; continue; }
      // Items older than retention are skipped, or they would be pruned and re-added on every run.
      if (Date.parse(n.item.publishedAt) < oldest) { stats.stale++; continue; }
      // A URL already stored is not simply skipped. For a source under an item policy the incoming copy is decided again, so
      // that an item whose organisation has changed, or has become excluded or unresolved, cannot be kept by deduplication.
      // Only the record of the SAME source is touched: a copy from another feed never replaces the stored record's source,
      // owner or provenance.
      const stored = state.items[n.item.id];
      if (stored && stored.sourceId === s.id && itemPolicy.sources.has(s.id)) {
        stats.duplicates++;
        const dd = decideItem({ source: s, raw, policy: itemPolicy, now });
        const gone = reason => { delete state.items[n.item.id]; grouper.detach(n.item.id); stats.removedOnRecheck = (stats.removedOnRecheck || 0) + 1; stats.excludedByReason[reason] = (stats.excludedByReason[reason] || 0) + 1; const key = `removed:${reason}`; state.quarantine[key] = (state.quarantine[key] || 0) + 1; };
        if (dd.decision === 'exclude') gone(dd.reason);
        else {
          // The feed now says what it says: record it, read by the current rule, and narrow what is kept to it.
          const res = applyDecisionToRecord(state, { ...stored, org: dd.org, orgFrom: dd.orgFrom }, s, itemPolicy, now, () => grouper.allocateId());
          if (res.drop) gone(res.drop);
          else {
            state.items[n.item.id] = res.rec;
            // An item that may no longer be grouped must leave the index too: its fingerprint, its URL association and its
            // place in (and ownership of) the group it was in.
            if (res.rights.group !== 'confirmed') grouper.detach(n.item.id);
          }
        }
        continue;
      }
      queue.push({ s, raw, n });
    }
  }

  for (const { s, raw, n } of queue) {
    // Another copy (this feed or another) may have been admitted, or the stored one may have been removed in pass 1.
    if (state.items[n.item.id]) { stats.duplicates++; continue; }
    // Item-level permission, BEFORE rights are applied, grouping, storage or anything is counted. An excluded item
    // leaves only a count by reason: no text, link or title is kept.
    const decision = decideItem({ source: s, raw, policy: itemPolicy, now });
    if (decision.decision === 'exclude') {
      stats.excluded++; stats.excludedByReason[decision.reason] = (stats.excludedByReason[decision.reason] || 0) + 1;
      const key = `excluded:${decision.reason}`; state.quarantine[key] = (state.quarantine[key] || 0) + 1;
      continue;
    }
    const item = applyRights(n.item, s, decision.rights);
    const existingGroups = grouper.created;
    const groupId = grouper.add(item);
    if (grouper.created > existingGroups) stats.groupsCreated++; else stats.joinedExisting++;
    state.items[item.id] = compact(item, groupId, grouper.lastHash, itemPolicy.sources.has(s.id) ? decision.org : null, itemPolicy.sources.has(s.id) ? decision.orgFrom : null); stats.newItems++;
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
  stats.groupsTotal = Object.keys(state.groups).length;
  stats.itemsTotal = Object.keys(state.items).length;
  stats.newGroupsThisRun = grouper.created;
  return { state, stats };
}
