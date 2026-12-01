// Shared attribution rules (M2A step A1). The one authoritative place that says
// what "a distinct publisher" means when Observable counts or credits reports.
//
// Rules:
//  1. A publisher is a PUBLISHING ORGANISATION, identified only by the register's
//     `ownerGroup`. Several feeds, sections or articles from one organisation
//     are one publisher.
//  2. Ownership is never inferred. A shared homepage domain, a similar name or a
//     shared feed host does NOT merge two ownerGroups. `sharedHomepageAudit`
//     only REPORTS such cases so that a person can look for evidence and, if the
//     evidence supports it, change the register.
//  3. A source with no ownerGroup, or an unknown source id, is an error, not a
//     guess. Nothing here falls back to the source id or a domain.
//  4. A count of distinct organisations says nothing about independence of
//     evidence, common upstream sources, syndication or accuracy.
//
// A1 adds this module only. The site and the pipeline do not call it yet, so no
// public count changes in this step.
export const OWNER_RULE_VERSION = 'owner-1';

export function ownerOf(source) {
  const o = source && typeof source.ownerGroup === 'string' ? source.ownerGroup.trim() : '';
  if (!o) throw new TypeError(`source ${source && source.id} has no ownerGroup`);
  return o;
}

// items: [{ src (or sourceId), id? }]; sourceOf: id -> register source (a Map or a function).
const lookup = sourceOf => typeof sourceOf === 'function' ? sourceOf : id => sourceOf.get(id);
const srcId = it => it.src ?? it.sourceId;

// Map owner -> { owner, sourceIds, itemIds, items }.
// DETERMINISM: the Map iterates in sorted owner order and `sourceIds` are sorted, so the owner list and the
// counts never depend on the order the items arrive in. `itemIds` keep INPUT order: they are not sorted here,
// and a caller that shows articles must apply its own documented ordering (A2 does, by time then id).
export function byOwner(items, sourceOf) {
  const get = lookup(sourceOf), acc = new Map();
  for (const it of items) {
    const s = get(srcId(it));
    if (!s) throw new TypeError(`unknown source ${srcId(it)}`);
    const o = ownerOf(s);
    let e = acc.get(o);
    if (!e) acc.set(o, e = { owner: o, sourceIds: new Set(), itemIds: [], items: 0 });
    e.sourceIds.add(s.id); e.items++;
    if (it.id !== undefined) e.itemIds.push(it.id);
  }
  return new Map([...acc.keys()].sort().map(k => { const e = acc.get(k); return [k, { ...e, sourceIds: [...e.sourceIds].sort() }]; }));
}

export const countOwners = (items, sourceOf) => byOwner(items, sourceOf).size;

export function countIndependentOwners(items, sourceOf) {
  const get = lookup(sourceOf), owners = new Set();
  for (const it of items) {
    const s = get(srcId(it));
    if (!s) throw new TypeError(`unknown source ${srcId(it)}`);   // same contract as byOwner: never skip silently
    const o = ownerOf(s);
    if (s.sourceType === 'independent-news') owners.add(o);
  }
  return owners.size;
}

// The number the interface should call "publishers": distinct organisations.
// `feeds` is the number of distinct register sources, kept only so a caller can
// show the difference; it is not a publisher count.
export function describeAttribution(items, sourceOf) {
  const owners = byOwner(items, sourceOf);
  return {
    publishers: owners.size,
    feeds: new Set(items.map(srcId)).size,
    independent: countIndependentOwners(items, sourceOf),
    owners: [...owners.keys()],
    byOwner: owners,
  };
}

// Reader-facing grouping of a story's articles by publisher (A2). ORDER, fixed and documented:
//   * publishers: by the time of that publisher's earliest article, then by owner id;
//   * articles inside a publisher: by time, then by item id;
// so the same inputs give the same page whatever order the items arrive in, and the reader sees who reported
// first. `label` is the publisher's display name: the source's own name when the publisher has one feed,
// otherwise the feed names joined with "and" (display only: it never decides ownership).
export function ownerRows(items, sourceOf) {
  const get = lookup(sourceOf);
  const rows = new Map();
  for (const it of items) {
    const s = get(srcId(it));
    if (!s) throw new TypeError(`unknown source ${srcId(it)}`);
    const o = ownerOf(s);
    let r = rows.get(o);
    if (!r) rows.set(o, r = { owner: o, sources: new Map(), items: [] });
    r.sources.set(s.id, s.name || s.id);
    r.items.push(it);
  }
  const at = it => it.at ?? it.publishedAt ?? '';
  const cmp = (a, b) => (at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : (a.id ?? '') < (b.id ?? '') ? -1 : (a.id ?? '') > (b.id ?? '') ? 1 : 0);
  const out = [...rows.values()].map(r => {
    const names = [...r.sources.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(e => e[1]);
    r.items.sort(cmp);
    return { owner: r.owner, sourceIds: [...r.sources.keys()].sort(), label: names.length === 1 ? names[0] : names.length === 2 ? `${names[0]} and ${names[1]}` : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`, single: names.length === 1 ? names[0] : null, itemIds: r.items.map(i => i.id), first: at(r.items[0]) };
  });
  return out.sort((a, b) => (a.first < b.first ? -1 : a.first > b.first ? 1 : a.owner < b.owner ? -1 : 1));
}

const hostOf = url => { try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; } };

// Reports register sources whose homepages share a host but whose ownerGroups
// differ. It never merges anything and never proposes a merge: sharing a host
// is a reason to look for evidence (for example a parent organisation's statement),
// not evidence of common ownership, and it does not make separately owned
// organisations on one host (a platform, a university site) illegitimate.
export function sharedHomepageAudit(sources) {
  const byHost = new Map();
  for (const s of sources) {
    const h = hostOf(s.homepage);
    if (!h) continue;
    const e = byHost.get(h) || new Map();
    const o = ownerOf(s);
    e.set(o, [...(e.get(o) || []), s.id]);
    byHost.set(h, e);
  }
  return [...byHost.entries()].filter(([, e]) => e.size > 1).map(([host, e]) => ({ host, owners: [...e.keys()].sort(), sourceIds: [...e.values()].flat().sort() }))
    .sort((a, b) => a.host < b.host ? -1 : 1);
}

// Findings that no one has looked at yet. A review record documents that a person checked the evidence for a
// host and what they concluded; it NEVER changes a count, because ownership is only ever the register's
// ownerGroup. If a review concludes the organisations are one, the fix is a register change that cites it.
// reviews: [{ host, owners: [..], reviewedAt: 'YYYY-MM-DD', conclusion: 'separately-owned' | 'common-ownership-register-change-needed', evidence }]
export function unreviewedSharedHosts(sources, reviews = []) {
  const key = (h, o) => `${h}|${[...o].sort().join(',')}`;
  const done = new Set(reviews.filter(r => r && r.host && Array.isArray(r.owners) && r.reviewedAt && r.conclusion && r.evidence).map(r => key(r.host, r.owners)));
  return sharedHomepageAudit(sources).filter(f => !done.has(key(f.host, f.owners)));
}
