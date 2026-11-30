// RESEARCH ONLY. An experimental copy of the collection loop that can run
// either grouper, so the benchmark can compare them on the same footing.
//
// It exists instead of a hook in production collect(): production has no
// grouping option, no injected grouper, no environment switch and no import of
// anything under research/. The dependency points one way only: this file
// reuses production's own parser, normaliser, rights and SimHash grouper, and
// the conformance test (test/harness.test.mjs) proves that engine 'simhash-1'
// here forms exactly the groups production collect() forms.
//
// engine 'simhash-1'  production's Grouper, one report at a time
// engine 'group-2'    the experimental Grouper2, a run's new reports as a batch
import { parseFeed } from '../../../src/ingest/feed.mjs';
import { normaliseItem } from '../../../src/ingest/normalise.mjs';
import { Grouper, WINDOW_MS } from '../../../src/ingest/group.mjs';
import { emptyState, RETENTION_DAYS } from '../../../src/ingest/collect.mjs';
import { Grouper2, GROUP_RULES, PARAMS } from './group2.mjs';
import { applyRightsWithSummary } from './summary-scope.mjs';

export { emptyState };
export const ENGINES = Object.freeze(['simhash-1', GROUP_RULES]);

// Research stored record. gr marks a report its source allowed to be grouped by
// text; gs holds hashed word keys of a summary whose grouping use was evidenced
// (never the text). Proposed fields, not in the production state format.
function compact(item, groupId, { sh = null, gs = null } = {}) {
  const rec = { id: item.id, sourceId: item.sourceId, url: item.url, publishedAt: item.publishedAt, groupId, ownerGroup: item.ownerGroup };
  if (item.display.headline || item.groupText) rec.title = item.title;
  if (item.display.excerpt) rec.excerpt = item.display.excerpt;
  if (item.categories && item.categories.length) rec.cats = item.categories;
  if (item.groupText) rec.gr = 1;
  if (sh !== null && sh !== undefined) rec.sh = sh.toString(16);
  if (gs && gs.length) rec.gs = gs;
  return rec;
}

async function pool(list, n, fn) {
  const out = new Array(list.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k]); } }));
  return out;
}

export async function collectExperimental({ register, state, fetchSource, now = Date.now(), concurrency = 8, retentionDays = RETENTION_DAYS, engine = GROUP_RULES, groupParams = PARAMS }) {
  if (!ENGINES.includes(engine)) throw new Error(`unknown grouping engine ${engine}`);
  const v2 = engine === GROUP_RULES;
  const stats = { feeds: 0, ok: 0, notModified: 0, blocked: 0, failed: 0, parsed: 0, newItems: 0, duplicates: 0, stale: 0, quarantined: 0, groupsCreated: 0, joinedExisting: 0, comparisons: 0 };
  const oldest = now - retentionDays * 86400_000;
  const sources = register.sources.filter(s => s.rights.fetch.status === 'confirmed');

  let highest = 0;
  for (const id in state.groups) { const n = Number(id.slice(1)); if (Number.isFinite(n) && n > highest) highest = n; }
  const nextId = Math.max(state.nextGroupId || 1, highest + 1);
  const grouper = v2 ? new Grouper2({ nextId, params: groupParams }) : new Grouper({ nextId });
  const seedWindow = v2 ? (groupParams.windowHours + groupParams.seedExtraHours) * 3_600_000 : WINDOW_MS;
  const bySource = new Map(register.sources.map(s => [s.id, s]));
  const recent = Object.values(state.items).filter(it => now - Date.parse(it.publishedAt) <= seedWindow).sort((a, b) => a.publishedAt < b.publishedAt ? -1 : a.publishedAt > b.publishedAt ? 1 : a.id < b.id ? -1 : 1);
  // A stored report is grouped by its text only if it was groupable when stored
  // (gr, or a legacy SimHash) and its source still has a confirmed group right.
  for (const it of recent) {
    if (v2) { const src = bySource.get(it.sourceId); grouper.seed(it, it.groupId, { groupable: (it.gr === 1 || !!it.sh) && !!src && src.rights.group.status === 'confirmed' }); }
    else grouper.seed(it, it.groupId);
  }
  const before = grouper.groups.size;
  const prevRules = state.groupRules || (Object.keys(state.items).length ? 'simhash-1' : null);
  const batch = [], batchIds = new Set();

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
      try { n = normaliseItem(raw, s, now); } catch { n = { quarantine: 'item-error' }; }
      if (n.quarantine) { stats.quarantined++; state.quarantine[n.quarantine] = (state.quarantine[n.quarantine] || 0) + 1; continue; }
      if (Date.parse(n.item.publishedAt) < oldest) { stats.stale++; continue; }
      if (state.items[n.item.id] || batchIds.has(n.item.id)) { stats.duplicates++; continue; }
      batchIds.add(n.item.id);
      batch.push(applyRightsWithSummary(n.item, s));
    }
  }

  // group-2 groups the run's new reports together, in publication order;
  // SimHash groups them one by one in collection order, as production does.
  const existing = new Set(grouper.groups.keys());
  if (v2) {
    const res = grouper.addBatch(batch);
    for (const item of batch) {
      const { gid, gs } = res.get(item.id);
      if (existing.has(gid)) stats.joinedExisting++; else { stats.groupsCreated++; existing.add(gid); }
      state.items[item.id] = compact(item, gid, { gs }); stats.newItems++;
    }
  } else {
    for (const item of batch) {
      const gid = grouper.add(item);
      if (existing.has(gid)) stats.joinedExisting++; else { stats.groupsCreated++; existing.add(gid); }
      state.items[item.id] = compact(item, gid, { sh: grouper.lastHash }); stats.newItems++;
    }
  }
  stats.comparisons = grouper.comparisons;
  state.nextGroupId = grouper.next;
  state.groupRules = engine;
  if (prevRules && prevRules !== engine) { state.groupRulesPrevious = prevRules; state.groupRulesChangedAt = new Date(now).toISOString(); }

  // Prune, then recount every group from its retained reports (as production does).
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
  for (const [id, s] of summary) state.groups[id] = { id, firstSeen: s.firstSeen, lastSeen: s.lastSeen, itemCount: s.itemCount, publishers: s.owners.size };
  stats.pruned = pruned;
  stats.groupsTotal = Object.keys(state.groups).length;
  stats.itemsTotal = Object.keys(state.items).length;
  stats.newGroupsThisRun = grouper.groups.size - before;
  return { state, stats };
}
