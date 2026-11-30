// M2 PR 1: the grouping benchmark. Metric definitions, corpus labelling rules,
// and the recorded SimHash baseline (docs/grouping/baseline.json).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scoreGrouping } from '../src/eval/grouping-metrics.mjs';
import { buildCorpus, describe, publishers, register, START, END } from '../fixtures/grouping/corpus.mjs';
import { benchmark } from '../scripts/bench-grouping.mjs';

const it = (id, event, owner, extra = {}) => ({ id, event, owner, family: null, split: 'test', maxOverlap: 0.5, ...extra });

test('G1 metrics: precision, recall, false merges and splits on a hand-checked case', () => {
  // Event A: 3 reports from 3 owners; event B: 2 reports (same family as A); event C: 1 report.
  const items = [it('a1', 'A', 'o1', { family: 'f' }), it('a2', 'A', 'o2', { family: 'f' }), it('a3', 'A', 'o3', { family: 'f', maxOverlap: 0.05 }),
    it('b1', 'B', 'o4', { family: 'f' }), it('b2', 'B', 'o5', { family: 'f' }), it('c1', 'C', 'o1', { maxOverlap: null })];
  // Prediction: a1+a2+b1 together (one false merge, a hard negative), a3 alone (split), b2 alone, c1 alone.
  const g = new Map([['a1', 'g1'], ['a2', 'g1'], ['b1', 'g1'], ['a3', 'g2'], ['b2', 'g3'], ['c1', 'g4']]);
  const s = scoreGrouping(items, g);
  // B-cubed precision: a1 2/3, a2 2/3, b1 1/3, a3 1, b2 1, c1 1 -> 4.6667/6
  assert.equal(s.bcubed.precision, Math.round(4.6667 / 6 * 10000) / 10000);
  // B-cubed recall: a1 2/3, a2 2/3, a3 1/3, b1 1/2, b2 1/2, c1 1 -> 3.6667/6
  assert.equal(s.bcubed.recall, Math.round(3.6667 / 6 * 10000) / 10000);
  assert.deepEqual([s.pairwise.tp, s.pairwise.fp, s.pairwise.fn], [1, 2, 3]);
  assert.equal(s.falseMerges.hardNegativePairs, 2);
  assert.equal(s.falseMerges.hardNegativePairsTotal, 6);
  assert.deepEqual([s.falseMerges.pages, s.falseMerges.pagesTotal, s.falseMerges.inflatedOwnerCounts], [1, 1, 1]);
  assert.deepEqual([s.falseSplits.events, s.falseSplits.multiReportEvents], [2, 2]);
  // Story pages: A and B are eligible (two or more owners each). A's owners o1 and
  // o2 share g1, but g1 also holds b1 from event B, so A's page would be wrong:
  // discovered, not found. B is neither.
  assert.deepEqual([s.storyPages.eligibleEvents, s.storyPages.found, s.storyPages.discovered], [2, 0, 1]);
  assert.deepEqual([s.storyPages.recall, s.storyPages.discoveryRecall], [0, 0.5]);
  // Remove the stray b1 and A's page is correct: found.
  const clean = scoreGrouping(items, new Map([...g, ['b1', 'g5']]));
  assert.deepEqual([clean.storyPages.found, clean.storyPages.discovered], [1, 1]);
  // A pure group with two reports from one owner is not a page.
  const sameOwner = [it('x1', 'X', 'o1'), it('x2', 'X', 'o1'), it('x3', 'X', 'o2')];
  const so = scoreGrouping(sameOwner, new Map([['x1', 'g'], ['x2', 'g'], ['x3', 'h']]));
  assert.deepEqual([so.storyPages.eligibleEvents, so.storyPages.found], [1, 0]);
  assert.equal(s.recallByWording['heavy (<0.1)'].recall, 0);
  // A perfect prediction scores 1 everywhere and merges nothing.
  const p = scoreGrouping(items, new Map(items.map(x => [x.id, x.event])));
  assert.deepEqual([p.bcubed.precision, p.bcubed.recall, p.pairwise.precision, p.pairwise.recall, p.falseMerges.pairs, p.falseSplits.events, p.storyPages.recall], [1, 1, 1, 1, 0, 0, 1]);
  // A subset is judged on full groups: the test item merged with a dev item is a false merge.
  const mixed = [it('t1', 'T', 'o1'), it('d1', 'D', 'o2', { split: 'dev' })];
  const m = scoreGrouping(mixed, new Map([['t1', 'g'], ['d1', 'g']]), { subset: x => x.split === 'test' });
  assert.deepEqual([m.items, m.falseMerges.pairs, m.bcubed.precision], [1, 1, 0.5]);
});

test('G2 corpus: synthetic, labelled by event, split by event or family, realistic sizes', () => {
  const c = buildCorpus(), d = describe(c);
  assert.equal(c.synthetic, true);
  assert.equal(register.synthetic, true);
  assert.ok(c.items.every(i => /^https:\/\/[a-z-]+\.example\//.test(i.url)), 'links use .example');
  assert.equal(new Set(c.items.map(i => i.url)).size, c.items.length, 'unique links');
  assert.ok(c.items.every(i => i.published >= START && i.published < END));
  // Never split by article: every event, and every family, sits wholly in one half.
  for (const key of ['event', 'family']) {
    const halves = new Map();
    for (const i of c.items) if (i[key]) (halves.get(i[key]) || halves.set(i[key], new Set()).get(i[key])).add(i.split);
    for (const [k, v] of halves) assert.equal(v.size, 1, `${key} ${k} straddles the split`);
  }
  const keys = new Set(c.events.map(e => e.family || e.id)), devKeys = new Set(c.events.filter(e => e.split === 'dev').map(e => e.family || e.id));
  assert.ok(Math.abs(devKeys.size / keys.size - 0.6) < 0.02, 'about 60% of split keys in development');
  // Families are look-alikes: two or more distinct events each.
  const fam = new Map(); for (const e of c.events) if (e.family) fam.set(e.family, (fam.get(e.family) || 0) + 1);
  assert.ok([...fam.values()].every(n => n >= 2));
  assert.ok(d.families >= 25);
  // Realistic distribution: many single- and two-source events, a few very large ones.
  assert.ok(d.eventSizes[1] / d.events >= 0.35, 'single-report events are common');
  assert.ok(d.eventSizes[2] / d.events >= 0.15, 'two-report events are common');
  assert.ok(d.eventSizes['10+'] >= 3, 'some heavily reported breaking stories');
  assert.ok(d.reworded >= 40, 'enough heavily reworded reports to measure');
  assert.equal(d.test.events + d.dev.events, d.events);
  assert.ok(d.test.items >= 120, 'held-out half is large enough to measure');
  // Ownership: owners, not titles, are the unit of independence.
  assert.equal(d.owners, 13);
  const titles = new Map(); for (const p of publishers) titles.set(p.owner, (titles.get(p.owner) || 0) + 1);
  assert.equal([...titles.values()].filter(n => n >= 2).length, 3);
  // Publishers whose feeds carry no summary contribute none.
  for (const i of c.items) if (!publishers.find(p => p.id === i.source).summaries) assert.equal(i.summary, '');
});

test('G3 the SimHash baseline is reproduced exactly from the recorded benchmark', async () => {
  const recorded = JSON.parse(readFileSync(new URL('../docs/grouping/baseline.json', import.meta.url), 'utf8'));
  const r = await benchmark({ grouping: 'simhash-1' });
  assert.deepEqual(r.metrics, recorded.metrics, 'metrics changed: rerun node scripts/bench-grouping.mjs --write and explain the change');
  assert.deepEqual(r.corpus, recorded.corpus);
  assert.deepEqual(r.determinism, recorded.determinism);
  assert.deepEqual(r.integrity, recorded.integrity);
  // With no false merges, every discovered page is also correct: 8 of 80.
  assert.equal(r.metrics.all.storyPages.found, r.metrics.all.storyPages.discovered);
  assert.deepEqual([r.metrics.all.storyPages.found, r.metrics.all.storyPages.eligibleEvents], [8, 80]);
  // What the baseline already guarantees, and must keep guaranteeing:
  assert.equal(r.metrics.all.falseMerges.pairs, 0, 'no false merges');
  assert.equal(r.stability.idsChangedAfterAssignment, 0, 'a stored group id never changes');
  assert.ok(Object.values(r.determinism).every(d => d.samePartition !== false && d.stateUnchanged !== false), 'same groups under every scenario; replay changes nothing');
  // Known baseline gaps, recorded so that PR 2 changes them knowingly:
  assert.equal(r.determinism['shuffled-1'].sameGroupIds, false, 'group ids depend on processing order');
  assert.equal(r.integrity.revisionsShown, 0, 'headline revisions at the same URL are dropped');
});

test('G4 the recorded group-2 evaluation is reproduced exactly, and its failures stay on record', async () => {
  const recorded = JSON.parse(readFileSync(new URL('../docs/grouping/group-2.json', import.meta.url), 'utf8'));
  for (const scope of ['headline-only', 'evidenced']) {
    const r = await benchmark({ scope });
    assert.deepEqual(r.metrics, recorded[scope].metrics, `${scope}: group-2 results changed; a changed grouper is a new version, scored once (evaluation protocol)`);
    assert.deepEqual(r.determinism, recorded[scope].determinism);
    assert.equal(r.stability.idsChangedAfterAssignment, 0, 'a stored group id never changes');
    for (const k of ['shuffled-1', 'shuffled-2', 'shuffled-3', 'in-memory', 'replay']) assert.ok(Object.values(r.determinism[k]).every(Boolean), `${scope} ${k}`);
  }
  // Held-out acceptance (headline-only, as production would run): not met.
  const t = recorded['headline-only'].metrics.test;
  assert.ok(t.pairwise.precision < 0.98 && t.falseMerges.hardNegativePairs > 0, 'recorded as failing the precision minimum');
});
