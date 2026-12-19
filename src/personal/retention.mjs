// P2. What each permission means for what Personal may keep, and what happens when a permission is withdrawn or expires.
// The store here is a small, plain, in-memory model of the artefact classes (the real writers arrive with P3 and must go through
// `guardPersist`). No runtime, no files: this defines and tests the rules.
//
//   artefact                                  needs (effective purposes)
//   in-memory processing of the item          read-display (+ transient for categorise/group/analyse)
//   stored headline, link, search-index terms read-display + store
//   stored excerpt                            read-display + store + excerpt
//   fingerprint, group, category, derived     read-display + store + transient + the purpose that produced it (group / categorise / analyse)
//   cached snapshot, news-state file          read-display + store, and only for the items whose source has them
//   bookmark                                  the URL and the user's own note and tags are the user's, and are kept; the publisher's wording
//                                             is kept only where read-display + store are effective
//   item provenance (org, orgFrom)            only for a source whose item restrictions are policy-required, and only the minimum needed to decide
//                                             the item again (item-level.mjs); missing there means the item cannot be kept
import { featureStatus, viewItem, retentionDays, excerptLimit, isRealDate, clip, PermissionRefused } from './permissions.mjs';
import { needsItemPolicy } from './item-restrictions.mjs';
import { provenanceProblem, provenanceOf, narrowStored, hasProvenance } from './item-level.mjs';

export const RETENTION_RULES = Object.freeze({
  'in-memory-processing': ['read-display'],
  'stored-headline-and-link': ['read-display', 'store'],
  'search-index-terms': ['read-display', 'store'],
  'stored-excerpt': ['read-display', 'store', 'excerpt'],
  'stored-fingerprint-or-group': ['read-display', 'store', 'transient', 'group'],
  'stored-category': ['read-display', 'store', 'transient', 'categorise'],
  'stored-analysis': ['read-display', 'store', 'transient', 'analyse'],
  'cached-snapshot-or-news-state': ['read-display', 'store'],
  'bookmark-url-and-user-metadata': [],
  'bookmark-publisher-wording': ['read-display', 'store'],
});
const KINDS = Object.freeze(['item', 'snapshot', 'search-index', 'news-state']);
const FIELDS = ['id', 'source', 'url', 'headline', 'excerpt', 'fingerprint', 'category', 'derived', 'group', 'publishedAt', 'storedAt', 'expiresAt', 'org', 'orgFrom'];

export const emptyStore = () => ({ items: [], searchIndex: [], snapshots: [], newsState: { itemIds: [] }, bookmarks: [], groups: [] });
const ok = (source, feature, opts) => !!source && featureStatus(source, feature, opts).available;
const need = (opts) => { if (!opts || !isRealDate(opts.asOf)) throw new PermissionRefused('as-of-date-required'); return opts.asOf; };
export const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
// The retention clock starts at the EARLIER of the first date the item was stored and its publication date, so receiving the same article
// again never restarts it, and an old article that is still in a feed does not get a fresh period each time it reappears.
export function retentionBasis(rec) {
  const pub = typeof rec.publishedAt === 'string' ? rec.publishedAt.slice(0, 10) : null;
  return pub && isRealDate(pub) && pub < rec.storedAt ? pub : rec.storedAt;
}
export const hostOk = (source, url) => { const hosts = source.scope && source.scope.linkHosts; if (!hosts) return true; try { return hosts.includes(new URL(url).hostname); } catch { return false; } };

// Every problem with one stored item record against its source's permissions on opts.asOf. An empty list means it may be kept.
export function recordProblems(rec, source, opts) {
  const asOf = need(opts), P = [];
  if (!rec || typeof rec !== 'object') return ['not-a-record'];
  for (const k of Object.keys(rec)) if (!FIELDS.includes(k)) P.push(`unknown-field:${k}`);
  if (!source || source.id !== rec.source) return [...P, 'unknown-or-mismatched-source'];
  if (!ok(source, 'local-retention', opts)) return [...P, 'storage-not-effective'];
  if (!hostOk(source, rec.url)) P.push('link-outside-the-source-scope');
  const pp = provenanceProblem(rec, source); if (pp) P.push(pp);
  if (rec.excerpt != null) { if (!ok(source, 'show-excerpts', opts)) P.push('excerpt-not-permitted'); else if (rec.excerpt.length > excerptLimit(source)) P.push('excerpt-over-limit'); }
  if ((rec.fingerprint != null || rec.group != null) && !ok(source, 'group', opts)) P.push('group-data-not-permitted');
  if (rec.category != null && !ok(source, 'categorise', opts)) P.push('category-not-permitted');
  if (rec.derived != null && !ok(source, 'analyse', opts)) P.push('analysis-not-permitted');
  if (!isRealDate(rec.storedAt) || !isRealDate(rec.expiresAt)) P.push('retention-dates-missing');
  else {
    if (rec.storedAt > asOf) P.push('stored-in-the-future');
    if (rec.expiresAt > addDays(retentionBasis(rec), retentionDays(source))) P.push('beyond-the-retention-limit');
    if (asOf > rec.expiresAt) P.push('past-retention');
  }
  return P;
}

// The one gate every persistent writer calls. It checks the payload itself, field by field, not just that the source may store something.
// kind: item | snapshot | search-index | news-state. Anything else is refused.
export function guardPersist(kind, payload, sourcesById, opts, store = null) {
  if (!KINDS.includes(kind)) throw new PermissionRefused('unknown-artefact-kind', String(kind));
  need(opts);
  const bad = [];
  if (kind === 'item' || kind === 'snapshot') {
    for (const r of payload) { const pr = recordProblems(r, sourcesById[r && r.source], opts); if (pr.length) bad.push(`${r && r.id}: ${pr.join(', ')}`); }
  } else if (kind === 'search-index') {
    for (const e of payload) {
      const rec = store && store.items.find(i => i.id === e.id);
      if (!rec || rec.source !== e.source || recordProblems(rec, sourcesById[rec.source], opts).length) { bad.push(`${e && e.id}: no storable item behind this entry`); continue; }
      const allowed = new Set((rec.headline || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
      if (!Array.isArray(e.terms) || e.terms.some(t => !allowed.has(t))) bad.push(`${e.id}: terms beyond the stored headline`);
    }
  } else {
    for (const id of payload.itemIds || []) { const rec = store && store.items.find(i => i.id === id); if (!rec || recordProblems(rec, sourcesById[rec.source], opts).length) bad.push(`${id}: not a storable item`); }
  }
  if (bad.length) throw new PermissionRefused('not-permitted-for-persistent-storage', `${kind}: ${bad.join('; ')}`);
}

// Put an item in the store as far as its source's permissions allow. A transient-only source is kept nowhere.
// For a source whose item restrictions are policy-required the caller passes the item's own decision (`decision`, an allowing decideItem result): the
// item is kept only as far as its narrowed rights allow, and carries the minimum provenance needed to decide it again. Without one, it is not kept.
export function admit(store, item, source, opts, decision = null) {
  const asOf = need(opts);
  const v = viewItem(item, source, opts);
  if (!v.retainable) return { stored: false, reason: 'transient-only' };
  const policed = needsItemPolicy(source);
  if (policed && !(decision && decision.decision === 'allow' && decision.rights && Array.isArray(decision.org) && decision.org.length && decision.orgFrom)) return { stored: false, reason: 'item-decision-required' };
  const prior = store.items.find(i => i.id === item.id);
  const rec = { id: item.id, source: source.id, url: v.url, headline: v.headline, excerpt: v.excerpt, fingerprint: null, category: null, derived: null, group: null,
    publishedAt: item.publishedAt || null, storedAt: prior && isRealDate(prior.storedAt) && prior.storedAt <= asOf ? prior.storedAt : asOf, expiresAt: null };
  rec.expiresAt = addDays(retentionBasis(rec), retentionDays(source));
  if (rec.expiresAt < asOf) return { stored: false, reason: 'past-retention' };
  if (v.groupText && item.fingerprint) rec.fingerprint = item.fingerprint;
  if (v.categoryText && item.category) rec.category = item.category;
  if (v.analysisText && item.derived) rec.derived = item.derived;
  if (policed) {
    const n = narrowStored(rec, decision.rights); if (n.drop) return { stored: false, reason: n.drop };
    Object.assign(rec, n.rec, provenanceOf(decision));
  }
  guardPersist('item', [rec], { [source.id]: source }, opts);
  store.items = store.items.filter(i => i.id !== rec.id).concat(rec);
  store.searchIndex = store.searchIndex.filter(i => i.id !== rec.id).concat({ id: rec.id, source: rec.source, terms: (rec.headline || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean) });
  return { stored: true, kept: Object.entries(rec).filter(([k, x]) => x !== null && !['id', 'source', 'publishedAt', 'storedAt', 'expiresAt', 'org', 'orgFrom'].includes(k)).map(([k]) => k) };
}

export function writeSnapshot(store, sourcesById, opts, at) {
  guardPersist('snapshot', store.items, sourcesById, opts);
  guardPersist('search-index', store.searchIndex, sourcesById, opts, store);
  const ids = store.items.map(i => i.id); guardPersist('news-state', { itemIds: ids }, sourcesById, opts, store);
  store.snapshots.push({ at, itemIds: ids }); store.newsState = { itemIds: ids }; return store.snapshots.at(-1);
}

// A group (derived data) may combine items only where EVERY contributing source permits grouping.
export function addGroup(store, id, memberIds, sourcesById, opts) {
  const members = memberIds.map(m => store.items.find(i => i.id === m));
  if (members.length < 2 || members.some(m => !m)) throw new PermissionRefused('group-needs-two-stored-items');
  const refused = [...new Set(members.map(m => m.source))].filter(sid => !ok(sourcesById[sid], 'group', opts));
  if (refused.length) throw new PermissionRefused('group-not-permitted-for-every-contributing-source', refused.join(', '));
  store.groups = store.groups.filter(g => g.id !== id).concat({ id, members: [...memberIds] });
  for (const m of members) m.group = id;
}

// A bookmark keeps the URL and the person's own note and tags. Publisher wording is kept only while it may be stored. The source comes from the
// item's own provenance; a caller-supplied claim that disagrees, or a URL outside the source's declared hosts, is refused.
export function bookmark(store, item, sourcesById, { note = '', tags = [], claimedSource, groupId = null } = {}, opts) {
  const asOf = need(opts);
  const source = sourcesById[item && item.source];
  if (!source) throw new PermissionRefused('bookmark-source-unknown');
  if (claimedSource !== undefined && claimedSource !== item.source) throw new PermissionRefused('bookmark-source-inconsistent', `${claimedSource} vs ${item.source}`);
  let host; try { host = new URL(item.url).hostname; } catch { throw new PermissionRefused('bookmark-url-invalid'); }
  const hosts = source.scope && source.scope.linkHosts;
  if (hosts && !hosts.includes(host)) throw new PermissionRefused('bookmark-url-outside-the-source', host);
  // For a policy-required source the bookmark's wording follows the item's own decision, so it carries the same minimum provenance; without it the wording is not kept (the link and the note are the person's).
  const policed = needsItemPolicy(source), keep = ok(source, 'local-retention', opts) && ok(source, 'read-headlines', opts) && (!policed || hasProvenance(item));
  const b = { itemId: item.id || null, groupId, url: item.url, source: source.id, note, tags, headline: keep ? item.title : null, wordingExpiresAt: keep ? addDays(asOf, retentionDays(source)) : null };
  if (policed && keep) { b.org = [...item.org]; b.orgFrom = item.orgFrom; }
  const prev = store.bookmarks.find(x => x.url === b.url); if (prev && typeof prev.label === 'string' && prev.label) b.label = prev.label;   // the person's own label survives saving again
  store.bookmarks = store.bookmarks.filter(x => x.url !== b.url).concat(b); return b;
}

// Re-assess everything held against the permissions as they stand on opts.asOf, and remove what is no longer allowed.
// Withdrawal, expiry and the retention period all come through here. This is an in-memory model: it shows which references go; it is not
// evidence that any file, index or cached page has been deleted from disk (P3 does that, and tests it).
export function sweep(store, sourcesById, opts) {
  const asOf = need(opts);
  const rep = { removedItems: 0, removedPastRetention: 0, removedExcerpts: 0, removedDerived: 0, removedGroups: 0, removedIndexEntries: 0, strippedBookmarkWording: 0, prunedSnapshotRefs: 0, bySource: {} };
  const bump = (s, k) => { rep.bySource[s] = rep.bySource[s] || {}; rep.bySource[s][k] = (rep.bySource[s][k] || 0) + 1; };
  const keep = [];
  for (const i of store.items) {
    const s = sourcesById[i.source];
    if (!s || !ok(s, 'local-retention', opts)) { rep.removedItems++; bump(i.source, 'item'); continue; }
    if (!hostOk(s, i.url)) { rep.removedItems++; bump(i.source, 'link-scope'); continue; }
    if (isRealDate(i.storedAt)) { const lim = addDays(retentionBasis(i), retentionDays(s)); if (!isRealDate(i.expiresAt) || i.expiresAt > lim) { i.expiresAt = lim; rep.narrowedRetention = (rep.narrowedRetention || 0) + 1; bump(i.source, 'retention-narrowed'); } }
    if (isRealDate(i.expiresAt) && asOf > i.expiresAt) { rep.removedItems++; rep.removedPastRetention++; bump(i.source, 'past-retention'); continue; }
    if (i.excerpt && !ok(s, 'show-excerpts', opts)) { i.excerpt = null; rep.removedExcerpts++; bump(i.source, 'excerpt'); }
    else if (i.excerpt && i.excerpt.length > excerptLimit(s)) { i.excerpt = clip(i.excerpt, excerptLimit(s)); rep.narrowedExcerpts = (rep.narrowedExcerpts || 0) + 1; bump(i.source, 'excerpt-narrowed'); }
    if ((i.fingerprint || i.group) && !ok(s, 'group', opts)) { i.fingerprint = null; i.group = null; rep.removedDerived++; bump(i.source, 'group-data'); }
    if (i.category && !ok(s, 'categorise', opts)) { i.category = null; rep.removedDerived++; bump(i.source, 'category'); }
    if (i.derived && !ok(s, 'analyse', opts)) { i.derived = null; rep.removedDerived++; bump(i.source, 'analysis'); }
    keep.push(i);
  }
  store.items = keep;
  const byId = new Map(keep.map(i => [i.id, i]));
  // Groups combine several sources: drop each member whose source no longer permits grouping (or whose item is gone) and recompute; fewer than two members dissolves it.
  const groups = [];
  for (const g of store.groups) {
    const members = g.members.filter(m => byId.has(m) && ok(sourcesById[byId.get(m).source], 'group', opts));
    for (const m of g.members) if (!members.includes(m) && byId.has(m)) byId.get(m).group = null;
    if (members.length >= 2) groups.push({ ...g, members }); else { for (const m of members) byId.get(m).group = null; rep.removedGroups++; }
  }
  store.groups = groups;
  const before = store.searchIndex.length; store.searchIndex = store.searchIndex.filter(e => byId.has(e.id)); rep.removedIndexEntries = before - store.searchIndex.length;
  for (const sn of store.snapshots) { const n = sn.itemIds.length; sn.itemIds = sn.itemIds.filter(id => byId.has(id)); rep.prunedSnapshotRefs += n - sn.itemIds.length; }
  store.newsState.itemIds = store.newsState.itemIds.filter(id => byId.has(id));
  for (const b of store.bookmarks) {
    const s = sourcesById[b.source];
    if (b.headline && !(s && ok(s, 'local-retention', opts) && (!b.wordingExpiresAt || asOf <= b.wordingExpiresAt))) { b.headline = null; b.wordingExpiresAt = null; rep.strippedBookmarkWording++; }
  }
  return rep;
}

// Deletion on the person's request: everything for one source, including its groups and index entries. Bookmarks keep the person's own URL and
// notes unless asked.
export function deleteSource(store, sourceId, { includeBookmarks = false } = {}) {
  const gone = new Set(store.items.filter(i => i.source === sourceId).map(i => i.id));
  store.items = store.items.filter(i => i.source !== sourceId);
  store.searchIndex = store.searchIndex.filter(e => e.source !== sourceId);
  for (const sn of store.snapshots) sn.itemIds = sn.itemIds.filter(id => !gone.has(id));
  store.newsState.itemIds = store.newsState.itemIds.filter(id => !gone.has(id));
  const byId = new Map(store.items.map(i => [i.id, i]));
  store.groups = store.groups.map(g => ({ ...g, members: g.members.filter(m => !gone.has(m)) })).filter(g => { const keep = g.members.length >= 2; if (!keep) for (const m of g.members) if (byId.has(m)) byId.get(m).group = null; return keep; });
  if (includeBookmarks) store.bookmarks = store.bookmarks.filter(b => b.source !== sourceId); else for (const b of store.bookmarks) if (b.source === sourceId) { b.headline = null; b.wordingExpiresAt = null; }
  return { removed: gone.size };
}

// A source with the given purposes withdrawn from `date`: a new object, the original is untouched.
export function withdraw(source, purposes, date) {
  if (!isRealDate(date)) throw new PermissionRefused('as-of-date-required');
  const permissions = { ...source.permissions };
  for (const p of purposes) permissions[p] = { ...(permissions[p] || { status: 'pending' }), withdrawnAt: date };
  return { ...source, permissions };
}
