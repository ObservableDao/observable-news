// The reviewed library and its deterministic attachments (architecture,
// "Educational layer, selected automatically from reviewed content only").
// Only reviewed items within their review date are used; if nothing matches,
// nothing is attached.
import { phraseIn } from './taxonomy.mjs';
import { stableHash } from './rank.mjs';

export function usableLibrary(library, now) {
  const day = new Date(now).toISOString().slice(0, 10);
  return library.items.filter(x => x.reviewedAt && x.reviewedAt <= day && (!x.nextReviewAt || x.nextReviewAt >= day));
}

// Definitions whose term or alias appears as a whole phrase in the displayed text: up to 2.
export function definitionsFor(text, lib) {
  return lib.filter(x => x.kind === 'definition' && [x.term, ...(x.aliases || [])].some(t => phraseIn(text, t))).slice(0, 2).map(x => x.id);
}
// One background explainer per item, by topic-tag match.
export function backgroundFor(tags, lib, exclude = new Set()) {
  const hit = lib.filter(x => x.kind === 'explainer' && !exclude.has(x.id) && x.tags.some(t => tags.includes(t)))
    .sort((a, b) => b.tags.filter(t => tags.includes(t)).length - a.tags.filter(t => tags.includes(t)).length || a.id.localeCompare(b.id))[0];
  return hit ? hit.id : null;
}
// Historical context: one per section, by tag match.
export function contextFor(tags, lib) {
  const hit = lib.filter(x => x.kind === 'history' && x.tags.some(t => tags.includes(t))).sort((a, b) => a.id.localeCompare(b.id))[0];
  return hit ? hit.id : null;
}
// One Thing Worth Understanding: highest tag overlap with the edition's top three items,
// excluding items featured in the last 30 days; ties broken by a stable hash.
export function oneThing(topTags, lib, recentlyFeatured, date) {
  const cands = lib.filter(x => (x.kind === 'explainer' || x.kind === 'history') && x.standalone !== false && !recentlyFeatured.has(x.id))
    .map(x => ({ x, n: x.tags.filter(t => topTags.includes(t)).length })).filter(c => c.n > 0)
    .sort((a, b) => (b.n - a.n) || (stableHash(`${date}:${a.x.id}`) - stableHash(`${date}:${b.x.id}`)));
  return cands.length ? cands[0].x.id : null;
}
