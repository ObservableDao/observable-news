// RESEARCH ONLY. Development-only tuning tool used for group-2 (evaluation
// protocol, docs/GROUPING-BENCHMARK.md). It prints development-half results and
// development-half errors only.
//
// THE HELD-OUT HALF OF grouping-corpus-1 IS SPENT. Its group-2 failures have
// been seen, so it must not be used to tune anything again. This script is kept
// so the recorded tuning is reproducible, not to start a new round: any new
// grouper needs a new, independently labelled held-out set first
// (docs/evaluation/).
//
//   node research/grouping/scripts/tune.mjs [--errors] [--grid]
import { fileURLToPath } from 'node:url';
import { benchmark } from './bench.mjs';
import { PARAMS } from '../src/group2.mjs';
import { buildCorpus } from '../src/fixtures.mjs';

const pct = x => (x === null || x === undefined ? 'n/a' : `${(x * 100).toFixed(1)}%`);
export function devLine(m) {
  const h = m.recallHeavyByText;
  return `P ${pct(m.pairwise.precision)}  R ${pct(m.pairwise.recall)}  B3-P ${pct(m.bcubed.precision)}  hard ${m.falseMerges.hardNegativePairs}  pages ${m.storyPages.found}/${m.storyPages.eligibleEvents} (${pct(m.storyPages.recall)})  heavy H ${pct(h['headline-only']?.recall)} S ${pct(h['summary-permitted']?.recall)}`;
}

// Errors among development items only. A merge with a held-out item is
// reported without showing the held-out item.
export function devErrors(corpus, groupOf) {
  const byId = new Map(corpus.items.map(i => [i.id, i]));
  const groups = new Map();
  for (const it of corpus.items) (groups.get(groupOf.get(it.id)) || groups.set(groupOf.get(it.id), []).get(groupOf.get(it.id))).push(it);
  const merges = [], splits = [];
  for (const [g, items] of groups) {
    const dev = items.filter(i => i.split === 'dev');
    if (!dev.length || new Set(items.map(i => i.event)).size < 2) continue;
    merges.push(`${g}: ${dev.map(i => `[${i.event}] ${i.title}`).join(' | ')}${items.some(i => i.split !== 'dev') ? ' | (+ held-out item)' : ''}`);
  }
  const events = new Map();
  for (const it of corpus.items) if (it.split === 'dev') (events.get(it.event) || events.set(it.event, []).get(it.event)).push(it);
  for (const [e, items] of events) {
    if (items.length < 2) continue;
    const parts = new Map(); for (const i of items) (parts.get(groupOf.get(i.id)) || parts.set(groupOf.get(i.id), []).get(groupOf.get(i.id))).push(i);
    if (parts.size > 1) splits.push(`${e} (${parts.size} parts): ${[...parts.values()].map(p => p.map(i => i.title).join(' / ')).join('  ||  ')}`);
  }
  void byId;
  return { merges, splits };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1] && process.argv.includes('--grid')) {
  // Grid over the join thresholds and bonuses. Feasible = development pairwise
  // precision of 99% or more and no hard-negative merge, in both scopes (a
  // margin over the 98% minimum). Ranked by headline-only development recall.
  const grid = [];
  // Round 1 (288 settings) showed support and the number bonus barely matter;
  // round 2 searches the rest more finely.
  // Round 3: after the centre match counts the group's distinctive names.
  // Round 4 (final): places weigh less and do not count as shared evidence.
  for (const strong of [0.3, 0.35, 0.4, 0.45]) for (const centroid of [0.2, 0.3]) for (const anchorBonus of [0.2, 0.3])
    grid.push({ ...PARAMS, strong, support: 0.2, centroid, anchorBonus, numberBonus: 0.1 });
  const rows = [];
  for (const p of grid) {
    const h = (await benchmark({ scope: 'headline-only', scenarios: false, groupParams: p })).metrics.dev;
    const e = (await benchmark({ scope: 'evidenced', scenarios: false, groupParams: p })).metrics.dev;
    const ok = h.pairwise.precision >= 0.99 && e.pairwise.precision >= 0.99 && h.falseMerges.hardNegativePairs === 0 && e.falseMerges.hardNegativePairs === 0;
    rows.push({ p, h, e, ok });
  }
  rows.sort((a, b) => (b.ok - a.ok) || (b.h.pairwise.recall - a.h.pairwise.recall) || (b.e.pairwise.recall - a.e.pairwise.recall));
  for (const r of rows.slice(0, 15)) console.log(`${r.ok ? 'OK ' : '-- '} strong ${r.p.strong} support ${r.p.support} centroid ${r.p.centroid} anchor ${r.p.anchorBonus} number ${r.p.numberBonus}\n     H: ${devLine(r.h)}\n     E: ${devLine(r.e)}`);
  console.log(`${rows.filter(r => r.ok).length} of ${rows.length} settings feasible`);
} else if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const corpus = buildCorpus();
  const over = process.argv.includes('--params') ? JSON.parse(process.argv[process.argv.indexOf('--params') + 1]) : {};
  const groupParams = { ...PARAMS, ...over };
  const scopes = process.argv.includes('--scope') ? [process.argv[process.argv.indexOf('--scope') + 1]] : ['headline-only', 'evidenced'];
  for (const scope of scopes) {
    const r = await benchmark({ scope, scenarios: false, withPrediction: true, groupParams });
    console.log(`${scope.padEnd(14)} dev: ${devLine(r.metrics.dev)}`);
    if (process.argv.includes('--errors')) {
      const { merges, splits } = devErrors(corpus, r.prediction);
      console.log(`  false merges (${merges.length}):\n    ${merges.join('\n    ')}`);
      console.log(`  split events (${splits.length}):\n    ${splits.join('\n    ')}`);
    }
  }
  void PARAMS;
}
