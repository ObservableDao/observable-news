// RESEARCH ONLY. The grouping benchmark of M2 PR 2, kept so the recorded group-2
// evaluation stays reproducible. It runs the labelled synthetic corpus through
// the experimental collection loop (src/harness.mjs) and scores the groups.
// No network: feeds are recorded RSS built from the corpus.
//
//   node research/grouping/scripts/bench.mjs [--grouper group-2|simhash-1] [--scope evidenced|headline-only] [--write]
//     group-2 (default) writes research/grouping/results/group-2.json (both scopes). Do NOT
//     rewrite the recorded file to change a result: a changed grouper is a new version, scored once.
//     simhash-1 runs production's SimHash through the same loop (see test/harness.test.mjs).
//   Scope: evidenced = summaries read where the (synthetic) register evidence
//   permits; headline-only = every source treated as headline-only, as every
//   real source is today.
//
// Scenarios (each replays 16 to 21 November 2026):
//   incremental       a collection every 30 minutes; state saved to JSON and
//                     reloaded between runs (a restart every run). Scored.
//   in-memory         the same runs without the JSON round trip
//   one-shot          a single collection at the end, with full feed history
//   shuffled-1..3     incremental, with source order and feed item order shuffled
//   replay            the final feeds collected three more times
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectExperimental, emptyState } from '../src/harness.mjs';
import { urlHash, canonicalUrl } from '../../../src/ingest/normalise.mjs';
import { MAX_DISTANCE, WINDOW_MS } from '../../../src/ingest/group.mjs';
import { GROUP_RULES, PARAMS } from '../src/group2.mjs';
import { scoreGrouping } from '../../../src/eval/grouping-metrics.mjs';
import { buildCorpus, describe, register, headlineOnly, START, END, CORPUS_VERSION } from '../src/fixtures.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// collect() equivalent for this benchmark: the research loop, with the engine named by `grouping`.
const collect = ({ grouping, ...rest }) => collectExperimental({ engine: grouping, ...rest });
const STEP = 30 * 60_000, FEED_SPAN = 48 * 3_600_000;
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function mulberry32(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const shuffle = (list, rnd) => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// The headline a feed shows at time t: the latest revision already made.
const titleAt = (it, t) => it.revisions.filter(r => Date.parse(r.at) <= t).reduce((h, r) => r.title, it.title);
function rss(source, items, t) {
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${esc(source.name)} (synthetic)</title><link>${source.homepage}</link>` +
    items.map(it => `<item><title>${esc(titleAt(it, t))}</title><link>${esc(it.url)}</link><guid isPermaLink="true">${esc(it.url)}</guid><pubDate>${new Date(it.published).toUTCString()}</pubDate>${it.summary ? `<description>${esc(it.summary)}</description>` : ''}</item>`).join('') +
    '</channel></rss>';
}

function feeds(corpus, { span = FEED_SPAN, rnd = null } = {}) {
  const bySource = new Map();
  for (const it of corpus.items) (bySource.get(it.source) || bySource.set(it.source, []).get(it.source)).push(it);
  for (const l of bySource.values()) l.sort((a, b) => (a.published < b.published ? 1 : -1));   // newest first, as publishers do
  return async (s, t) => {
    let list = (bySource.get(s.id) || []).filter(it => Date.parse(it.published) <= t && t - Date.parse(it.published) <= span);
    if (rnd) list = shuffle(list, rnd);
    return { status: 200, body: Buffer.from(rss(s, list, t)) };
  };
}

async function run(corpus, { name, oneShot = false, roundTrip = true, seed = null, register, grouping, groupParams }) {
  const rnd = seed === null ? null : mulberry32(seed);
  const fetchAt = feeds(corpus, { span: oneShot ? Infinity : FEED_SPAN, rnd });
  const reg = rnd ? { ...register, sources: shuffle(register.sources, rnd) } : register;
  let state = emptyState(), comparisons = 0, runs = 0;
  const firstGroup = new Map();   // item id -> group id when first stored
  const t0 = performance.now();
  const times = oneShot ? [Date.parse(END)] : Array.from({ length: (Date.parse(END) - Date.parse(START)) / STEP + 1 }, (_, i) => Date.parse(START) + i * STEP);
  for (const t of times) {
    const r = await collect({ register: reg, state, fetchSource: s => fetchAt(s, t), now: t, grouping, groupParams });
    state = roundTrip ? JSON.parse(JSON.stringify(r.state)) : r.state;
    comparisons += r.stats.comparisons; runs++;
    for (const [id, it] of Object.entries(state.items)) if (!firstGroup.has(id)) firstGroup.set(id, it.groupId);
  }
  const ms = performance.now() - t0;
  const changedIds = [...firstGroup].filter(([id, g]) => state.items[id] && state.items[id].groupId !== g).length;
  return { name, state, comparisons, runs, ms, changedIds, fetchAt };
}

// Recall of heavily reworded reports (maxOverlap < 0.1), by the text their
// publisher's evidence lets grouping read. Computed here so the merged scoring
// module stays unchanged. Same definition as recallBy in src/eval/grouping-metrics.mjs.
function recallHeavyByText(items, groupOf, subset) {
  const events = new Map();
  for (const it of items) (events.get(it.event) || events.set(it.event, []).get(it.event)).push(it);
  const out = {};
  for (const it of items.filter(subset)) {
    if (events.get(it.event).length < 2) continue;
    const k = it.maxOverlap !== null && it.maxOverlap < 0.1 && it.text ? it.text : null;
    if (k === null) continue;
    const r = out[k] || (out[k] = { items: 0, joined: 0 });
    r.items++; if (events.get(it.event).some(o => o !== it && groupOf.get(o.id) === groupOf.get(it.id))) r.joined++;
  }
  for (const r of Object.values(out)) r.recall = r.items ? Math.round(r.joined / r.items * 10000) / 10000 : null;
  return out;
}

const idOf = it => urlHash(canonicalUrl(it.url));
function prediction(corpus, state) {
  const m = new Map();
  for (const it of corpus.items) {
    const rec = state.items[idOf(it)];
    if (!rec) throw new Error(`${it.id} was never collected`);
    m.set(it.id, rec.groupId);
  }
  return m;
}
// Canonical partition (ignores group ids) and the id-sensitive form.
const partition = (corpus, groupOf) => {
  const g = new Map(); for (const it of corpus.items) (g.get(groupOf.get(it.id)) || g.set(groupOf.get(it.id), []).get(groupOf.get(it.id))).push(it.id);
  return [...g.values()].map(l => l.sort().join(',')).sort().join('|');
};
const withIds = (corpus, groupOf) => corpus.items.map(it => `${it.id}=${groupOf.get(it.id)}`).join(',');

export async function benchmark({ seeds = [1, 2, 3], grouping = GROUP_RULES, scope = 'evidenced', groupParams = PARAMS, scenarios = true, withPrediction = false } = {}) {
  const corpus = buildCorpus();
  const reg = scope === 'headline-only' ? headlineOnly(register) : register;
  const opts = { register: reg, grouping, groupParams };
  const main = await run(corpus, { name: 'incremental', ...opts });
  const groupOf = prediction(corpus, main.state);
  const others = scenarios ? [
    await run(corpus, { name: 'in-memory', roundTrip: false, ...opts }),
    await run(corpus, { name: 'one-shot', oneShot: true, ...opts }),
    ...await Promise.all(seeds.map(seed => run(corpus, { name: `shuffled-${seed}`, seed, ...opts }))),
  ] : [];
  // Replay: the final feeds collected three more times must change nothing.
  let replayState = JSON.parse(JSON.stringify(main.state));
  const before = JSON.stringify(replayState);
  for (let i = 0; i < 3 && scenarios; i++) replayState = JSON.parse(JSON.stringify((await collect({ register: reg, state: replayState, fetchSource: s => main.fetchAt(s, Date.parse(END)), now: Date.parse(END), grouping, groupParams })).state));
  const replayChanged = JSON.stringify({ ...replayState, sources: null }) !== JSON.stringify({ ...JSON.parse(before), sources: null });

  const basePart = partition(corpus, groupOf), baseIds = withIds(corpus, groupOf);
  const determinism = {};
  for (const o of others) {
    const g = prediction(corpus, o.state);
    const mates = gm => it => corpus.items.filter(o => o !== it && gm.get(o.id) === gm.get(it.id)).map(o => o.id).sort().join(',');
    const a = mates(groupOf), b = mates(g);
    const differ = corpus.items.filter(it => a(it) !== b(it)).map(it => it.id);
    determinism[o.name] = { samePartition: partition(corpus, g) === basePart, sameGroupIds: withIds(corpus, g) === baseIds, ...(differ.length ? { itemsGroupedDifferently: differ } : {}) };
  }
  determinism.replay = { stateUnchanged: !replayChanged };

  // Integrity checks on the stored state.
  const revised = corpus.items.filter(it => it.revisions.length);
  const revisionsKept = revised.filter(it => main.state.items[idOf(it)].title === it.revisions[it.revisions.length - 1].title).length;
  const ownersByGroup = new Map();
  for (const it of corpus.items) (ownersByGroup.get(groupOf.get(it.id)) || ownersByGroup.set(groupOf.get(it.id), new Set()).get(groupOf.get(it.id))).add(it.owner);
  const ownerCountMismatches = Object.values(main.state.groups).filter(g => ownersByGroup.has(g.id) && g.publishers !== ownersByGroup.get(g.id).size).length;

  const score = subset => ({ ...scoreGrouping(corpus.items, groupOf, { subset }), recallHeavyByText: recallHeavyByText(corpus.items, groupOf, subset) });
  return {
    ...(withPrediction ? { prediction: groupOf } : {}),
    corpus: { version: CORPUS_VERSION, ...describe(corpus) },
    grouper: grouping === 'simhash-1'
      ? { name: 'SimHash (production)', rules: `64-bit SimHash of headline words and word pairs, Hamming distance <= ${MAX_DISTANCE}, ${WINDOW_MS / 3_600_000}-hour window, first match wins; headlines only` }
      : { name: GROUP_RULES, scope, params: groupParams },
    runs: { incremental: { collections: main.runs, comparisons: main.comparisons, ms: Math.round(main.ms) } },
    metrics: { test: score(it => it.split === 'test'), dev: score(it => it.split === 'dev'), all: score(() => true) },
    stability: { idsChangedAfterAssignment: main.changedIds + others.reduce((a, o) => a + o.changedIds, 0) },
    determinism,
    integrity: { headlineRevisions: revised.length, revisionsShown: revisionsKept, stateOwnerCountMismatches: ownerCountMismatches, groupsInState: Object.keys(main.state.groups).length },
  };
}

function report(r) {
  const m = r.metrics, pct = x => (x === null ? 'n/a' : `${(x * 100).toFixed(1)}%`);
  const row = (label, f) => `| ${label} | ${f(m.test)} | ${f(m.dev)} | ${f(m.all)} |`;
  const lines = [
    `Corpus ${r.corpus.version}: ${r.corpus.items} items, ${r.corpus.events} events, ${r.corpus.families} look-alike families; held-out test ${r.corpus.test.items} items in ${r.corpus.test.events} events`,
    `Grouper: ${r.grouper.name}${r.grouper.rules ? ': ' + r.grouper.rules : ` (${r.grouper.scope})`}`,
    '', '| Measure | Test | Dev | All |', '| --- | --- | --- | --- |',
    row('B-cubed precision', x => pct(x.bcubed.precision)), row('B-cubed recall', x => pct(x.bcubed.recall)),
    row('Pairwise precision', x => x.pairwise.precision === null ? 'n/a (no pairs joined)' : pct(x.pairwise.precision)), row('Pairwise recall', x => pct(x.pairwise.recall)),
    row('False-merge pairs', x => x.falseMerges.pairs), row('False-merge story pages', x => `${x.falseMerges.pages} of ${x.falseMerges.pagesTotal}`),
    row('Hard-negative pairs merged', x => `${x.falseMerges.hardNegativePairs} of ${x.falseMerges.hardNegativePairsTotal}`),
    row('Events split (2+ reports)', x => `${x.falseSplits.events} of ${x.falseSplits.multiReportEvents} (${pct(x.falseSplits.rate)})`),
    row('Eligible story pages found (pure)', x => `${x.storyPages.found} of ${x.storyPages.eligibleEvents} (${pct(x.storyPages.recall)})`),
    row('Eligible story pages discovered (any)', x => `${x.storyPages.discovered} of ${x.storyPages.eligibleEvents} (${pct(x.storyPages.discoveryRecall)})`),
    ...Object.keys(m.all.recallByWording).sort().map(k => row(`Recall, ${k} rewording`, x => x.recallByWording[k] ? `${pct(x.recallByWording[k].recall)} (${x.recallByWording[k].items})` : 'n/a')),
    ...['2', '3-5', '6-9', '10+'].map(k => row(`Recall, events of ${k}`, x => x.recallByEventSize[k] ? `${pct(x.recallByEventSize[k].recall)} (${x.recallByEventSize[k].items})` : 'n/a')),
    ...['headline-only', 'summary-permitted'].map(k => row(`Heavy-rewording recall, ${k}`, x => x.recallHeavyByText[k] ? `${pct(x.recallHeavyByText[k].recall)} (${x.recallHeavyByText[k].items})` : 'n/a')),
    '', `Determinism: ${Object.entries(r.determinism).map(([k, v]) => `${k} ${Object.values(v).every(Boolean) ? 'same' : 'DIFFERENT ' + JSON.stringify(v)}`).join('; ')}`,
    `Stability: ${r.stability.idsChangedAfterAssignment} group ids changed after assignment`,
    `Integrity: headline revisions shown ${r.integrity.revisionsShown} of ${r.integrity.headlineRevisions}; state owner counts wrong for ${r.integrity.stateOwnerCountMismatches} of ${r.integrity.groupsInState} groups`,
    `Cost: ${r.runs.incremental.collections} collections, ${r.runs.incremental.comparisons} comparisons, ${r.runs.incremental.ms} ms`,
  ];
  return lines.join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = k => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : null);
  const grouping = arg('--grouper') || GROUP_RULES;
  const strip = r => { const { runs, ...stable } = r; return { ...stable, runs: { incremental: { collections: runs.incremental.collections, comparisons: runs.incremental.comparisons } } }; };   // timings vary by machine
  if (grouping === 'simhash-1') {
    const r = await benchmark({ grouping });
    console.log(report(r));
    if (process.argv.includes('--write')) { console.log('simhash-1 results are not recorded here: production owns docs/grouping/baseline.json'); }
  } else {
    const scopes = arg('--scope') ? [arg('--scope')] : ['headline-only', 'evidenced'];
    const results = {};
    for (const scope of scopes) { const r = await benchmark({ grouping, scope }); results[scope] = r; console.log(`\n## ${scope}\n` + report(r)); }
    if (process.argv.includes('--write')) { const out = join(root, 'results/group-2.json'); writeFileSync(out, JSON.stringify(Object.fromEntries(Object.entries(results).map(([k, v]) => [k, strip(v)])), null, 1) + '\n'); console.log(`wrote ${out}`); }
  }
}
