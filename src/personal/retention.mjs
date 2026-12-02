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
import { featureStatus, viewItem, PermissionRefused } from './permissions.mjs';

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

export const emptyStore = () => ({ items: [], searchIndex: [], snapshots: [], newsState: { itemIds: [] }, bookmarks: [] });
const ok = (source, feature, opts) => featureStatus(source, feature, opts).available;

// The one gate every persistent writer (snapshot, search index, news-state file) calls first. A source that may be used only
// transiently, or whose storage is withdrawn or expired, must not reach any of them.
export function guardPersist(kind, itemSources, sourcesById, opts) {
  const refused = [...new Set(itemSources)].filter(id => !sourcesById[id] || !ok(sourcesById[id], 'local-retention', opts));
  if (refused.length) throw new PermissionRefused('not-permitted-for-persistent-storage', `${kind}: ${refused.join(', ')}`);
}

// Put an item in the store as far as its source's permissions allow. Returns what was kept; a transient-only source is kept nowhere.
export function admit(store, item, source, opts) {
  const v = viewItem(item, source, opts);
  if (!v.retainable) return { stored: false, reason: 'transient-only' };
  const rec = { id: item.id, source: source.id, url: v.url, headline: v.headline, excerpt: v.excerpt, fingerprint: null, category: null, derived: null, group: null, publishedAt: item.publishedAt || null };
  if (v.groupText && item.fingerprint) { rec.fingerprint = item.fingerprint; rec.group = item.group || null; }
  if (v.categoryText && item.category) rec.category = item.category;
  if (v.analysisText && item.derived) rec.derived = item.derived;
  store.items = store.items.filter(i => i.id !== rec.id).concat(rec);
  store.searchIndex = store.searchIndex.filter(i => i.id !== rec.id).concat({ id: rec.id, source: rec.source, terms: (rec.headline || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean) });
  return { stored: true, kept: Object.entries(rec).filter(([k, x]) => x !== null && !['id', 'source', 'publishedAt'].includes(k)).map(([k]) => k) };
}

export function writeSnapshot(store, sourcesById, opts, at) {
  const ids = store.items.map(i => i.id); guardPersist('snapshot', store.items.map(i => i.source), sourcesById, opts);
  store.snapshots.push({ at, itemIds: ids }); store.newsState = { itemIds: ids }; return store.snapshots.at(-1);
}

// A bookmark keeps the URL and the person's own note and tags whatever the permissions; publisher wording only where it may be stored.
export function bookmark(store, item, source, { note = '', tags = [] } = {}, opts) {
  const keepWording = source && ok(source, 'local-retention', opts);
  const b = { url: item.url, source: item.source || (source && source.id) || null, note, tags, headline: keepWording ? item.title : null };
  store.bookmarks = store.bookmarks.filter(x => x.url !== b.url).concat(b); return b;
}

// Re-assess everything held against the permissions as they stand on opts.asOf, and remove what is no longer allowed.
// Withdrawal and expiry both come through here: text, indexes, derived data, snapshot and news-state references and bookmark wording.
export function sweep(store, sourcesById, opts) {
  const rep = { removedItems: 0, removedExcerpts: 0, removedDerived: 0, removedIndexEntries: 0, strippedBookmarkWording: 0, prunedSnapshotRefs: 0, bySource: {} };
  const bump = (s, k) => { rep.bySource[s] = rep.bySource[s] || {}; rep.bySource[s][k] = (rep.bySource[s][k] || 0) + 1; };
  const keep = [];
  for (const i of store.items) {
    const s = sourcesById[i.source];
    if (!s || !ok(s, 'local-retention', opts)) { rep.removedItems++; bump(i.source, 'item'); continue; }
    if (i.excerpt && !ok(s, 'show-excerpts', opts)) { i.excerpt = null; rep.removedExcerpts++; bump(i.source, 'excerpt'); }
    if ((i.fingerprint || i.group) && !ok(s, 'group', opts)) { i.fingerprint = null; i.group = null; rep.removedDerived++; bump(i.source, 'group-data'); }
    if (i.category && !ok(s, 'categorise', opts)) { i.category = null; rep.removedDerived++; bump(i.source, 'category'); }
    if (i.derived && !ok(s, 'analyse', opts)) { i.derived = null; rep.removedDerived++; bump(i.source, 'analysis'); }
    keep.push(i);
  }
  store.items = keep;
  const live = new Set(keep.map(i => i.id));
  const before = store.searchIndex.length; store.searchIndex = store.searchIndex.filter(e => live.has(e.id)); rep.removedIndexEntries = before - store.searchIndex.length;
  for (const sn of store.snapshots) { const n = sn.itemIds.length; sn.itemIds = sn.itemIds.filter(id => live.has(id)); rep.prunedSnapshotRefs += n - sn.itemIds.length; }
  store.newsState.itemIds = store.newsState.itemIds.filter(id => live.has(id));
  for (const b of store.bookmarks) { const s = sourcesById[b.source]; if (b.headline && !(s && ok(s, 'local-retention', opts))) { b.headline = null; rep.strippedBookmarkWording++; } }
  return rep;
}

// Deletion on the person's request: everything for one source. Bookmarks keep the person's own URL and notes unless asked.
export function deleteSource(store, sourceId, { includeBookmarks = false } = {}) {
  const gone = new Set(store.items.filter(i => i.source === sourceId).map(i => i.id));
  store.items = store.items.filter(i => i.source !== sourceId);
  store.searchIndex = store.searchIndex.filter(e => e.source !== sourceId);
  for (const sn of store.snapshots) sn.itemIds = sn.itemIds.filter(id => !gone.has(id));
  store.newsState.itemIds = store.newsState.itemIds.filter(id => !gone.has(id));
  if (includeBookmarks) store.bookmarks = store.bookmarks.filter(b => b.source !== sourceId); else for (const b of store.bookmarks) if (b.source === sourceId) b.headline = null;
  return { removed: gone.size };
}

// A source with the given purposes withdrawn from `date`: a new object, the original is untouched.
export function withdraw(source, purposes, date) {
  const permissions = { ...source.permissions };
  for (const p of purposes) permissions[p] = { ...(permissions[p] || { status: 'pending' }), withdrawnAt: date };
  return { ...source, permissions };
}
