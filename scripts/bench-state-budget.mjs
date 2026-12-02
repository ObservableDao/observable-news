// A3 state-budget demonstration at the full M2 design volume: 80 feeds, 2,000 items a day, 14-day retention, with the
// headline-history right on every source that may display headlines. Synthetic and fictional (bench/fixtures.mjs).
// Usage: node scripts/bench-state-budget.mjs [--out state-budget.json] [--rounds 6]
// Measures the serialised collection state against the M2 acceptance target (18 MiB; the hard ceiling of 25 MiB is not
// changed) in four scenarios, and fails (exit 1) if any bound is broken:
//   A  baseline: no history right, as measured at M0 (reference only).
//   B  history right on, publisher times and observed times on every retained item, no revisions yet.
//   C  credible stress: B, then ROUNDS collection runs in which EVERY item still listed in its feed (the 50 newest per feed,
//      about 4,000 items) is given a new headline each run, so each of them carries the maximum five titles.
//   D  hostile upper bound: every one of the 28,000 retained items is given a maximal history (99 revisions, five titles, all
//      times) directly in state; the next run must bring it back within the target by dropping history only.
import { writeFileSync } from 'node:fs';
import { collect, emptyState, RETENTION_DAYS, STATE_TARGET_BYTES, STATE_BYTE_LIMIT } from '../src/ingest/collect.mjs';
import { NO_SIGNAL_MAPPINGS } from '../src/ingest/revisions.mjs';
import { NO_ITEM_POLICY } from '../src/ingest/item-policy.mjs';
import { makeTimeline } from '../bench/fixtures.mjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]; };
const ROUNDS = Number(arg('rounds', 6)), OUT = arg('out', 'state-budget.json');
const MIB = 1024 * 1024, MIN = 60_000;
const T = Date.parse('2026-11-28T12:00:00Z');
const bytes = st => Buffer.byteLength(JSON.stringify(st));
const mib = n => +(n / MIB).toFixed(2);
const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

const timeline = makeTimeline({ start: T - 30 * 86400_000, end: T + 15 * MIN });
const historical = structuredClone(timeline.register);
for (const s of historical.sources) if (s.rights.headline.status === 'confirmed') s.rights['headline-history'] = { status: 'confirmed', basis: 'open-licence', clause: 'synthetic' };
const plain = timeline.register;

const bySource = new Map();
for (const it of timeline.items) { const l = bySource.get(it.source.id) || []; l.push(it); bySource.set(it.source.id, l); }
// One feed body: the `perFeed` newest items published by `at`, each with a publisher time and, in a revision round, a new headline.
const feedBody = (source, at, { perFeed = 50, round = 0, all = false } = {}) => {
  const list = (bySource.get(source.id) || []).filter(it => Date.parse(it.published) <= at).slice(all ? 0 : -perFeed).reverse();
  const items = list.map(it => {
    const title = round ? `${it.title} (revision ${round})` : it.title;
    const upd = Math.min(Date.parse(it.published) + 10 * MIN, at - MIN);
    return `<item><title>${esc(title)}</title><link>${esc(it.link)}</link><guid isPermaLink="false">${it.k}</guid><pubDate>${new Date(it.published).toUTCString()}</pubDate><updated>${new Date(round ? at - MIN : upd).toUTCString()}</updated><description><![CDATA[<p>${it.summary}</p>]]></description></item>`;
  }).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${esc(source.name)}</title><link>${source.homepage}</link>${items}</channel></rss>`;
};
const fetcher = (opts) => async s => ({ status: 200, body: Buffer.from(feedBody(s, opts.at, opts)) });
const run = (register, state, at, opts = {}) => collect({ register, state, now: at, fetchSource: fetcher({ at, ...opts }), itemPolicy: NO_ITEM_POLICY, signals: NO_SIGNAL_MAPPINGS });

// Warm: 14 days in one run (the bench harness's own method), the newest 15 minutes left for the live runs.
const warmAt = T - 15 * MIN;
const warmFeed = register => async s => ({ status: 200, body: Buffer.from(feedBody(s, warmAt, { all: true })) });
const warm = async register => { const r = await collect({ register, state: emptyState(), now: warmAt, retentionDays: RETENTION_DAYS, fetchSource: warmFeed(register), itemPolicy: NO_ITEM_POLICY, signals: NO_SIGNAL_MAPPINGS }); return r; };

const results = { generatedAt: new Date().toISOString(), node: process.version, inputs: { sources: 80, itemsPerDay: 2000, retentionDays: RETENTION_DAYS, rounds: ROUNDS }, bounds: { targetMiB: mib(STATE_TARGET_BYTES), hardCeilingMiB: mib(STATE_BYTE_LIMIT) }, scenarios: {} };
const fails = [];
const check = (ok, msg) => { if (!ok) fails.push(msg); };

// A
const a = await warm(plain);
results.scenarios.A = { description: 'no history right (M0 baseline)', items: Object.keys(a.state.items).length, groups: Object.keys(a.state.groups).length, stateMiB: mib(bytes(a.state)) };
// B
const b = await warm(historical);
const bBytes = bytes(b.state);
results.scenarios.B = { description: 'history right on every displayable source; publisher and observed time on every retained item; no revisions', items: Object.keys(b.state.items).length, withStated: Object.values(b.state.items).filter(r => r.stated).length, withObserved: Object.values(b.state.items).filter(r => r.ts).length, stateMiB: mib(bBytes), historyDropped: b.stats.historyDropped || 0 };
check(bBytes <= STATE_TARGET_BYTES, `B ${mib(bBytes)} MiB exceeds the ${mib(STATE_TARGET_BYTES)} MiB target`);
check(Object.keys(a.state.groups).length === Object.keys(b.state.groups).length && Object.keys(a.state.items).length === Object.keys(b.state.items).length, 'history changed the item or group count');
// C
let c = b, st = b.state, dropped = 0;
for (let r = 1; r <= ROUNDS; r++) { c = await run(historical, st, warmAt + r * 10 * MIN, { round: r }); st = c.state; dropped += c.stats.historyDropped || 0; }
const withRev = Object.values(st.items).filter(r => r.rev);
const cBytes = bytes(st);
results.scenarios.C = { description: `${ROUNDS} runs, every listed item given a new headline each run`, itemsWithPreviousTitles: withRev.length, maxTitlesHeldPerItem: Math.max(...withRev.map(r => 2 + r.rev.recent.length)), maxRevisionCount: Math.max(0, ...withRev.map(r => r.rev.n)), titleUpdatesInLastRun: c.stats.titleUpdates || 0, stateMiB: mib(cBytes), historyDropped: dropped };
check(withRev.length > 1000, 'the stress scenario produced too little history to mean anything');
check(cBytes <= STATE_TARGET_BYTES, `C ${mib(cBytes)} MiB exceeds the ${mib(STATE_TARGET_BYTES)} MiB target`);
// D
const hostile = structuredClone(c.state); let k = 0;
const fake = r => ({ n: 99, first: { t: `Synthetic earlier headline ${'w'.repeat(60)} first`, seen: new Date(T - 5 * 86400_000).toISOString(), stated: new Date(T - 5 * 86400_000 + 1000).toISOString() }, recent: [1, 2, 3].map(i => ({ t: `Synthetic earlier headline ${'w'.repeat(60)} ${i}`, seen: new Date(T - 4 * 86400_000).toISOString(), stated: new Date(T - 4 * 86400_000 + 1000).toISOString() })) });
for (const r of Object.values(hostile.items)) { if (r.title === undefined || !r.ts) continue; r.rev = fake(r); k++; }
const hostileBytes = bytes(hostile);
const d = await run(historical, hostile, warmAt + (ROUNDS + 1) * 10 * MIN, { round: ROUNDS + 1 });
const dBytes = bytes(d.state);
results.scenarios.D = { description: 'every displayable retained item given a maximal history directly in state, then one run', itemsGivenMaximalHistory: k, stateMiBBeforePruning: mib(hostileBytes), stateMiBAfter: mib(dBytes), stateBytesAfter: dBytes, targetBytes: STATE_TARGET_BYTES, itemsLosingHistory: d.stats.historyDropped || 0, stateOverTarget: !!d.stats.stateOverTarget, stateOverCeiling: !!d.stats.stateOverCeiling, itemsRetained: Object.keys(d.state.items).length };
check(hostileBytes > STATE_BYTE_LIMIT, 'the upper-bound scenario did not exceed the hard ceiling, so it proves nothing');
check(dBytes <= STATE_TARGET_BYTES, `D ${mib(dBytes)} MiB exceeds the ${mib(STATE_TARGET_BYTES)} MiB target after pruning`);
check(!d.stats.stateOverTarget && !d.stats.stateOverCeiling, 'D reports over the target');
// The only items allowed to disappear are those that aged past the 14-day retention cut-off during the run, never any for the budget.
const dNow = warmAt + (ROUNDS + 1) * 10 * MIN, expected = Object.values(c.state.items).filter(r => Date.parse(r.publishedAt) >= dNow - RETENTION_DAYS * 86400_000).length;
check(Object.keys(d.state.items).length >= expected, `history pruning removed current items (${Object.keys(d.state.items).length} kept, ${expected} expected)`);
results.scenarios.D.itemsExpectedAfterRetention = expected;
check(Object.values(d.state.items).every(r => typeof r.title === 'string' || r.sh === undefined), 'pruning removed a current headline');
check(Object.values(d.state.items).filter(r => r.stated).length >= Object.values(c.state.items).filter(r => r.stated && Date.parse(r.publishedAt) >= dNow - RETENTION_DAYS * 86400_000).length, 'pruning removed a current publisher time');

results.pass = fails.length === 0; results.failures = fails;
writeFileSync(OUT, JSON.stringify(results, null, 2) + '\n');
console.log(JSON.stringify(results, null, 2));
if (fails.length) { console.error('FAILED:\n  ' + fails.join('\n  ')); process.exit(1); }
