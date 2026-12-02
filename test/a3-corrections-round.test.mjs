// A3 review corrections (2 December 2026): permission boundary for new admissions, one shared timestamp rule, explicit
// correction-signal states with exact matching, truncated history that does not claim a first, and the corrections wording.
// Adversarial and fictional only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { collect, emptyState, STATE_BYTE_LIMIT, STATE_TARGET_BYTES } from '../src/ingest/collect.mjs';
import * as P from '../src/ingest/item-policy.mjs';
import * as R from '../src/ingest/revisions.mjs';
import { buildSiteSnapshot } from '../src/site/snapshot.mjs';
import { validateSnapshot } from '../src/site/validate.mjs';
import { findCorrectionPromises } from '../src/site/wording.mjs';
import * as W from '../fixtures/site/world.mjs';

const NOW = Date.parse('2026-11-25T14:36:00Z');
const MIN = 60_000;
const src = (id, o = {}) => ({ ...W.makeSource(id, id, { type: 'independent-news', label: 'Fictional', sections: ['uk'], excerpt: true, ...o }), linkHosts: [] });
const hist = () => src('hist', { history: true });
const ST = status => ({ status, basis: status === 'confirmed' ? 'synthetic fixture' : 'none', clause: 'x' });
const withRights = (source, patch) => ({ ...source, rights: { ...source.rights, ...patch } });
const clone = x => JSON.parse(JSON.stringify(x));
const rss = items => `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>${items.map(i => `<item><title>${i.t}</title><link>${i.l}</link><pubDate>${new Date(i.at ?? NOW - 3600e3).toUTCString()}</pubDate>${i.updated ? `<updated>${new Date(i.updated).toUTCString()}</updated>` : ''}${(i.cats || []).map(c => `<category>${c}</category>`).join('')}<description>fictional summary</description></item>`).join('')}</channel></rss>`;
const URL_A = 'https://hist.example/a';
const regOf = (...sources) => ({ ...W.register, sources });
const run = (register, body, state, at, extra = {}) => collect({ register, state, fetchSource: async () => ({ status: 200, body: Buffer.from(body) }), now: at, itemPolicy: P.NO_ITEM_POLICY, signals: R.NO_SIGNAL_MAPPINGS, ...extra });
const MAP = { id: 'fictional-category', version: 1, purpose: R.SIGNAL_PURPOSE, field: 'category', values: ['fictional-correction'], kind: 'correction', evidence: { ref: 'fixture', reviewedAt: '2026-11-20' } };
const SIG = (...ms) => R.loadSignals({ version: 1, sources: { hist: ms.length ? ms : [MAP] } });
const taxonomy = JSON.parse(readFileSync(new URL('../config/taxonomy.json', import.meta.url), 'utf8')), library = JSON.parse(readFileSync(new URL('../fixtures/site/library.json', import.meta.url), 'utf8'));
const snapOf = (register, state, extra = {}) => buildSiteSnapshot({ register, state: clone(state), taxonomy, library, now: NOW, synthetic: false, itemPolicy: P.NO_ITEM_POLICY, signals: R.NO_SIGNAL_MAPPINGS, ...extra });
const FIELDS = ['stated', 'ts', 'corr', 'rev', 'hp'];
const held = rec => FIELDS.filter(k => k in rec);
const UPDATED = NOW - 40 * MIN;

// ---------- A. the permission boundary for newly admitted items ----------
test('A3-R1 a newly admitted item that may only be grouped carries no time, observed time, correction or previous title', async () => {
  const groupOnly = withRights(hist(), { headline: ST('pending'), excerpt: ST('pending') });
  const feed = rss([{ t: 'Sample A one', l: URL_A, updated: UPDATED, cats: ['fictional-correction'] }]);
  const a = await run(regOf(groupOnly), feed, emptyState(), NOW - 30 * MIN, { signals: SIG() });
  const rec = Object.values(a.state.items)[0];
  assert.ok(rec && rec.sh, 'admitted for grouping');
  assert.deepEqual(held(rec), [], 'no display-only metadata, whatever the feed offered and whatever the history right says');
  const b = await run(regOf(groupOnly), feed.replace('Sample A one', 'Sample B two'), a.state, NOW - 10 * MIN, { signals: SIG() });
  assert.deepEqual(held(Object.values(b.state.items)[0]), [], 'and not after the same source lists it again');
  assert.ok(!b.stats.signalsSet);
});

test('A3-R2 the headline right alone gives the publisher time; history needs its own right; a correction needs headline AND analyse', async () => {
  const feed = rss([{ t: 'Sample A one', l: URL_A, updated: UPDATED, cats: ['fictional-correction'] }]);
  const rec = async (register, extra = {}) => Object.values((await run(register, feed, emptyState(), NOW - 30 * MIN, { signals: SIG(), ...extra })).state.items)[0];
  assert.deepEqual(held(await rec(regOf(hist()))).sort(), ['corr', 'stated', 'ts'], 'control: all three');
  assert.deepEqual(held(await rec(regOf(src('hist')))).sort(), ['corr', 'stated'], 'no history right: no observed time, and still no previous titles');
  const noAnalyse = await rec(regOf(withRights(hist(), { analyse: ST('pending'), group: ST('pending') })));
  assert.deepEqual(held(noAnalyse).sort(), ['stated', 'ts'], 'no analyse right: the category field is not read, so no correction (a mapping is not an analysis permission)');
  assert.ok(!('cats' in noAnalyse), 'and the mapping never makes the category values retained');
  const bare = await rec(regOf(withRights(hist(), { headline: ST('pending'), excerpt: ST('pending') })));
  assert.deepEqual(held(bare), []);
});

test('A3-R3 narrowed profiles, withdrawal and retained state: every path applies the effective right again', async () => {
  const allow = (id, rights) => ({ id, match: [id], action: 'allow', rights, evidence: { ref: 'fixture', reviewedAt: '2026-11-20' } });
  const FULL = { fetch: 'confirmed', analyse: 'confirmed', group: 'confirmed', headline: 'confirmed', excerpt: 'confirmed', 'headline-history': 'confirmed' };
  const policy = P.loadItemPolicy({ version: 1, sources: { portal: { requires: 'profile', organisation: { from: 'author', status: 'resolved', evidence: 'fictional' }, profiles: [allow('full', FULL), allow('grouponly', { fetch: 'confirmed', analyse: 'confirmed', group: 'confirmed', 'headline-history': 'confirmed' }), allow('noanalyse', { ...FULL, analyse: 'pending' })] } } });
  const source = () => ({ ...src('portal', { type: 'government', history: true }), linkHosts: [] });
  const sg = R.loadSignals({ version: 1, sources: { portal: [MAP] } });
  const item = a => `<item><title>Sample A one</title><link>https://portal.example/${a}</link><pubDate>${new Date(NOW - 3600e3).toUTCString()}</pubDate><updated>${new Date(UPDATED).toUTCString()}</updated><author>${a}</author><category>fictional-correction</category><description>x</description></item>`;
  const body = `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>${['full', 'grouponly', 'noanalyse'].map(item).join('')}</channel></rss>`;
  const a = await run(regOf(source()), body, emptyState(), NOW - 30 * MIN, { itemPolicy: policy, signals: sg });
  const by = u => Object.values(a.state.items).find(r => r.url.endsWith(u));
  assert.deepEqual(held(by('full')).sort(), ['corr', 'stated', 'ts']);
  assert.deepEqual(held(by('grouponly')), [], 'a profile without the headline right: nothing display-only, even with the history right named');
  assert.deepEqual(held(by('noanalyse')).sort(), ['stated', 'ts'], 'a profile without analyse: no correction');
  // Retained state that holds more than the rights allow (an older run, a hand edit): the sweep and a direct snapshot both narrow it.
  const stuffed = clone(a.state); for (const r of Object.values(stuffed.items)) Object.assign(r, { stated: new Date(UPDATED).toISOString(), ts: new Date(NOW - 10 * MIN).toISOString(), corr: { kind: 'correction', signal: 'fictional-category@1', seen: new Date(NOW - 10 * MIN).toISOString() }, rev: { n: 1, first: { t: 'Sample Z old' }, recent: [] } });
  const swept = (await run(regOf(source()), rss([]), clone(stuffed), NOW, { itemPolicy: policy, signals: sg })).state;
  const sw = u => Object.values(swept.items).find(r => r.url.endsWith(u));
  assert.deepEqual(held(sw('grouponly')), []); assert.deepEqual(held(sw('noanalyse')).sort(), ['rev', 'stated', 'ts']); assert.deepEqual(held(sw('full')).sort(), ['corr', 'rev', 'stated', 'ts']);
  const snap = snapOf(regOf(source()), stuffed, { itemPolicy: policy, signals: sg });
  const sn = u => snap.items.find(i => i.url.endsWith(u));
  assert.ok(!sn('grouponly'), 'a group-only item is not displayed at all');
  assert.ok(sn('noanalyse') && !sn('noanalyse').corr && sn('noanalyse').stated && sn('noanalyse').rev, 'no analyse right: no correction label from unswept state');
  assert.ok(sn('full').corr && sn('full').rev);
  assert.ok(!JSON.stringify(snap).includes('Sample Z old') || sn('full').rev.earlier[0].t === 'Sample Z old');
  assert.deepEqual(validateSnapshot(snap).filter(e => /time|rev|signal/.test(e)), []);
});

// ---------- B. one shared timestamp rule ----------
test('A3-R4 the publisher-time and observed-time rules, at their edges', () => {
  const pub = '2026-11-25T12:00:00.000Z', now = Date.parse('2026-11-25T14:00:00Z'), iso = ms => new Date(ms).toISOString();
  const pubMs = Date.parse(pub);
  assert.equal(R.validPublisherTime(iso(pubMs + 1), pub, now), iso(pubMs + 1), 'one millisecond after publication');
  assert.equal(R.validPublisherTime(pub, pub, now), null, 'equal to publication: not a later version');
  assert.equal(R.validPublisherTime(iso(pubMs - 1), pub, now), null);
  assert.equal(R.validPublisherTime(iso(now + R.CLOCK_SKEW_MS), pub, now), iso(now + R.CLOCK_SKEW_MS), 'exactly the skew ahead');
  assert.equal(R.validPublisherTime(iso(now + R.CLOCK_SKEW_MS + 1), pub, now), null, 'past the skew');
  assert.equal(R.validPublisherTime('not a time', pub, now), null); assert.equal(R.validPublisherTime('1970-01-01T00:00:01Z', pub, now), null); assert.equal(R.validPublisherTime(undefined, pub, now), null);
  assert.equal(R.validPublisherTime(iso(pubMs + 1), 'garbage', now), null, 'no valid publication time, nothing is valid');
  assert.equal(R.validObservedTime(iso(pubMs - R.PUBLICATION_LEAD_MS), pub, now), iso(pubMs - R.PUBLICATION_LEAD_MS), 'seen up to the admission tolerance before a stated publication time');
  assert.equal(R.validObservedTime(iso(pubMs - R.PUBLICATION_LEAD_MS - 1), pub, now), null);
  assert.equal(R.validObservedTime(iso(now + R.CLOCK_SKEW_MS + 1), pub, now), null);
  assert.equal(R.CLOCK_SKEW_MS, 5 * 60_000); assert.equal(R.PUBLICATION_LEAD_MS, 3_600_000);
});

test('A3-R5 an invalid time in retained state is removed by the sweep and never shown by a snapshot built straight from it', async () => {
  const first = await run(regOf(hist()), rss([{ t: 'Sample A one', l: URL_A, updated: UPDATED }]), emptyState(), NOW - 30 * MIN);
  const b = await run(regOf(hist()), rss([{ t: 'Sample B two', l: URL_A, updated: UPDATED + 60_000 }]), first.state, NOW - 20 * MIN);
  const id = Object.keys(b.state.items)[0];
  const future = new Date(NOW + 3600e3).toISOString(), early = new Date(NOW - 5 * 86400e3).toISOString();
  const bad = clone(b.state); const r = bad.items[id];
  r.stated = future; r.ts = future; r.rev.first.seen = future; r.rev.first.stated = early; r.corr = { kind: 'correction', signal: 'fictional-category@1', seen: future };
  const snap = snapOf(regOf(hist()), bad, { signals: SIG() });
  const it = snap.items[0];
  assert.ok(!('stated' in it) && !('seenAt' in it) && !('corr' in it), 'future publisher, observed and correction times are not shown');
  assert.ok(it.rev && !('seen' in it.rev.earlier[0]) && !('stated' in it.rev.earlier[0]), 'earlier times that fail are dropped; the earlier headline itself stays');
  assert.deepEqual(validateSnapshot(snap).filter(e => /time/.test(e)), []);
  // The validator, given the same invalid times, rejects them.
  const dirty = clone(snap); dirty.items[0].stated = future; dirty.items[0].seenAt = future; dirty.items[0].rev.earlier[0].seen = future; dirty.items[0].rev.earlier[0].stated = early;
  const errs = validateSnapshot(dirty).join('\n');
  assert.match(errs, /publisher time invalid/); assert.match(errs, /observed time invalid/); assert.match(errs, /earlier headline has an invalid observed time/); assert.match(errs, /earlier headline has an invalid publisher time/);
  // The sweep removes them from state, and the other fields stay.
  const swept = (await run(regOf(hist()), rss([]), clone(bad), NOW, { signals: SIG() })).state.items[id];
  assert.ok(!swept.stated && !swept.ts && !swept.corr && !swept.rev.first.seen && !swept.rev.first.stated);
  assert.equal(swept.title, 'Sample B two'); assert.equal(swept.rev.first.t, 'Sample A one');
});

test('A3-R6 a future or pre-publication stated time in the feed is dropped by the collector, and the normaliser and the snapshot use the same function', async () => {
  for (const updated of [NOW + 3600e3, NOW - 3 * 3600e3 - 1, NOW - 3600e3]) {   // publication is NOW - 1 h; the last equals it
    const a = await run(regOf(hist()), rss([{ t: 'Sample A one', l: URL_A, updated }]), emptyState(), NOW);
    assert.ok(!('stated' in Object.values(a.state.items)[0]), `updated ${new Date(updated).toISOString()} dropped`);
  }
  const ok = await run(regOf(hist()), rss([{ t: 'Sample A one', l: URL_A, updated: NOW - 30 * MIN }]), emptyState(), NOW);
  assert.ok(Object.values(ok.state.items)[0].stated);
  const small = await run(regOf(hist()), rss([{ t: 'Sample A one', l: URL_A, updated: NOW + 4 * MIN }]), emptyState(), NOW);
  assert.ok(Object.values(small.state.items)[0].stated, 'within the 5 minute skew');
});

// ---------- C. correction-signal states ----------
const LISTED = (cats, t = 'Sample A one') => rss([{ t, l: URL_A, cats }]);
test('A3-R7 the four cases: not listed, listed without a signal, contradictory, and ambiguous', async () => {
  const sg = R.loadSignals({ version: 1, sources: { hist: [MAP, { ...MAP, id: 'fictional-retraction', values: ['fictional-retraction'], kind: 'retraction' }] } });
  const reg = regOf(hist());
  const a = await run(reg, LISTED(['fictional-correction']), emptyState(), NOW - 40 * MIN, { signals: sg });
  const marked = Object.values(a.state.items)[0].corr;
  // 1. not in a later feed: nothing is implied, the retained mark is neither confirmed nor cleared
  const gone = await run(reg, rss([]), clone(a.state), NOW - 30 * MIN, { signals: sg });
  assert.deepEqual(Object.values(gone.state.items)[0].corr, marked);
  assert.ok(!gone.stats.signalsCleared && !gone.stats.signalsSuppressed);
  // 2. listed again without a marker: the publisher's current listing no longer carries it, so Observable no longer shows it
  const without = await run(reg, LISTED([]), clone(a.state), NOW - 20 * MIN, { signals: sg });
  assert.ok(!('corr' in Object.values(without.state.items)[0])); assert.equal(without.stats.signalsCleared, 1);
  // 3. contradictory copies: suppressed and counted as a conflict, not as a clearing
  const conflict = await run(reg, rss([{ t: 'Sample A one', l: URL_A, cats: ['fictional-correction'] }, { t: 'Sample A one', l: URL_A, cats: ['fictional-retraction'] }]), clone(a.state), NOW - 10 * MIN, { signals: sg });
  assert.ok(!('corr' in Object.values(conflict.state.items)[0])); assert.equal(conflict.stats.signalsConflicting, 1); assert.equal(conflict.stats.signalsSuppressed, 1);
  // 4. one entry carrying both values: ambiguous, suppressed
  const both = await run(reg, LISTED(['fictional-correction', 'fictional-retraction']), clone(a.state), NOW, { signals: sg });
  assert.ok(!('corr' in Object.values(both.state.items)[0])); assert.equal(both.stats.signalsAmbiguous, 1);
  // none of the four ever sets a label from a changed headline, wording or absence
  const reworded = await run(reg, LISTED([], 'Sample B Corrected: sample'), emptyState(), NOW, { signals: sg });
  assert.ok(!('corr' in Object.values(reworded.state.items)[0]));
});

test('A3-R8 an unchanged signal keeps its original observation time; a changed one gets its own', async () => {
  const reg = regOf(hist());
  let st = emptyState(), first;
  for (let i = 0; i < 4; i++) { const r = await run(reg, LISTED(['fictional-correction']), st, NOW - (40 - i * 10) * MIN, { signals: SIG() }); st = r.state; if (i === 0) first = Object.values(st.items)[0].corr.seen; }
  assert.equal(Object.values(st.items)[0].corr.seen, first, 'repeated observations of the same mark do not move the time');
  assert.equal(Date.parse(first), NOW - 40 * MIN);
  const retract = SIG({ ...MAP, kind: 'retraction' });
  const k = await run(reg, LISTED(['fictional-correction']), clone(st), NOW, { signals: retract });
  assert.equal(Object.values(k.state.items)[0].corr.kind, 'retraction'); assert.equal(Object.values(k.state.items)[0].corr.seen, new Date(NOW).toISOString(), 'a different kind: a new observation');
  const v2 = await run(reg, LISTED(['fictional-correction']), clone(st), NOW, { signals: SIG({ ...MAP, version: 2 }) });
  assert.equal(Object.values(v2.state.items)[0].corr.signal, 'fictional-category@2'); assert.equal(Object.values(v2.state.items)[0].corr.seen, new Date(NOW).toISOString(), 'a re-versioned mapping: a new observation');
});

test('A3-R9 matching is exact: case, spacing, Unicode form and near values never match', async () => {
  const sg = SIG({ ...MAP, values: ['Correction', 'fictional-correction'] });
  const hit = async cats => 'corr' in Object.values((await run(regOf(hist()), LISTED(cats), emptyState(), NOW, { signals: sg })).state.items)[0];
  assert.equal(await hit(['Correction']), true); assert.equal(await hit(['fictional-correction']), true);
  for (const v of ['correction', 'CORRECTION', 'Corrections', 'fictional correction', 'fictional‑correction', 'Ｃorrection', 'Correction.', 'fictional-correction-2']) assert.equal(await hit([v]), false, `"${v}" must not match`);
  assert.equal(R.NO_SIGNAL_MAPPINGS.read('hist', ['Correction'], NOW).state, 'none');
  assert.equal(sg.read('hist', ['Correction', 'fictional-correction'], NOW).state, 'signal', 'two values of the SAME mapping are one mapping, not two');
});

test('A3-R10 a mapping must name its purpose, a real source, real dates, exact values used once; an unreviewed, future or expired one is not used', () => {
  const bad = patch => () => R.loadSignals({ version: 1, sources: { hist: [{ ...MAP, ...patch }] } });
  assert.throws(bad({ purpose: undefined }), /purpose/); assert.throws(bad({ purpose: 'analyse' }), /purpose/);
  assert.throws(bad({ field: 'title' }), /category/); assert.throws(bad({ kind: 'note' }), /kind/); assert.throws(bad({ version: 0 }), /version/);
  assert.throws(bad({ values: [] }), /values/); assert.throws(bad({ values: [' padded'] }), /values/); assert.throws(bad({ values: ['x'.repeat(61)] }), /values/);
  assert.throws(bad({ evidence: { ref: 'f', reviewedAt: '2026-13-45' } }), /real date/); assert.throws(bad({ evidence: { ref: '', reviewedAt: '2026-11-20' } }), /evidence/);
  assert.throws(bad({ expires: '2026-02-30' }), /real/); assert.throws(bad({ expires: '2026-11-19' }), /before the evidence/);
  assert.throws(() => R.loadSignals({ version: 1, sources: { hist: [MAP, { ...MAP, id: 'other', kind: 'retraction' }] } }), /already used/, 'one value, two mappings');
  assert.throws(() => R.loadSignals({ version: 1, sources: { hist: [MAP, MAP] } }), /repeated|already used/);
  assert.deepEqual(R.signalSourceProblems(R.loadSignals({ version: 1, sources: { nobody: [MAP] } }), regOf(hist())), ['correction mapping names unknown source nobody']);
  assert.deepEqual(R.signalSourceProblems(SIG(), regOf(hist())), []);
  // evidence not yet reviewed, and a mapping past its expiry, read as 'none' (not as a signal, not as ambiguous)
  assert.equal(SIG({ ...MAP, evidence: { ref: 'f', reviewedAt: '2026-12-31' } }).read('hist', ['fictional-correction'], NOW).state, 'none');
  assert.equal(SIG({ ...MAP, expires: '2026-11-24' }).read('hist', ['fictional-correction'], NOW).state, 'none');
  assert.equal(SIG({ ...MAP, expires: '2026-11-25' }).read('hist', ['fictional-correction'], NOW).state, 'signal', 'the expiry day itself is valid');
  assert.equal(JSON.stringify(R.productionSignals().bySource.size), '0', 'no real-source mapping is enabled');
});

test('A3-R11 a mapping naming a source the register lacks stops the run', async () => {
  const sg = R.loadSignals({ version: 1, sources: { nobody: [MAP] } });
  await assert.rejects(() => run(regOf(hist()), rss([]), emptyState(), NOW, { signals: sg }), /unknown source nobody/);
});

// ---------- D. history truncation ----------
async function seriesOf(titles, start = NOW - 60 * MIN) {
  let st = emptyState();
  for (let i = 0; i < titles.length; i++) st = (await run(regOf(hist()), rss([{ t: titles[i], l: URL_A }]), st, start + i * 5 * MIN)).state;
  return st;
}
test('A3-R12 when previous titles are dropped for the budget, a later revision does not claim a newly retained title is the first recorded', async () => {
  let st = await seriesOf(['Sample A one', 'Sample B two', 'Sample C three']);
  const id = Object.keys(st.items)[0], n0 = st.items[id].rev.n;
  assert.equal(n0, 2);
  const tight = await run(regOf(hist()), rss([]), st, NOW - 30 * MIN, { stateTarget: 200 });
  const r = tight.state.items[id];
  assert.ok(!r.rev && r.hp === n0, 'previous titles dropped; the count is kept as a number, no text');
  assert.equal(r.title, 'Sample C three', 'current data untouched'); assert.equal(tight.stats.historyDropped, 1); assert.equal(tight.stats.stateOverTarget, true);
  assert.ok(!JSON.stringify(tight.state).includes('Sample A one') && !JSON.stringify(tight.state).includes('Sample B two'));
  // a later revision: n continues, the oldest retained title is NOT called the first, and the history is flagged partial
  const next = (await run(regOf(hist()), rss([{ t: 'Sample D four', l: URL_A }]), tight.state, NOW - 20 * MIN)).state.items[id];
  assert.equal(next.rev.n, n0 + 1); assert.equal(next.rev.partial, true); assert.equal(next.rev.first.t, 'Sample C three'); assert.ok(!('hp' in next));
  const snap = snapOf(regOf(hist()), { ...tight.state, items: { [id]: next } });
  assert.equal(snap.items[0].rev.partial, true); assert.ok(snap.items[0].rev.earlier.every(e => e.first === false), 'no earlier headline is called the first recorded');
  assert.deepEqual(validateSnapshot(snap).filter(e => /rev|first|earlier/.test(e)), []);
  const lie = clone(snap); lie.items[0].rev.earlier[0].first = true;
  assert.match(validateSnapshot(lie).join('\n'), /truncated history claims/);
  // partial stays through further revisions; an untouched, never-pruned history is not partial
  const more = (await run(regOf(hist()), rss([{ t: 'Sample E five', l: URL_A }]), clone({ ...tight.state, items: { [id]: next } }), NOW - 10 * MIN)).state.items[id];
  assert.equal(more.rev.partial, true); assert.equal(more.rev.n, n0 + 2);
  const clean = (await seriesOf(['Sample A one', 'Sample B two'])).items; assert.ok(!('partial' in Object.values(clean)[0].rev));
  // without the history right, the count is not kept either
  const gone = await run(regOf(withRights(hist(), { 'headline-history': ST('pending') })), rss([]), clone({ ...tight.state }), NOW, {});
  assert.ok(!('hp' in gone.state.items[id]));
});

test('A3-R13 the budget drops previous titles, then observed times, oldest published first; current data is never dropped, and the hard ceiling is a report, not a lever', async () => {
  const st = await seriesOf(['Sample A one', 'Sample B two', 'Sample C three']);
  const id = Object.keys(st.items)[0];
  const size = o => Buffer.byteLength(JSON.stringify(o));
  const noRev = clone(st); delete noRev.items[id].rev;
  const a = clone(st); R.enforceHistoryBudget(a, size(noRev) + 40);   // room for the pruned record's `hp` count assert.ok(!a.items[id].rev && a.items[id].ts, 'tier 1 was enough: the observed time stays');
  assert.ok(size(a) <= size(noRev) + 40, 'the running total the budget keeps matches the real serialised size');
  const b = clone(st); R.enforceHistoryBudget(b, 10); assert.ok(!b.items[id].rev && !b.items[id].ts && b.items[id].title && b.items[id].url, 'tier 2: observed time goes; title, link and group stay');
  assert.equal(STATE_TARGET_BYTES, 18 * 1024 * 1024); assert.equal(STATE_BYTE_LIMIT, 25 * 1024 * 1024);
  const real = await run(regOf(hist()), rss([]), clone(st), NOW);
  assert.ok(real.stats.stateBytes > 0 && !real.stats.stateOverTarget && !real.stats.stateOverCeiling && !real.stats.historyDropped, 'a small state is untouched');
});

// ---------- E. the corrections wording ----------
test('A3-R14 the old promise of corrected headlines "at the next update" is refused in Observable\'s own copy', () => {
  for (const html of ['<p>If a publisher corrects its report, the change appears at the next update.</p>', '<p>the corrected version appears here at the next update</p>']) assert.ok(findCorrectionPromises(html).length, html);
  assert.deepEqual(findCorrectionPromises('<p data-pub>the change appears at the next update</p>'), [], 'publisher text is exempt');
  const page = readFileSync(new URL('../site/src/pages/story/[id].astro', import.meta.url), 'utf8'), index = readFileSync(new URL('../site/src/pages/corrections/index.astro', import.meta.url), 'utf8');
  for (const t of [page, index]) { assert.ok(!/at the next update/.test(t)); assert.ok(/does not establish that a correction has been made/.test(t)); }
  assert.ok(/Observable displays publisher-marked corrections where supported by the source/.test(page));
});
