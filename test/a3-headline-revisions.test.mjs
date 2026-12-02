// M2A step A3: headline revisions, publisher-stated times and explicit correction signals. Adversarial and fictional only.
// Design: docs/attribution/A3-CORRECTIONS-PROPOSAL.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { collect, emptyState } from '../src/ingest/collect.mjs';
import * as P from '../src/ingest/item-policy.mjs';
import * as R from '../src/ingest/revisions.mjs';
import { validateRegister, RIGHTS as REGISTER_RIGHTS, coverage } from '../src/sources/register.mjs';
import { buildSiteSnapshot } from '../src/site/snapshot.mjs';
import { validateSnapshot } from '../src/site/validate.mjs';
import { renderLive } from '../src/build/render.mjs';
import { findUnapprovedCorrectionWording, checkCorrectionLabels, REVISION_WORDING } from '../src/site/wording.mjs';
import * as W from '../fixtures/site/world.mjs';
import { mkdtempSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const NOW = Date.parse('2026-11-25T14:36:00Z');
const MIN = 60_000;
const src = (id, o = {}) => ({ ...W.makeSource(id, id, { type: 'independent-news', label: 'Fictional', sections: ['uk'], excerpt: true, ...o }), linkHosts: [] });
const hist = () => src('hist', { history: true });
const plain = () => src('plain');
const rss = items => `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>${items.map(i => `<item><title>${i.t}</title><link>${i.l}</link><pubDate>${new Date(i.at ?? NOW - 3600e3).toUTCString()}</pubDate>${i.updated ? `<updated>${new Date(i.updated).toUTCString()}</updated>` : ''}${(i.cats || []).map(c => `<category>${c}</category>`).join('')}<description>fictional summary</description></item>`).join('')}</channel></rss>`;
const URL_A = 'https://hist.example/a';
const feedOf = byId => async s => ({ status: 200, body: Buffer.from(byId[s.id] || rss([])) });
const regOf = (...sources) => ({ ...W.register, sources });
const step = async (register, byId, state, at, extra = {}) => collect({ register, state, fetchSource: feedOf(byId), now: at, itemPolicy: P.NO_ITEM_POLICY, signals: R.NO_SIGNAL_MAPPINGS, ...extra });
// A series of runs, ten minutes apart, each listing the item under the next title.
async function series(titles, { source = hist, url = URL_A, state = emptyState(), start = NOW - 50 * MIN, extra = {} } = {}) {
  const sid = source().id; let st = state, last;
  for (let i = 0; i < titles.length; i++) { last = await step(regOf(source()), { [sid]: rss([{ t: titles[i], l: url.replace('hist', sid) }]) }, st, start + i * 10 * MIN, extra); st = last.state; }
  return { state: st, last, rec: Object.values(st.items)[0] };
}
const titlesIn = rec => JSON.stringify(rec).match(/Sample [A-Z]\b/g) || [];

// ---------- the current headline ----------
test('A3-1 the current headline follows the publisher exactly, with no history right: nothing earlier is kept anywhere', async () => {
  const { state, last } = await series(['Sample A original wording', 'Sample B new wording'], { source: plain });
  const rec = Object.values(state.items)[0];
  assert.equal(rec.title, 'Sample B new wording');
  assert.equal(last.stats.titleUpdates, 1);
  assert.ok(!('rev' in rec) && !('ts' in rec), 'no previous wording, no observed time');
  assert.ok(!JSON.stringify(state).includes('original wording'), 'the earlier title is nowhere in state');
  assert.equal(last.stats.newItems, 0); assert.equal(last.stats.duplicates, 1);
});

test('A3-2 with the history right, the first change keeps the earlier wording and the time it was recorded', async () => {
  const { rec } = await series(['Sample A original wording', 'Sample B new wording']);
  assert.equal(rec.title, 'Sample B new wording');
  assert.equal(rec.rev.n, 1);
  assert.equal(rec.rev.first.t, 'Sample A original wording');
  assert.deepEqual(rec.rev.recent, []);
  assert.ok(rec.rev.first.seen && Date.parse(rec.rev.first.seen) < Date.parse(rec.ts), 'observed times, earlier then later');
});

test('A3-3 five changes keep at most five titles in all: the current, the first, and three others; the first is never repeated', async () => {
  const titles = ['Sample A one', 'Sample B two', 'Sample C three', 'Sample D four', 'Sample E five', 'Sample F six'];
  const { rec } = await series(titles);
  assert.equal(rec.title, 'Sample F six');
  assert.equal(rec.rev.n, 5);
  assert.equal(rec.rev.first.t, 'Sample A one');
  assert.deepEqual(rec.rev.recent.map(e => e.t), ['Sample C three', 'Sample D four', 'Sample E five'], 'the three most recent previous titles, oldest first');
  const kept = [rec.title, rec.rev.first.t, ...rec.rev.recent.map(e => e.t)];
  assert.equal(new Set(kept).size, 5); assert.ok(kept.length <= 5);
});

test('A3-4 a title that comes back is not kept twice, and the current title is never listed as earlier', async () => {
  const { rec } = await series(['Sample A one', 'Sample B two', 'Sample A one', 'Sample C three', 'Sample A one']);
  assert.equal(rec.title, 'Sample A one');
  const listed = [rec.rev.first.t, ...rec.rev.recent.map(e => e.t)];
  assert.equal(new Set(listed.map(R.titleKey)).size, listed.length, 'no title twice');
  assert.ok(!rec.rev.recent.some(e => R.titleKey(e.t) === R.titleKey(rec.title)), 'the current title is not among the recent previous ones');
});

test('A3-5 a change that disappears under normalisation updates the current headline silently and is not a revision', async () => {
  for (const [a, b] of [['Sample Heading here', 'SAMPLE HEADING HERE'], ['Sample  Heading   here', 'Sample Heading here'], ['Sample Heading , here', 'Sample Heading, here'], ['Sample Café here', 'Sample Café here']]) {
    const { rec } = await series([a, b]);
    assert.equal(rec.title, b, 'the displayed headline is exactly the publisher\'s present wording');
    assert.ok(!rec.rev, `no revision for "${a}" -> "${b}"`);
  }
});

test('A3-6 replaying the same feed changes nothing, and a flip-flop within a run cannot fill the record', async () => {
  const one = await series(['Sample A one', 'Sample B two']);
  const again = await step(regOf(hist()), { hist: rss([{ t: 'Sample B two', l: URL_A }]) }, one.state, NOW);
  assert.deepEqual(Object.values(again.state.items)[0], one.rec, 'identical replay: byte for byte');
  // A hostile feed lists the same URL under two titles in one run: the copies disagree, so nothing changes.
  const both = await step(regOf(hist()), { hist: rss([{ t: 'Sample X flip', l: URL_A }, { t: 'Sample Y flop', l: URL_A }]) }, one.state, NOW + MIN);
  assert.deepEqual(Object.values(both.state.items)[0], one.rec, 'disagreeing copies change nothing');
  const rev = await step(regOf(hist()), { hist: rss([{ t: 'Sample Y flop', l: URL_A }, { t: 'Sample X flip', l: URL_A }]) }, one.state, NOW + MIN);
  assert.deepEqual(Object.values(rev.state.items)[0], one.rec, 'and in the other order too');
});

// ---------- times ----------
test('A3-7 a publisher-stated time is kept only if valid: after publication, not in the future; observed times are separate', async () => {
  const pub = NOW - 3 * 3600e3;
  const at = (updated) => step(regOf(hist()), { hist: rss([{ t: 'Sample A one', l: URL_A, at: pub, updated }]) }, emptyState(), NOW).then(r => Object.values(r.state.items)[0]);
  assert.equal((await at(NOW - 3600e3)).stated, new Date(NOW - 3600e3).toISOString());
  for (const [label, u] of [['before publication', pub - 3600e3], ['equal to publication', pub], ['in the future', NOW + 3600e3], ['unparseable', 'not a date']]) {
    const body = rss([{ t: 'Sample A one', l: URL_A, at: pub }]).replace('<description>', `<updated>${label === 'unparseable' ? u : new Date(u).toUTCString()}</updated><description>`);
    const r = await step(regOf(hist()), { hist: body }, emptyState(), NOW);
    assert.ok(!('stated' in Object.values(r.state.items)[0]), `stated dropped: ${label}`);
  }
  const rec = await at(NOW - 3600e3);
  assert.ok(rec.ts && rec.ts !== rec.stated, 'the observed time is a different field');
  // The stated time described the previous version: a new title with no stated time clears it.
  const next = await step(regOf(hist()), { hist: rss([{ t: 'Sample B two', l: URL_A, at: pub }]) }, (await step(regOf(hist()), { hist: rss([{ t: 'Sample A one', l: URL_A, at: pub, updated: NOW - 3600e3 }]) }, emptyState(), NOW - 20 * MIN)).state, NOW);
  assert.ok(!('stated' in Object.values(next.state.items)[0]));
});

// ---------- no inference ----------
test('A3-8 wording is never read for meaning, and a missing item changes nothing', async () => {
  const { rec, state } = await series(['Sample A one', 'Correction: Sample A one', 'RETRACTED Sample A one']);
  assert.ok(!('corr' in rec), 'wording that looks like a correction produces no signal');
  assert.equal(rec.title, 'RETRACTED Sample A one');
  const gone = await step(regOf(hist()), { hist: rss([]) }, state, NOW);
  assert.deepEqual(Object.values(gone.state.items)[0], rec, 'an item that leaves the feed is not marked, withdrawn or changed');
  const unlisted = await step(regOf(hist()), { hist: rss([{ t: 'Sample Z other', l: 'https://hist.example/other' }]) }, state, NOW);
  assert.deepEqual(unlisted.state.items[rec.id], rec);
});

test('A3-9 a changed URL is a new item; the two are not linked as one article revised', async () => {
  const a = await step(regOf(hist()), { hist: rss([{ t: 'Sample A one', l: URL_A }]) }, emptyState(), NOW - 20 * MIN);
  const b = await step(regOf(hist()), { hist: rss([{ t: 'Sample A one revised', l: 'https://hist.example/a-moved' }]) }, a.state, NOW);
  assert.equal(Object.keys(b.state.items).length, 2);
  assert.ok(Object.values(b.state.items).every(r => !r.rev));
});

// ---------- correction signals ----------
const MAP = { id: 'fictional-category', version: 1, purpose: R.SIGNAL_PURPOSE, field: 'category', values: ['fictional-correction'], kind: 'correction', evidence: { ref: 'fixture', reviewedAt: '2026-11-20' } };
const SIG = (m = MAP) => R.loadSignals({ version: 1, sources: { hist: [m] } });
const listing = (cats, t = 'Sample A one') => rss([{ t, l: URL_A, cats }]);
test('A3-10 a signal appears only from a reviewed mapping, follows the latest listing, and is never inferred', async () => {
  const sg = SIG(), reg = regOf(hist());
  const a = await step(reg, { hist: listing(['fictional-correction']) }, emptyState(), NOW - 30 * MIN, { signals: sg });
  assert.equal(Object.values(a.state.items)[0].corr.kind, 'correction');
  assert.equal(Object.values(a.state.items)[0].corr.signal, 'fictional-category@1');
  // an unlisted item keeps its record unchanged (unconfirmed, not cleared, not refreshed)
  const unlisted = await step(reg, { hist: rss([]) }, a.state, NOW - 20 * MIN, { signals: sg });
  assert.deepEqual(Object.values(unlisted.state.items)[0].corr, Object.values(a.state.items)[0].corr);
  // a later listing without the value drops it
  const b = await step(reg, { hist: listing(['sport']) }, a.state, NOW - 10 * MIN, { signals: sg });
  assert.ok(!('corr' in Object.values(b.state.items)[0]));
  // no mapping, no signal
  const none = await step(reg, { hist: listing(['fictional-correction']) }, emptyState(), NOW, { signals: R.NO_SIGNAL_MAPPINGS });
  assert.ok(!('corr' in Object.values(none.state.items)[0]));
  // a value in a different field is not read (the mapping reads category only); a near value does not match
  const near = await step(reg, { hist: listing(['fictional-corrections', 'correction']) }, emptyState(), NOW, { signals: sg });
  assert.ok(!('corr' in Object.values(near.state.items)[0]));
});

test('A3-11 a stored signal is dropped when its mapping is withdrawn, expired, changed or unevidenced, or the headline right is gone', async () => {
  const reg = regOf(hist());
  const a = await step(reg, { hist: listing(['fictional-correction']) }, emptyState(), NOW - 30 * MIN, { signals: SIG() });
  const id = Object.keys(a.state.items)[0];
  const sweep = (signals, register = reg) => step(register, { hist: rss([]) }, clone(a.state), NOW, { signals }).then(r => r.state.items[id]);
  assert.ok((await sweep(SIG())).corr, 'control: still supported');
  assert.ok(!(await sweep(R.NO_SIGNAL_MAPPINGS)).corr, 'mapping withdrawn');
  assert.ok(!(await sweep(SIG({ ...MAP, expires: '2026-11-24' }))).corr, 'mapping expired');
  assert.ok((await sweep(SIG({ ...MAP, expires: '2026-11-25' }))).corr, 'the expiry day itself is valid');
  assert.ok(!(await sweep(SIG({ ...MAP, version: 2 }))).corr, 'mapping changed (version): the stored value is not evidence under the new one');
  assert.ok(!(await sweep(SIG({ ...MAP, kind: 'retraction' }))).corr, 'mapping now says something else');
  assert.ok(!(await sweep(SIG({ ...MAP, evidence: { ref: 'fixture', reviewedAt: '2026-12-31' } }))).corr, 'evidence dated in the future');
  const noHeadline = { ...W.register, sources: [{ ...hist(), rights: { ...hist().rights, headline: { status: 'pending', basis: 'none', clause: 'x' }, group: { status: 'confirmed', basis: 'synthetic fixture', clause: 'x' } } }] };
  const r = await sweep(SIG(), noHeadline);
  assert.ok(!r.corr && !r.stated && !r.rev, 'without the headline right nothing displayable remains');
  assert.throws(() => R.loadSignals({ version: 1, sources: { hist: [{ ...MAP, evidence: undefined }] } }), /evidence/);
  assert.throws(() => R.loadSignals({ version: 1, sources: { hist: [{ ...MAP, field: 'title' }] } }), /category/);
});

test('A3-12 two copies that disagree about a signal remove a retained one and set none, in either order; a copy naming both kinds carries neither', async () => {
  const sg = R.loadSignals({ version: 1, sources: { hist: [MAP, { ...MAP, id: 'fictional-retraction', values: ['fictional-retraction'], kind: 'retraction' }] } });
  const reg = regOf(hist());
  const a = await step(reg, { hist: listing(['fictional-correction']) }, emptyState(), NOW - 30 * MIN, { signals: sg });
  assert.ok(Object.values(a.state.items)[0].corr, 'control: the signal was set');
  for (const items of [[{ t: 'Sample A one', l: URL_A, cats: ['fictional-correction'] }, { t: 'Sample A one', l: URL_A, cats: [] }], [{ t: 'Sample A one', l: URL_A, cats: [] }, { t: 'Sample A one', l: URL_A, cats: ['fictional-correction'] }]]) {
    const r = await step(reg, { hist: rss(items) }, clone(a.state), NOW, { signals: sg });
    assert.ok(!('corr' in Object.values(r.state.items)[0]), 'contradictory current evidence: no label, whichever copy came first');
    assert.equal(r.stats.signalsSuppressed, 1); assert.equal(r.stats.signalsConflicting, 1);
  }
  const both = await step(reg, { hist: listing(['fictional-correction', 'fictional-retraction']) }, emptyState(), NOW, { signals: sg });
  assert.ok(!('corr' in Object.values(both.state.items)[0]));
  assert.equal(both.stats.signalsAmbiguous, 1);
});

test('A3-13 production configuration: no source has a signal mapping, and no source has the history right', () => {
  assert.deepEqual(R.productionSignals().bySource.size, 0);
  const reg = JSON.parse(readFileSync(new URL('../config/sources.json', import.meta.url), 'utf8'));
  assert.deepEqual(reg.sources.filter(s => 'headline-history' in s.rights).map(s => s.id), [], 'absent for every existing source');
  const pol = JSON.parse(readFileSync(new URL('../config/item-policy.json', import.meta.url), 'utf8'));
  assert.ok(!JSON.stringify(pol).includes('headline-history'), 'and for every existing profile');
  assert.deepEqual(validateRegister(reg).errors, []);
});

// ---------- the right: separate, never broadening ----------
const clone = x => JSON.parse(JSON.stringify(x));
const withRights = (source, patch) => ({ ...source, rights: { ...source.rights, ...patch } });
const ST = (status) => ({ status, basis: status === 'confirmed' ? 'synthetic fixture' : 'none', clause: 'x' });
test('A3-14 the right is optional in the register, is not one of the register rights, and counts for nothing in readiness or coverage', () => {
  assert.ok(!REGISTER_RIGHTS.includes('headline-history') && !P.RIGHTS.includes('headline-history'));
  const reg = JSON.parse(readFileSync(new URL('../config/sources.json', import.meta.url), 'utf8'));
  const before = JSON.stringify(coverage(reg));
  const withIt = clone(reg); for (const s of withIt.sources) if (s.rights.headline.status === 'confirmed') s.rights['headline-history'] = { status: 'confirmed', basis: 'open-licence', clause: 'fictional' };
  assert.deepEqual(validateRegister(withIt).errors, [], 'a confirmed right with a basis validates');
  assert.equal(JSON.stringify(coverage(withIt)), before, 'coverage is identical with the right present on every source');
  const bad = clone(reg); bad.sources[0].rights['headline-history'] = { status: 'confirmed', basis: 'none', clause: 'x' };
  assert.match(validateRegister(bad).errors.join(), /confirmed-without-basis/);
  const noHeadline = clone(reg); const s0 = noHeadline.sources.find(s => s.rights.headline.status !== 'confirmed'); s0.rights['headline-history'] = { status: 'confirmed', basis: 'open-licence', clause: 'x' };
  assert.match(validateRegister(noHeadline).errors.join(), /history-without-headline/, 'history cannot be confirmed where headline is not');
  assert.deepEqual(P.RIGHTS, ['fetch', 'analyse', 'group', 'headline', 'excerpt', 'images', 'embed'], 'the A4 right list is unchanged');
});

test('A3-15 effective history is the lesser of source and profile, and absent whenever headline or fetch is not effective', () => {
  const allow = (id, rights) => ({ id, match: [id], action: 'allow', rights, evidence: { ref: 'fixture', reviewedAt: '2026-11-20' } });
  const FULL = { fetch: 'confirmed', analyse: 'confirmed', group: 'confirmed', headline: 'confirmed', excerpt: 'confirmed' };
  const policy = P.loadItemPolicy({ version: 1, sources: { portal: { requires: 'profile', organisation: { from: 'author', status: 'resolved', evidence: 'fictional' }, profiles: [allow('both', { ...FULL, 'headline-history': 'confirmed' }), allow('none', FULL), allow('nohead', { fetch: 'confirmed', analyse: 'confirmed', group: 'confirmed', 'headline-history': 'confirmed' })] } } });
  const base = src('portal', { type: 'government', history: true });
  const eff = (source, org) => { const h = P.effectiveHistory({ source, decision: P.decideItem({ source, org: [org], orgFrom: 'author', policy }), policy }); return h === 'confirmed' ? h : 'absent'; };
  assert.equal(eff(base, 'both'), 'confirmed');
  assert.equal(eff(base, 'none'), 'absent', 'a profile that does not name the right gives none, even where the source has it');
  assert.equal(eff(base, 'nohead'), 'absent', 'effective headline absent: no history');
  assert.equal(eff(src('portal', { type: 'government' }), 'both'), 'absent', 'a profile cannot grant what the source does not have');
  assert.equal(eff(withRights(base, { headline: ST('pending') }), 'both'), 'absent');
  assert.equal(eff(withRights(base, { fetch: ST('pending') }), 'both'), 'absent');
  assert.equal(eff(withRights(base, { 'headline-history': ST('pending') }), 'both'), 'absent');
  assert.equal(P.effectiveHistory({ source: base, decision: P.decideItem({ source: base, org: ['agency of nothing'], orgFrom: 'author', policy }), policy }), 'absent', 'an excluded item has none');
  assert.throws(() => P.loadItemPolicy({ version: 1, sources: { portal: { requires: 'profile', organisation: { from: 'author', status: 'resolved', evidence: 'x' }, profiles: [allow('x', { fetch: 'confirmed', 'headline-hist': 'confirmed' })] } } }), /not a register right/, 'a right the register does not know is still refused');
});

test('A3-16 withdrawing history alone drops previous titles but keeps the headline, grouping and signal; withdrawing headline or group has its own effect', async () => {
  const sg = SIG();
  const first = await series(['Sample A one', 'Sample B two'], { extra: { signals: sg } });
  let st = first.state; const id = Object.keys(st.items)[0];
  // add a signal
  st = (await step(regOf(hist()), { hist: listing(['fictional-correction'], 'Sample B two') }, st, NOW - 5 * MIN, { signals: sg })).state;
  const before = st.items[id]; assert.ok(before.rev && before.corr && before.sh && before.groupId);
  const sweepWith = (patch) => step(regOf(withRights(hist(), patch)), { hist: rss([]) }, clone(st), NOW, { signals: sg }).then(r => r.state.items[id]);
  const h = await sweepWith({ 'headline-history': ST('pending') });
  assert.ok(!h.rev && !h.ts, 'previous titles gone at the next sweep');
  assert.equal(h.title, 'Sample B two'); assert.ok(h.corr, 'the signal is a separate permission and stays'); assert.equal(h.sh, before.sh); assert.equal(h.groupId, before.groupId);
  const g = await sweepWith({ group: ST('pending') });
  assert.ok(g.rev && g.corr, 'group withdrawn: history and signal unaffected'); assert.ok(!g.sh, 'but the fingerprint is gone'); assert.notEqual(g.groupId, before.groupId);
  assert.ok(JSON.stringify(g).includes('Sample A one'), 'the previous title is still held under the history right');
  const hd = await sweepWith({ headline: ST('pending'), excerpt: ST('pending') });
  assert.ok(!hd.rev && !hd.corr && !hd.stated && hd.sh, 'headline withdrawn: previous titles and signal dropped; the stored fingerprint stays only for grouping');
  assert.equal(hd.title, 'Sample B two', 'the title stays only because grouping still needs it, and is never displayed without the headline right');
  const gone = await step(regOf(withRights(hist(), { fetch: ST('pending') })), { hist: rss([]) }, clone(st), NOW, { signals: sg });
  assert.deepEqual(gone.state.items, {}, 'fetch withdrawn: the item and everything with it');
  assert.ok(!JSON.stringify(gone.state).includes('Sample A one'));
});

test('A3-17 a previous title of an item whose history right was withdrawn is not shown from a snapshot built straight from retained state', async () => {
  const { state } = await series(['Sample A one', 'Sample B two']);
  const taxonomy = JSON.parse(readFileSync(new URL('../config/taxonomy.json', import.meta.url), 'utf8')), library = JSON.parse(readFileSync(new URL('../fixtures/site/library.json', import.meta.url), 'utf8'));
  const mk = reg => buildSiteSnapshot({ register: reg, state: clone(state), taxonomy, library, now: NOW, synthetic: false, itemPolicy: P.NO_ITEM_POLICY, signals: R.NO_SIGNAL_MAPPINGS });
  const withHistory = mk(regOf(hist()));
  assert.equal(withHistory.items[0].rev.earlier[0].t, 'Sample A one');
  assert.equal(withHistory.items[0].rev.earlier[0].first, true);
  assert.ok(withHistory.items[0].seenAt);
  const without = mk(regOf(withRights(hist(), { 'headline-history': ST('pending') })));
  assert.ok(!('rev' in without.items[0]) && !('seenAt' in without.items[0]));
  assert.ok(!JSON.stringify(without).includes('Sample A one'), 'no trace of the earlier title in the snapshot');
  const noHead = mk(regOf(withRights(hist(), { headline: ST('pending'), excerpt: ST('pending') })));
  assert.equal(noHead.items.length, 0);
  assert.ok(!JSON.stringify(noHead).includes('Sample B two') && !JSON.stringify(noHead).includes('Sample A one'));
});

test('A3-18 the M0 renderer shows only the current headline: previous titles never appear, with or without the right', async () => {
  const { state } = await series(['Sample A one', 'Sample B two']);
  const out = mkdtempSync(join(tmpdir(), 'a3-'));
  renderLive(clone(state), regOf(hist()), out, NOW, P.NO_ITEM_POLICY);
  const all = readdirSync(out, { recursive: true }).filter(f => f.endsWith('.html')).map(f => readFileSync(join(out, f), 'utf8')).join('\n');
  assert.ok(all.includes('Sample B two')); assert.ok(!all.includes('Sample A one'));
});

test('A3-19 snapshot validation rejects previous titles without the right, too many, duplicates, the current one, and malformed times and signals', async () => {
  const { state } = await series(['Sample A one', 'Sample B two']);
  const taxonomy = JSON.parse(readFileSync(new URL('../config/taxonomy.json', import.meta.url), 'utf8')), library = JSON.parse(readFileSync(new URL('../fixtures/site/library.json', import.meta.url), 'utf8'));
  const snap = buildSiteSnapshot({ register: regOf(hist()), state: clone(state), taxonomy, library, now: NOW, synthetic: false, itemPolicy: P.NO_ITEM_POLICY, signals: R.NO_SIGNAL_MAPPINGS });
  const errs = f => { const s = clone(snap); f(s); return validateSnapshot(s).join('\n'); };
  assert.deepEqual(validateSnapshot(snap).filter(e => /rev|earlier|observed|stated|signal/.test(e)), []);
  assert.match(errs(s => { s.sources[0].history = false; }), /without a history right/);
  assert.match(errs(s => { s.items[0].rev.earlier = Array.from({ length: 5 }, (_, i) => ({ t: `Sample ${i}`, first: false })); }), /earlier headlines/);
  assert.match(errs(s => { s.items[0].rev.earlier.push({ ...s.items[0].rev.earlier[0] }); }), /twice/);
  assert.match(errs(s => { s.items[0].rev.earlier[0].t = s.items[0].title; }), /equals the current/);
  assert.match(errs(s => { s.items[0].seenAt = 'yesterday'; }), /observed time/);
  assert.match(errs(s => { s.items[0].stated = '1999-01-01T00:00:00.000Z'; }), /publisher time/);
  assert.match(errs(s => { s.items[0].corr = { kind: 'correction', seen: s.generatedAt }; }), /without a reviewed mapping/);
  assert.match(errs(s => { s.sources[0].history = false; delete s.items[0].rev; s.items[0].seenAt = s.generatedAt; }), /observed time without a history right/);
});

test('A3-20 a title change never regroups: the stored fingerprint and group id stay', async () => {
  const { state } = await series(['Sample A one', 'Sample B two']);
  const first = await series(['Sample A one']);
  const a = Object.values(first.state.items)[0], b = Object.values(state.items)[0];
  assert.equal(b.sh, a.sh); assert.equal(b.groupId, a.groupId);
});

test('A3-21 the policy path refreshes a stored item too, under the profile\'s own history right', async () => {
  const allow = (id, rights) => ({ id, match: [id], action: 'allow', rights, evidence: { ref: 'fixture', reviewedAt: '2026-11-20' } });
  const FULL = { fetch: 'confirmed', analyse: 'confirmed', group: 'confirmed', headline: 'confirmed', excerpt: 'confirmed' };
  const policy = P.loadItemPolicy({ version: 1, sources: { portal: { requires: 'profile', organisation: { from: 'author', status: 'resolved', evidence: 'fictional' }, profiles: [allow('dept-h', { ...FULL, 'headline-history': 'confirmed' }), allow('dept-n', FULL)] } } });
  const source = () => ({ ...src('portal', { type: 'government', history: true }), linkHosts: [] });
  const list = (author, t) => `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title><item><title>${t}</title><link>https://portal.example/${author}</link><pubDate>${new Date(NOW - 3600e3).toUTCString()}</pubDate><author>${author}</author><description>x</description></item></channel></rss>`;
  const both = (t) => list('dept-h', t).replace('</channel>', list('dept-n', t).match(/<item>[\s\S]*<\/item>/)[0] + '</channel>');
  let st = emptyState();
  for (const [i, t] of ['Sample A one', 'Sample B two'].entries()) st = (await collect({ register: regOf(source()), state: st, fetchSource: async () => ({ status: 200, body: Buffer.from(both(t)) }), now: NOW - (2 - i) * 10 * MIN, itemPolicy: policy, signals: R.NO_SIGNAL_MAPPINGS })).state;
  const byUrl = u => Object.values(st.items).find(r => r.url.endsWith(u));
  assert.equal(byUrl('dept-h').title, 'Sample B two'); assert.equal(byUrl('dept-n').title, 'Sample B two');
  assert.ok(byUrl('dept-h').rev, 'the profile with the right keeps previous wording');
  assert.ok(!byUrl('dept-n').rev && !JSON.stringify(byUrl('dept-n')).includes('Sample A one'), 'the profile without it keeps none, though the source has the right');
});

// ---------- budget ----------
test('A3-22 a hostile feed in which every item changes every run stays under the state limit; if a limit would be exceeded previous titles go first', async () => {
  let st = emptyState(), last; const N = 300;
  const items = k => Array.from({ length: N }, (_, i) => ({ t: `Sample ${'x'.repeat(280)} ${k} ${i}`, l: `https://hist.example/p${i}`, at: NOW - 3600e3 }));
  for (let k = 0; k < 8; k++) { last = await step(regOf(hist()), { hist: rss(items(k)) }, st, NOW - (8 - k) * MIN); st = last.state; }
  const size = Buffer.byteLength(JSON.stringify(st));
  assert.ok(size < 25 * 1024 * 1024, `state ${size} bytes under the limit`);
  const perItem = Object.values(st.items).map(r => Buffer.byteLength(JSON.stringify(r)));
  assert.ok(Math.max(...perItem) < 2200, `a hostile item stays under about 2 kB (${Math.max(...perItem)})`);
  assert.ok(Object.values(st.items).every(r => r.rev.n === 7 && r.rev.recent.length === 3));
  // With a limit that cannot hold the history, previous titles are dropped (oldest published first); current data never is.
  const tight = clone(st); const titles = Object.values(tight.items).map(r => r.title);
  const dropped = R.enforceHistoryBudget(tight, Buffer.byteLength(JSON.stringify(tight)) - 50_000);
  assert.ok(dropped > 0 && dropped < N);
  assert.deepEqual(Object.values(tight.items).map(r => r.title), titles, 'current headlines untouched');
  const all = clone(st); R.enforceHistoryBudget(all, 1000);
  assert.ok(Object.values(all.items).every(r => !r.rev && r.title), 'under an impossible limit every previous title goes and every current one stays');
});

// ---------- wording ----------
test('A3-23 Observable\'s own copy asserts a correction only inside the fixed templates, and the templates are the only wording', () => {
  assert.deepEqual(findUnapprovedCorrectionWording('<p>The report was corrected.</p>'), ['corrected']);
  assert.deepEqual(findUnapprovedCorrectionWording('<p>amended</p>'), ['amended']);
  assert.deepEqual(findUnapprovedCorrectionWording('<p data-pub>“Corrected: sample”</p>'), [], 'publisher text is exempt');
  assert.deepEqual(findUnapprovedCorrectionWording(`<p><span data-tpl="correction-signal">${REVISION_WORDING.correction}</span></p>`), []);
  assert.deepEqual(checkCorrectionLabels(`<span data-tpl="correction-signal">${REVISION_WORDING.retraction}</span>`), []);
  assert.match(checkCorrectionLabels('<span data-tpl="correction-signal">Observable found an error.</span>').join(), /unapproved wording/);
  for (const t of [REVISION_WORDING.correction, REVISION_WORDING.retraction]) assert.ok(!/check|verif|confirm|found/i.test(t), 'no claim that anything was checked');
});

test('A3-24 titleKey: what counts as the same wording', () => {
  const same = [['A  B', 'a b'], ['Hello , world', 'Hello, world'], ['Ｈｅｌｌｏ', 'Hello'], ['x ( y )', 'x (y)']];
  for (const [a, b] of same) assert.equal(R.titleKey(a), R.titleKey(b), `${a} == ${b}`);
  for (const [a, b] of [['Hello world', 'Hello world!'], ['Not guilty', 'Guilty'], ['A', 'B']]) assert.notEqual(R.titleKey(a), R.titleKey(b), `${a} != ${b}`);
});
