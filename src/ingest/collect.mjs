// One collection run: fetch (or replay) every source whose Fetch right is
// confirmed, parse, validate, apply rights, deduplicate, group, prune, snapshot.
import { parseFeed } from './feed.mjs';
import { normaliseItem } from './normalise.mjs';
import { applyRights } from './rights.mjs';
import { Grouper, WINDOW_MS } from './group.mjs';
import { Grouper2, GROUP_RULES, PARAMS as GROUP_PARAMS } from './group2.mjs';

export const RETENTION_DAYS = 14;   // M0 benchmark decision: 30 days exceeded the 25 MB state limit
// The stored record keeps only what later steps need. Text is kept only where a
// right allows it: the title for display or grouping, the excerpt already cut to
// its licensed length. Source type, sections and owner come from the register.
// gr marks a report its source allowed to be grouped by text; gs holds hashed
// word keys of a summary whose grouping use is evidenced (never the text).
export function compact(item, groupId, { sh = null, gs = null } = {}) {
  const rec = { id: item.id, sourceId: item.sourceId, url: item.url, publishedAt: item.publishedAt, groupId, ownerGroup: item.ownerGroup };
  if (item.display.headline || item.groupText) rec.title = item.title;
  if (item.display.excerpt) rec.excerpt = item.display.excerpt;
  if (item.categories && item.categories.length) rec.cats = item.categories;   // already limited to analysable sources
  if (item.groupText) rec.gr = 1;
  if (sh !== null && sh !== undefined) rec.sh = sh.toString(16);
  if (gs && gs.length) rec.gs = gs;
  return rec;
}

export const emptyState = () => ({ version: 1, nextGroupId: 1, items: {}, groups: {}, sources: {}, quarantine: {} });

async function pool(list, n, fn) {
  const out = new Array(list.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k]); } }));
  return out;
}

// fetchSource(source, { etag, lastModified }) → { status: 200|304|error code, body?, etag?, lastModified? }
// grouping: 'simhash-1' (default: the M0/M1 grouper) or 'group-2' (M2 PR 2,
// opt-in for evaluation: it did not meet the held-out precision minimum, see
// docs/GROUPING-BENCHMARK.md). Switching rules never moves a report that
// already has a group: existing assignments, and so story URLs, stay.
export const DEFAULT_GROUPING = 'simhash-1';
export async function collect({ register, state, fetchSource, now = Date.now(), concurrency = 8, retentionDays = RETENTION_DAYS, grouping = DEFAULT_GROUPING, groupParams = GROUP_PARAMS }) {
  const stats = { feeds: 0, ok: 0, notModified: 0, blocked: 0, failed: 0, parsed: 0, newItems: 0, duplicates: 0, stale: 0, quarantined: 0, groupsCreated: 0, joinedExisting: 0, comparisons: 0 };
  const oldest = now - retentionDays * 86400_000;
  const sources = register.sources.filter(s => s.rights.fetch.status === 'confirmed');

  // Rebuild the grouping index from items still inside the window.
  // Group ids must stay unique across all retained history, even when nothing
  // was collected for longer than the grouping window: continue from the stored
  // counter, and never below the highest id already in state.
  let highest = 0;
  for (const id in state.groups) { const n = Number(id.slice(1)); if (Number.isFinite(n) && n > highest) highest = n; }
  const v2 = grouping === GROUP_RULES;
  if (!v2 && grouping !== 'simhash-1') throw new Error(`unknown grouping rules ${grouping}`);
  const nextId = Math.max(state.nextGroupId || 1, highest + 1);
  const grouper = v2 ? new Grouper2({ nextId, params: groupParams }) : new Grouper({ nextId });
  const seedWindow = v2 ? (groupParams.windowHours + groupParams.seedExtraHours) * 3_600_000 : WINDOW_MS;
  const bySource = new Map(register.sources.map(s => [s.id, s]));
  const recent = Object.values(state.items).filter(it => now - Date.parse(it.publishedAt) <= seedWindow).sort((a, b) => a.publishedAt < b.publishedAt ? -1 : a.publishedAt > b.publishedAt ? 1 : a.id < b.id ? -1 : 1);
  // A stored report is grouped by its text only if it was groupable when stored
  // (gr, or a legacy SimHash) and its source still has a confirmed group right.
  for (const it of recent) {
    const src = bySource.get(it.sourceId);
    grouper.seed(it, it.groupId, { groupable: (it.gr === 1 || !!it.sh) && !!src && src.rights.group.status === 'confirmed' });
  }
  const before = grouper.groups.size;
  const prevRules = state.groupRules || (Object.keys(state.items).length ? 'simhash-1' : null);
  const batch = [], batchIds = new Set();

  const added = new Map(); // groupId -> items added this run
  const results = await pool(sources, concurrency, async s => {
    const meta = state.sources[s.id] || {};
    try { return { s, r: await fetchSource(s, { etag: meta.etag, lastModified: meta.lastModified }) }; } catch (e) { return { s, r: { status: 'error', code: e.code || e.message } }; }
  });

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
      if (state.items[n.item.id] || batchIds.has(n.item.id)) { stats.duplicates++; continue; }
      batchIds.add(n.item.id);
      batch.push(applyRights(n.item, s));
    }
  }
  // Group the run's new reports together, in publication order (group-2), or
  // one by one in collection order (simhash-1, as before).
  const existing = new Set(grouper.groups.keys());
  if (v2) {
    const res = grouper.addBatch(batch);
    for (const item of batch) {
      const { gid, gs } = res.get(item.id);
      added.set(gid, (added.get(gid) || 0) + 1);
      if (existing.has(gid)) stats.joinedExisting++; else { stats.groupsCreated++; existing.add(gid); }
      state.items[item.id] = compact(item, gid, { gs }); stats.newItems++;
    }
  } else {
    for (const item of batch) {
      const gid = grouper.add(item);
      added.set(gid, (added.get(gid) || 0) + 1);
      if (existing.has(gid)) stats.joinedExisting++; else { stats.groupsCreated++; existing.add(gid); }
      state.items[item.id] = compact(item, gid, { sh: grouper.lastHash }); stats.newItems++;
    }
  }
  stats.comparisons = grouper.comparisons;
  state.nextGroupId = grouper.next;
  state.groupRules = grouping;
  if (prevRules && prevRules !== grouping) { state.groupRulesPrevious = prevRules; state.groupRulesChangedAt = new Date(now).toISOString(); }

  // Update group summaries for touched groups; prune old items and empty groups.
  const cutoff = now - retentionDays * 86400_000;
  let pruned = 0;
  for (const [id, it] of Object.entries(state.items)) if (Date.parse(it.publishedAt) < cutoff) { delete state.items[id]; pruned++; }
  // Publishers: independent organisations among the group's retained reports,
  // counted from the reports themselves (never articles, never a running maximum).
  const ownersOf = new Map();
  for (const it of Object.values(state.items)) if (added.has(it.groupId)) (ownersOf.get(it.groupId) || ownersOf.set(it.groupId, new Set()).get(it.groupId)).add(it.ownerGroup);
  for (const [gid, n] of added) {
    const g = grouper.groups.get(gid), prev = state.groups[gid];
    state.groups[gid] = {
      id: gid,
      firstSeen: prev && prev.firstSeen < g.firstSeen ? prev.firstSeen : g.firstSeen,
      lastSeen: prev && prev.lastSeen > g.lastSeen ? prev.lastSeen : g.lastSeen,
      itemCount: (prev ? prev.itemCount : 0) + n,
      publishers: (ownersOf.get(gid) || new Set()).size,
    };
  }
  for (const [id, g] of Object.entries(state.groups)) if (Date.parse(g.lastSeen) < cutoff) delete state.groups[id];
  stats.pruned = pruned;
  stats.groupsTotal = Object.keys(state.groups).length;
  stats.itemsTotal = Object.keys(state.items).length;
  stats.newGroupsThisRun = grouper.groups.size - before;
  return { state, stats };
}
