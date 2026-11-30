// Grouping accuracy metrics (M2 PR 1). Pure functions: labelled items plus a
// predicted group per item in, numbers out. Definitions: docs/GROUPING-BENCHMARK.md.
//   items: [{ id, event, family, owner, split, maxOverlap }]
//   groupOf: Map(itemId -> predicted group id)
// A subset (for example the held-out test half) is scored against the whole
// prediction: an item in the subset that was merged with any other item, in or
// out of the subset, is judged on its full predicted group.

const pairs = n => n * (n - 1) / 2;
const round = x => Math.round(x * 10000) / 10000;
const ratio = (a, b) => (b ? round(a / b) : null);

export function overlapBand(x) {
  if (x === null || x === undefined) return null;
  return x < 0.1 ? 'heavy (<0.1)' : x < 0.2 ? 'strong (0.1-0.2)' : x < 0.4 ? 'moderate (0.2-0.4)' : 'light (0.4+)';
}
export const sizeBand = n => (n === 2 ? '2' : n <= 5 ? '3-5' : n <= 9 ? '6-9' : '10+');

export function scoreGrouping(items, groupOf, { subset = () => true } = {}) {
  for (const it of items) if (!groupOf.has(it.id)) throw new Error(`no predicted group for ${it.id}`);
  const clusters = new Map(), events = new Map();
  for (const it of items) {
    const g = groupOf.get(it.id);
    (clusters.get(g) || clusters.set(g, []).get(g)).push(it);
    (events.get(it.event) || events.set(it.event, []).get(it.event)).push(it);
  }
  const inSub = items.filter(subset);
  const subIds = new Set(inSub.map(i => i.id));

  // B-cubed precision and recall, averaged over items in the subset.
  let bp = 0, br = 0;
  for (const it of inSub) {
    const c = clusters.get(groupOf.get(it.id)), e = events.get(it.event);
    const same = c.filter(o => o.event === it.event).length;
    bp += same / c.length; br += same / e.length;
  }
  const bP = inSub.length ? bp / inSub.length : null, bR = inSub.length ? br / inSub.length : null;

  // Pairwise: pairs with at least one item in the subset.
  let tp = 0, fp = 0, fn = 0, hardFp = 0, hardTotal = 0;
  const all = items;
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i], b = all[j];
    if (!subIds.has(a.id) && !subIds.has(b.id)) continue;
    const sameEvent = a.event === b.event, sameGroup = groupOf.get(a.id) === groupOf.get(b.id);
    const hard = !sameEvent && a.family && a.family === b.family;
    if (hard) hardTotal++;
    if (sameEvent && sameGroup) tp++;
    else if (!sameEvent && sameGroup) { fp++; if (hard) hardFp++; }
    else if (sameEvent && !sameGroup) fn++;
  }

  // Groups touching the subset.
  const touched = [...clusters.values()].filter(c => c.some(it => subIds.has(it.id)));
  const owners = c => new Set(c.map(i => i.owner)).size;
  const impure = c => new Set(c.map(i => i.event)).size > 1;
  const pages = touched.filter(c => owners(c) >= 2);
  // Owner counts inflated by items from another event: the group shows more
  // organisations than its largest single event contributes.
  const dominantOwners = c => {
    const byEv = new Map(); for (const it of c) (byEv.get(it.event) || byEv.set(it.event, new Set()).get(it.event)).add(it.owner);
    return Math.max(...[...byEv.values()].map(s => s.size));
  };

  // Events in the subset (an event lies wholly in one split).
  const subEvents = [...events.values()].filter(e => subIds.has(e[0].id));
  const multi = subEvents.filter(e => e.length >= 2);
  const fragments = e => new Set(e.map(i => groupOf.get(i.id))).size;
  const split = multi.filter(e => fragments(e) > 1);
  // Eligible for a story page: reported by two or more independent owners.
  const eligible = subEvents.filter(e => new Set(e.map(i => i.owner)).size >= 2);
  // Found (the success measure): one predicted group holds reports from at
  // least two of the event's owners AND nothing from any other event, so the
  // story page it produces is correct as published.
  const foundPure = e => [...new Set(e.map(i => groupOf.get(i.id)))].some(g => {
    const c = clusters.get(g);
    return c.every(i => i.event === e[0].event) && new Set(c.map(i => i.owner)).size >= 2;
  });
  // Discovered (a broader diagnostic): one predicted group holds reports from at
  // least two of the event's owners, whatever else it contains.
  const discovered = e => [...new Set(e.map(i => groupOf.get(i.id)))].some(g => new Set(e.filter(i => groupOf.get(i.id) === g).map(i => i.owner)).size >= 2);

  // Recall per item: is it grouped with at least one other report of its event?
  const joined = it => events.get(it.event).some(o => o !== it && groupOf.get(o.id) === groupOf.get(it.id));
  const recallBy = (keyOf) => {
    const out = {};
    for (const it of inSub) {
      if (events.get(it.event).length < 2) continue;
      const k = keyOf(it); if (k === null) continue;
      const r = out[k] || (out[k] = { items: 0, joined: 0 });
      r.items++; if (joined(it)) r.joined++;
    }
    for (const r of Object.values(out)) r.recall = ratio(r.joined, r.items);
    return out;
  };

  return {
    items: inSub.length, events: subEvents.length,
    bcubed: { precision: round(bP), recall: round(bR), f1: bP + bR ? round(2 * bP * bR / (bP + bR)) : null },
    pairwise: { tp, fp, fn, precision: ratio(tp, tp + fp), recall: ratio(tp, tp + fn) },
    falseMerges: {
      pairs: fp,
      groups: touched.filter(impure).length, groupsTotal: touched.length,
      pages: pages.filter(impure).length, pagesTotal: pages.length, pageRate: ratio(pages.filter(impure).length, pages.length),
      hardNegativePairs: hardFp, hardNegativePairsTotal: hardTotal,
      inflatedOwnerCounts: pages.filter(c => owners(c) > dominantOwners(c)).length,
    },
    falseSplits: {
      events: split.length, multiReportEvents: multi.length, rate: ratio(split.length, multi.length),
      meanFragments: multi.length ? round(multi.reduce((a, e) => a + fragments(e), 0) / multi.length) : null,
    },
    storyPages: {
      eligibleEvents: eligible.length,
      found: eligible.filter(foundPure).length, recall: ratio(eligible.filter(foundPure).length, eligible.length),
      discovered: eligible.filter(discovered).length, discoveryRecall: ratio(eligible.filter(discovered).length, eligible.length),
    },
    recallByWording: recallBy(it => overlapBand(it.maxOverlap)),
    recallByEventSize: recallBy(it => sizeBand(events.get(it.event).length)),
    recallHeavyByText: recallBy(it => (it.maxOverlap !== null && it.maxOverlap < 0.1 && it.text ? it.text : null)),
  };
}
