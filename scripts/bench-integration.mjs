// A6 cumulative integration benchmark: the full M2 design volume WITH attribution metadata on every source.
// 80 synthetic sources, 2,000 items a day, 14-day retention, every source carrying a fictional attribution block that requires
// the item's author, headline history on every source that shows headlines, and a byline on the feed items (80% a name, 10% no
// author element, 10% an e-mail address only, which is discarded). Synthetic and fictional throughout; nothing is fetched.
// Usage: node scripts/bench-integration.mjs [--runs 20] [--out integration-bench.json]
// Measures, and exits 1 if a limit is broken:
//   * steady-state collection compute, p95 over the runs        limit 1,500 ms
//   * SimHash comparisons per NEW item, p95 over every new item limit 200
//   * serialised state, MiB (1 MiB = 1,048,576 bytes)           target 18 MiB, hard ceiling 25 MiB
// Units are stated, never converted to relax a limit: state is measured in MiB against MiB limits; for the record the same bytes
// are also given in decimal MB, which is the larger-looking and so the stricter reading of "18 MB" only when read as 18,000,000
// bytes (18 MiB = 18,874,368 bytes), and the check is made against the smaller of the two for the target.
import { writeFileSync, appendFileSync } from 'node:fs';
import { collect, emptyState, RETENTION_DAYS, STATE_TARGET_BYTES, STATE_BYTE_LIMIT } from '../src/ingest/collect.mjs';
import { NO_SIGNAL_MAPPINGS } from '../src/ingest/revisions.mjs';
import { NO_ITEM_POLICY } from '../src/ingest/item-policy.mjs';
import { Grouper } from '../src/ingest/group.mjs';
import { makeTimeline } from '../bench/fixtures.mjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]; };
const RUNS = Number(arg('runs', 20)), OUT = arg('out', 'integration-bench.json');
const LIMITS = { collectionP95Ms: 1500, comparisonsPerNewItemP95: 200 };
const MIB = 1024 * 1024, MIN = 60_000, T = Date.parse('2026-11-28T12:00:00Z');
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))]; };
const bytes = st => Buffer.byteLength(JSON.stringify(st));
const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

const timeline = makeTimeline({ start: T - 30 * 86400_000, end: T + 15 * MIN });
const register = structuredClone(timeline.register);
for (const s of register.sources) {
  if (s.rights.headline.status === 'confirmed') s.rights['headline-history'] = { status: 'confirmed', basis: 'open-licence', clause: 'synthetic' };
  s.attribution = {
    version: 1, basis: 'synthetic benchmark requirement', reviewedAt: '2026-12-02', publisherCredit: s.name, originalLink: true,
    licence: { name: 'Fictional Licence', url: `${s.homepage}licence` }, author: { required: true, party: 'item-author', onMissing: 'omit-item' },
    notices: ['Synthetic benchmark notice.'], modification: { shortened: 'Shortened by Observable.', plainText: 'Reduced to plain text by Observable.' },
    noEndorsement: 'Observable is not endorsed by, or connected with, this fictional source.',
  };
}
const bySource = new Map();
for (const it of timeline.items) { const l = bySource.get(it.source.id) || []; l.push(it); bySource.set(it.source.id, l); }
const creator = k => (k % 10 === 0 ? '' : k % 10 === 1 ? `<dc:creator>writer${k}@example.org</dc:creator>` : `<dc:creator>Fictional Author ${k % 211} Of Source ${k % 83}</dc:creator>`);
const body = (source, at, all) => {
  const list = (bySource.get(source.id) || []).filter(it => Date.parse(it.published) <= at).slice(all ? 0 : -50).reverse();
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><title>${esc(source.name)}</title><link>${source.homepage}</link>` +
    list.map(it => `<item><title>${esc(it.title)}</title><link>${esc(it.link)}</link><guid isPermaLink="false">${it.k}</guid><pubDate>${new Date(it.published).toUTCString()}</pubDate><description><![CDATA[<p>${it.summary}</p>]]></description>${creator(it.k)}</item>`).join('') + '</channel></rss>';
};
const opts = { itemPolicy: NO_ITEM_POLICY, signals: NO_SIGNAL_MAPPINGS };
const warmAt = T - 15 * MIN, liveAt = T + 15 * MIN - 1;

// Per-new-item comparison counts: the grouper's own counter, read around every add().
const perItem = [], perItemWarm = []; const realAdd = Grouper.prototype.add; let recording = null;
Grouper.prototype.add = function (item) { const before = this.comparisons, gid = realAdd.call(this, item); if (recording) recording.push(this.comparisons - before); return gid; };

console.error(`A6 integration benchmark: ${RUNS} steady-state runs, attribution metadata on every source`);
recording = perItemWarm;
const warm = await collect({ register, state: emptyState(), now: warmAt, retentionDays: RETENTION_DAYS, fetchSource: async s => ({ status: 200, body: Buffer.from(body(s, warmAt, true)) }), ...opts });
const warmed = (await collect({ register, state: warm.state, now: warmAt, fetchSource: async () => ({ status: 304 }), ...opts })).state;
const warmJson = JSON.stringify(warmed), stateBytes = Buffer.byteLength(warmJson);
const withBy = Object.values(warmed.items).filter(i => i.by).length, total = Object.keys(warmed.items).length;
const bodies = new Map(register.sources.map((s, i) => [s.id, i % 2 === 0 ? { status: 304 } : { status: 200, body: Buffer.from(body(s, liveAt, false)) }]));
recording = null;
const times = []; let last, stats; recording = perItem;
for (let i = 0; i < RUNS; i++) {
  const state = JSON.parse(warmJson), t0 = performance.now();
  const r = await collect({ register, state, now: liveAt, fetchSource: async s => bodies.get(s.id), ...opts });
  times.push(performance.now() - t0); last = r.state; stats = r.stats;
}
recording = null; Grouper.prototype.add = realAdd;
const perRun = perItem.length / RUNS;     // the same new items are replayed every run: p95 over all of them, not over run averages
const afterBytes = bytes(last);
const mib = n => +(n / MIB).toFixed(2);
const results = {
  generatedAt: new Date().toISOString(), node: process.version, runs: RUNS, limits: LIMITS,
  inputs: { sources: register.sources.length, itemsPerDay: 2000, retentionDays: RETENTION_DAYS, attributionOnEverySource: true, bylineMix: '80% name, 10% none, 10% e-mail only (discarded)' },
  collection: { p50Ms: +pct(times, 0.5).toFixed(0), p95Ms: +pct(times, 0.95).toFixed(0), maxMs: +Math.max(...times).toFixed(0), newItems: stats.newItems, parsed: stats.parsed, bylinePresent: stats.bylinePresent, bylineAbsent: stats.bylineAbsent, bylineDiscarded: stats.bylineDiscarded },
  comparisonsFullVolumeWarm: { newItemsMeasured: perItemWarm.length, p50: pct(perItemWarm, 0.5), p95: pct(perItemWarm, 0.95), max: Math.max(...perItemWarm), mean: +(perItemWarm.reduce((a, b) => a + b, 0) / Math.max(1, perItemWarm.length)).toFixed(2) },
  comparisons: { newItemsMeasured: perItem.length, perRunNewItems: +perRun.toFixed(1), p50: pct(perItem, 0.5), p95: pct(perItem, 0.95), max: Math.max(...perItem), mean: +(perItem.reduce((a, b) => a + b, 0) / Math.max(1, perItem.length)).toFixed(2) },
  state: { items: total, itemsWithByline: withBy, bytes: stateBytes, MiB: mib(stateBytes), MBdecimal: +(stateBytes / 1e6).toFixed(2), afterRunBytes: afterBytes, afterRunMiB: mib(afterBytes), targetBytes: STATE_TARGET_BYTES, ceilingBytes: STATE_BYTE_LIMIT, targetMiB: 18, ceilingMiB: 25, decimalTargetBytes: 18_000_000 },
};
const checks = [
  ['collection compute p95 ≤ 1,500 ms', results.collection.p95Ms <= LIMITS.collectionP95Ms, `${results.collection.p95Ms} ms`],
  ['comparisons per new item p95 ≤ 200 (steady-state runs)', results.comparisons.p95 <= LIMITS.comparisonsPerNewItemP95, `${results.comparisons.p95}`],
  [`comparisons per new item p95 ≤ 200 (the full 14-day warm-up, ${results.comparisonsFullVolumeWarm.newItemsMeasured} items)`, results.comparisonsFullVolumeWarm.p95 <= LIMITS.comparisonsPerNewItemP95, `${results.comparisonsFullVolumeWarm.p95} (max ${results.comparisonsFullVolumeWarm.max})`],
  ['state ≤ 18 MiB target (18,874,368 bytes)', Math.max(stateBytes, afterBytes) <= STATE_TARGET_BYTES, `${mib(Math.max(stateBytes, afterBytes))} MiB`],
  ['state ≤ 18,000,000 bytes (the stricter decimal reading of "18 MB")', Math.max(stateBytes, afterBytes) <= 18_000_000, `${(Math.max(stateBytes, afterBytes) / 1e6).toFixed(2)} MB`],
  ['state ≤ 25 MiB hard ceiling (26,214,400 bytes)', Math.max(stateBytes, afterBytes) <= STATE_BYTE_LIMIT, `${mib(Math.max(stateBytes, afterBytes))} MiB`],
  ['bylines are kept on the retained items that need them', withBy > 0.5 * total, `${withBy} of ${total}`],
];
results.checks = checks.map(([name, pass, value]) => ({ name, pass, value }));
writeFileSync(OUT, JSON.stringify(results, null, 2) + '\n');
const md = ['### A6 integration benchmark (attribution metadata on every source)', '', '| Check | Result | Measured |', '| --- | --- | --- |', ...checks.map(([n, p, v]) => `| ${n} | ${p ? 'pass' : 'FAIL'} | ${v} |`), '',
  `Collection p50 ${results.collection.p50Ms} ms, max ${results.collection.maxMs} ms over ${RUNS} runs; ${stats.newItems} new items a run; comparisons per new item p50 ${results.comparisons.p50}, max ${results.comparisons.max}, mean ${results.comparisons.mean}. State ${total} items, ${mib(stateBytes)} MiB (${(stateBytes / 1e6).toFixed(2)} MB).`].join('\n');
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n');
console.log(md);
process.exit(checks.some(c => !c[1]) ? 1 : 0);
