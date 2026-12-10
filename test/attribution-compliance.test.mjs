// Source attribution and permission compliance (2 December 2026): documentary holds that readiness can see, source-configured
// attribution requirements that fail closed, and the NASA register correction proposal. Fictional publishers and feeds only;
// the real register is read only to check that the production holds and the Global Voices block are consistent with it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { collect, emptyState } from '../src/ingest/collect.mjs';
import * as P from '../src/ingest/item-policy.mjs';
import * as R from '../src/ingest/revisions.mjs';
import { parseFeed, bylineOf } from '../src/ingest/feed.mjs';
import { buildSiteSnapshot } from '../src/site/snapshot.mjs';
import { validateSnapshot } from '../src/site/validate.mjs';
import { validateRegister } from '../src/sources/register.mjs';
import { readiness } from '../src/sources/readiness.mjs';
import { validateHolds, applyHolds, holdReport, NO_HOLDS, productionHolds } from '../src/sources/holds.mjs';
import { creditFor, needsByline, attributionProblems } from '../src/sources/attribution.mjs';
import * as W from '../fixtures/site/world.mjs';

const json = p => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const REAL = json('config/sources.json'), TAX = json('config/taxonomy.json'), LIB = json('fixtures/site/library.json');
const NOW = Date.parse('2026-11-25T14:36:00Z');
const clone = x => JSON.parse(JSON.stringify(x));
const ATT = {
  version: 1, basis: 'Fictional licence terms for tests.', reviewedAt: '2026-12-02', publisherCredit: 'Fictional Wire', originalLink: true,
  licence: { name: 'Fictional Attribution Licence 1.0', url: 'https://licences.example/fal/1.0/' },
  author: { required: true, party: 'item-author', onMissing: 'omit-item' }, notices: ['Fictional notice: content under FAL 1.0 unless stated.'],
  modification: { shortened: 'Shortened by Observable.', plainText: 'Reduced to plain text by Observable.' }, noEndorsement: 'Observable is not endorsed by Fictional Wire.',
};
const mk = (id, o = {}, att = ATT) => ({ ...W.makeSource(id, id, { type: 'independent-news', label: 'Fictional', sections: ['uk'], excerpt: true, ...o }), linkHosts: [], licence: { id: 'FAL-1.0', url: 'https://licences.example/fal/1.0/' }, ...(att ? { attribution: att } : {}) });
const regOf = (...sources) => ({ ...W.register, sources });
const rssItem = i => `<item><title>${i.t}</title><link>${i.l}</link><pubDate>${new Date(i.at ?? NOW - 3600e3).toUTCString()}</pubDate>${i.creator !== undefined ? `<dc:creator>${i.creator}</dc:creator>` : ''}${i.author !== undefined ? `<author>${i.author}</author>` : ''}<description>${i.d || 'fictional summary'}</description></item>`;
const rss = items => `<?xml version="1.0"?><rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><title>t</title>${items.map(rssItem).join('')}</channel></rss>`;
const run = (register, body, state, at, extra = {}) => collect({ register, state, fetchSource: async () => ({ status: 200, body: Buffer.from(body) }), now: at, itemPolicy: P.NO_ITEM_POLICY, signals: R.NO_SIGNAL_MAPPINGS, holds: NO_HOLDS, ...extra });
const snapOf = (register, state, extra = {}) => buildSiteSnapshot({ register, state: clone(state), taxonomy: TAX, library: LIB, now: NOW, synthetic: false, itemPolicy: P.NO_ITEM_POLICY, signals: R.NO_SIGNAL_MAPPINGS, holds: NO_HOLDS, ...extra });
let HOST = 'wire';
const U = n => `https://${HOST}.example/${n}`;

// ---------- holds ----------
test('HOLD-1 the production holds validate against the production register and are not redundant', () => {
  const v = validateHolds(productionHolds(), REAL);
  assert.deepEqual(v.errors, []);
  assert.deepEqual(productionHolds().holds.map(h => h.source), ['global-voices'], 'only the Global Voices hold remains; the NASA hold was removed in the same change that narrowed its register rights');
});

test('HOLD-2 a hold can only narrow: unknown sources, duplicates, redundant holds and unknown fields are rejected', () => {
  const base = clone(productionHolds());
  const bad = f => { const h = clone(base); f(h); return validateHolds(h, REAL).errors.join('|'); };
  assert.match(bad(h => { h.holds[0].source = 'no-such-source'; }), /unknown-source/);
  assert.match(bad(h => { h.holds.push(clone(h.holds[0])); }), /duplicate-hold-id|right-held-twice/);
  assert.match(bad(h => { h.holds[0].extra = 1; }), /unexpected-field/);
  assert.match(bad(h => { h.holds[0].rights = []; }), /min-items/);
  assert.match(bad(h => { h.holds[0].rights = ['images']; }), /redundant-hold/);        // the register records images as not-permitted: nothing to hold
  assert.match(bad(h => { h.holds[0].kind = 'upgrade'; }), /const|enum|type/);
  const r = clone(REAL); r.sources.find(s => s.id === 'global-voices').rights.fetch.status = 'pending'; r.sources.find(s => s.id === 'global-voices').rights.fetch.basis = 'none';
  assert.match(validateHolds(productionHolds(), r).errors.join('|'), /redundant-hold.*fetch/, 'once the register records a right as pending the hold on it is redundant');
  // The retired NASA hold would now be redundant: the register itself records every text right as pending.
  const nasaHold = { ...clone(base), holds: [{ ...clone(base.holds[0]), id: 'hold-nasa-retired', source: 'nasa', rights: ['fetch', 'analyse', 'group', 'headline', 'excerpt'] }] };
  assert.match(validateHolds(nasaHold, REAL).errors.join('|'), /redundant-hold/);
});

test('HOLD-3 applyHolds narrows the held rights only, changes no evidence, mutates nothing and ignores sources a register lacks', () => {
  const before = JSON.stringify(REAL);
  const eff = applyHolds(REAL, productionHolds());
  assert.equal(JSON.stringify(REAL), before);
  const nasa = eff.sources.find(s => s.id === 'nasa'), rec = REAL.sources.find(s => s.id === 'nasa');
  assert.deepEqual(nasa, rec, 'NASA is untouched by holds: its narrowing lives in the register');
  const gv = eff.sources.find(s => s.id === 'global-voices'), gvRec = REAL.sources.find(s => s.id === 'global-voices');
  assert.deepEqual(['fetch', 'excerpt'].map(r => gv.rights[r].status), ['pending', 'pending']);
  assert.deepEqual(['fetch', 'excerpt'].map(r => gvRec.rights[r].status), ['confirmed', 'confirmed'], 'the record is unchanged');
  assert.equal(gv.rights.headline.status, 'confirmed', 'only the held rights change');
  assert.deepEqual(gv.evidence, gvRec.evidence, 'evidence is untouched');
  const small = regOf(mk('only-fictional'));
  assert.equal(applyHolds(small, productionHolds()).sources[0], small.sources[0]);
  const rank = { 'not-permitted': 0, pending: 1, confirmed: 2 };
  for (const e of eff.sources) for (const [k, v] of Object.entries(e.rights)) assert.ok(rank[v.status] <= rank[REAL.sources.find(x => x.id === e.id).rights[k].status], `${e.id}.${k} is never upgraded`);
});

test('HOLD-4 readiness reports recorded, held and effective figures separately; the recorded ones do not move and the effective ones also need renderable credit', () => {
  const opts = { asOf: '2026-12-02', itemPolicy: P.productionItemPolicy() };
  const base = readiness(REAL, TAX, { ...opts, holds: NO_HOLDS, creditRendering: true });
  const held = readiness(REAL, TAX, { ...opts, holds: productionHolds(), creditRendering: true });
  assert.deepEqual(base.held, []);
  assert.deepEqual(held.counts, base.counts, 'recorded counts are identical with and without holds');
  assert.deepEqual(held.purposes.display.eligible, base.purposes.display.eligible);
  assert.equal(held.held.length, productionHolds().holds.length);
  const e = held.effective;
  assert.ok(e, 'effective figures are always present');
  assert.ok(e.counts.displayPermitted < base.counts.displayPermitted, 'effective display eligibility is lower');
  assert.ok(!e.displayEligible.includes('global-voices') && base.purposes.display.eligible.includes('global-voices'));
  assert.ok(e.independent.displayEligible <= base.independent.displayEligible);
  assert.ok(e.counts.excerptsPermitted < base.counts.excerptsPermitted);
  assert.equal(e.gate.displayEligible, 'not-met');
  // With credit rendering off (the production gate as committed until the site checks pass) an attributed source is not usable even if its rights are confirmed.
  const off = readiness(REAL, TAX, { ...opts, holds: NO_HOLDS, creditRendering: false });
  assert.ok(off.effective, 'effective is present without any hold');
  assert.ok(off.effective.counts.displayPermitted <= base.counts.displayPermitted);
  assert.ok(!off.effective.displayEligible.includes('global-voices'));
  assert.deepEqual(off.counts, base.counts, 'recorded counts do not depend on implementation readiness');
});

test('HOLD-5 the live pipeline works from the effective register: a held source is not fetched, kept or shown', async () => {
  HOST = 'held-wire';
  const s = mk('held-wire', {}, null);
  const hold = { _comment: 'test', version: 1, holds: [{ id: 'hold-test', source: 'held-wire', rights: ['fetch'], kind: 'documentary', reason: 'test', evidence: ['docs/x.md'], release: ['test'], recordedAt: '2026-12-02', reviewedBy: 'claude-test' }] };
  assert.deepEqual(validateHolds(hold, regOf(s)).errors, []);
  const fetched = [];
  const feed = rss([{ t: 'Sample A one', l: U('a') }]);
  const a = await collect({ register: regOf(s), state: emptyState(), fetchSource: async src => { fetched.push(src.id); return { status: 200, body: Buffer.from(feed) }; }, now: NOW - 30 * 60e3, itemPolicy: P.NO_ITEM_POLICY, signals: R.NO_SIGNAL_MAPPINGS, holds: hold });
  assert.deepEqual(fetched, [], 'not even contacted');
  assert.equal(a.stats.heldRights, 1);
  assert.equal(Object.keys(a.state.items).length, 0);
  // Items already retained are swept away by the same hold, and the snapshot refuses them again at the last gate.
  const live = await run(regOf(s), feed, emptyState(), NOW - 30 * 60e3);
  assert.equal(Object.keys(live.state.items).length, 1);
  const swept = await collect({ register: regOf(s), state: clone(live.state), fetchSource: async () => ({ status: 500 }), now: NOW - 20 * 60e3, itemPolicy: P.NO_ITEM_POLICY, signals: R.NO_SIGNAL_MAPPINGS, holds: hold });
  assert.equal(Object.keys(swept.state.items).length, 0, 'a retained item is removed once its source is held');
  assert.equal(snapOf(regOf(s), live.state).items.length, 1);
  const withHold = snapOf(regOf(s), live.state, { holds: hold });
  assert.equal(withHold.items.length, 0, 'and a snapshot built from unswept state shows nothing of a held source');
  assert.equal(withHold.sources.length, 0);
});

test('HOLD-6 the NASA narrowing is applied in the register: only text rights narrow, evidence is preserved, and the history record holds the previous entry', () => {
  const patch = json('docs/sources/register-proposals/2026-12-02-nasa-text-rights.patch.json');
  const nasa = REAL.sources.find(s => s.id === 'nasa');
  assert.deepEqual(Object.keys(patch.rights).sort(), ['analyse', 'excerpt', 'fetch', 'group', 'headline']);
  for (const [r, v] of Object.entries(patch.rights)) { assert.equal(v.status, 'pending'); assert.deepEqual(nasa.rights[r], v, `${r} is as proposed`); }
  assert.equal(nasa.rights.images.status, 'pending', 'images are not upgraded');
  assert.equal(nasa.rights.embed.status, 'not-permitted');
  assert.deepEqual(validateRegister(REAL).errors, []);
  const hist = readFileSync(new URL('../docs/sources/register-history/nasa-2026-12-02-text-rights-narrowed.md', import.meta.url), 'utf8');
  const prev = JSON.parse(/```json\r?\n([\s\S]*?)\r?\n```/.exec(hist)[1]);
  for (const r of Object.keys(patch.rights)) assert.equal(prev.rights[r].status, 'confirmed', `the history record keeps the previous ${r} status`);
  if (prev.evidence) assert.deepEqual(prev.evidence, nasa.evidence, 'evidence is preserved');
  assert.ok(JSON.stringify(nasa.evidence).length > 2, 'the historical evidence stays on the record');
  // Atomic: no hold on NASA remains, and none would be accepted now.
  assert.ok(!productionHolds().holds.some(h => h.source === 'nasa'));
  const r = readiness(REAL, TAX, { asOf: '2026-12-02', itemPolicy: P.productionItemPolicy(), holds: productionHolds(), creditRendering: true });
  assert.ok(!r.purposes.display.eligible.includes('nasa') && !r.purposes.grouping.eligible.includes('nasa') && !r.purposes.excerpts.eligible.includes('nasa'));
});

test('HOLD-7 the real register records no upgrade: Global Voices is as recorded (held in the live pipeline) and NASA text rights are pending', () => {
  for (const id of ['nasa', 'global-voices']) {
    const s = REAL.sources.find(x => x.id === id);
    assert.deepEqual(Object.fromEntries(Object.entries(s.rights).map(([k, v]) => [k, v.status])),
      id === 'nasa' ? { fetch: 'pending', analyse: 'pending', group: 'pending', headline: 'pending', excerpt: 'pending', images: 'pending', embed: 'not-permitted' }
                    : { fetch: 'confirmed', analyse: 'confirmed', group: 'confirmed', headline: 'confirmed', excerpt: 'confirmed', images: 'not-permitted', embed: 'not-permitted' });
  }
  assert.deepEqual(validateRegister(REAL).errors, []);
});

// ---------- Global Voices record ----------
test('GV-1 the headline right no longer cites RSS embedding as a basis, and the conditions and block say what CC BY 3.0 asks', () => {
  const gv = REAL.sources.find(s => s.id === 'global-voices');
  assert.doesNotMatch(gv.rights.headline.clause, /invites|embed its live headlines|RSS feeds to embed/i);
  assert.match(gv.rights.headline.clause, /says nothing about headlines/);
  assert.equal(gv.rights.headline.basis, 'open-licence');
  assert.deepEqual(attributionProblems(gv), []);
  const a = gv.attribution;
  assert.equal(a.publisherCredit, 'Global Voices'); assert.equal(a.originalLink, true);
  assert.equal(a.licence.url, gv.licence.url); assert.equal(a.author.party, 'item-author'); assert.equal(a.author.onMissing, 'omit-item');
  assert.match(a.modification.shortened, /Shortened/); assert.match(a.modification.plainText, /plain text/); assert.match(a.noEndorsement, /not endorsed/);
  assert.ok(needsByline(gv));
  assert.ok(gv.conditions.some(c => /identify any change/.test(c)) && gv.conditions.some(c => /Third-party photos/.test(c)));
});

// ---------- attribution requirements ----------
test('ATT-1 an attribution block is checked: unknown fields, a missing licence, a mismatched link and incoherent author settings are refused', () => {
  const ok = mk('wire');
  assert.deepEqual(attributionProblems(ok), []);
  const bad = f => { const s = clone(ok); f(s); return attributionProblems(s).join('|'); };
  assert.match(bad(s => { s.attribution.extra = 1; }), /unexpected-field/);
  assert.match(bad(s => { delete s.attribution.noEndorsement; }), /required/);
  assert.match(bad(s => { s.attribution.licence.url = 'http://insecure.example/'; }), /https|type/);
  assert.match(bad(s => { s.attribution.licence.url = 'https://other.example/licence'; }), /differs from the source's licence/);
  assert.match(bad(s => { s.licence = null; }), /records no licence/);
  assert.match(bad(s => { s.attribution.author.party = 'designated'; }), /needs its name/);
  assert.match(bad(s => { s.attribution.author.designated = 'Someone'; }), /not used when/);
  assert.match(bad(s => { s.attribution.author.required = false; }), /needs required: true/);
  assert.match(bad(s => { s.attribution.originalLink = false; }), /const|type/);
  assert.match(bad(s => { s.attribution.author.onMissing = 'show-anyway'; }), /enum|type/);
});

test('ATT-2 the byline is a name: an address, a link or markup is never kept, and absent is told apart from discarded', () => {
  const t = (...v) => bylineOf(v);
  assert.deepEqual(t('Jane Doe'), { byline: 'Jane Doe', bylineState: 'present' });
  assert.deepEqual(t('jane@example.com (Jane Doe)'), { byline: 'Jane Doe', bylineState: 'present' });
  assert.deepEqual(t('Jane Doe <jane@example.com>'), { byline: 'Jane Doe', bylineState: 'present' });
  assert.deepEqual(t('jane@example.com'), { byline: null, bylineState: 'discarded' }, 'an address alone is something the feed gave and the parser would not keep');
  assert.deepEqual(t('https://writer.example/jane'), { byline: null, bylineState: 'discarded' });
  assert.deepEqual(t('x'.repeat(130)), { byline: null, bylineState: 'discarded' });
  assert.deepEqual(t(''), { byline: null, bylineState: 'absent' });
  assert.deepEqual(t(), { byline: null, bylineState: 'absent' }, 'no author element at all');
  assert.deepEqual(t('Ann', 'Bob', 'Ann'), { byline: 'Ann, Bob', bylineState: 'present' });
  assert.equal(t('<b>Ann</b> &amp; Bo').byline, 'Ann & Bo');
  assert.ok(!/@/.test(t('a@b.example (A B)', 'c@d.example').byline || ''));
});

test('ATT-3 the parser reads the byline from its own fields and leaves `author` (the item policy organisation selector) as it was', () => {
  HOST = 'wire';
  const feed = rss([
    { t: 'Sample one', l: U('1'), creator: 'Ann Writer' },
    { t: 'Sample two', l: U('2'), author: 'ann@example.com (Ann Writer)' },
    { t: 'Sample three', l: U('3'), author: 'ann@example.com' },
    { t: 'Sample four', l: U('4') },
  ]);
  const items = parseFeed(Buffer.from(feed)).items;
  assert.deepEqual(items.map(i => [i.byline, i.bylineState]), [['Ann Writer', 'present'], ['Ann Writer', 'present'], [null, 'discarded'], [null, 'absent']]);
  assert.equal(items[1].author, 'ann@example.com (Ann Writer)', '`author` is unchanged: the organisation selector is a different field with a different purpose');
  const atom = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Sample atom</title><link href="${U('5')}"/><updated>2026-11-25T12:00:00Z</updated><author><name>Bea Author</name></author></entry><entry><title>Sample atom two</title><link href="${U('6')}"/><updated>2026-11-25T12:00:00Z</updated></entry></feed>`;
  assert.deepEqual(parseFeed(Buffer.from(atom)).items.map(i => [i.byline, i.bylineState]), [['Bea Author', 'present'], [null, 'absent']]);
});

test('ATT-4 creditFor: complete where the requirements can be met, otherwise it fails closed and says what is missing', () => {
  const s = mk('wire');
  assert.deepEqual(creditFor(s, { url: U('a'), by: 'Ann Writer' }), { ok: true, missing: [], credit: { by: 'Ann Writer' } });
  assert.deepEqual(creditFor(s, { url: U('a'), by: 'Ann Writer' }, { excerpt: 'A cut excerpt…' }).credit, { by: 'Ann Writer', modified: 'Shortened by Observable. Reduced to plain text by Observable.' });
  assert.deepEqual(creditFor(s, { url: U('a') }), { ok: false, credit: null, missing: ['author'] });
  assert.deepEqual(creditFor(s, { url: U('a'), by: '   ' }).missing, ['author']);
  assert.deepEqual(creditFor(s, { url: 'http://insecure.example/a', by: 'A' }).missing, ['original-link']);
  const designated = mk('wire', {}, { ...ATT, author: { required: true, party: 'designated', designated: 'Fictional Wire desk', onMissing: 'omit-item' } });
  assert.equal(creditFor(designated, { url: U('a') }).credit.by, 'Fictional Wire desk', 'a designated party is credited as itself, never read from a byline');
  assert.equal(needsByline(designated), false);
  assert.deepEqual(creditFor(mk('plain', {}, null), { url: U('a') }), { ok: true, credit: null, missing: [] });
});

test('ATT-5 collection keeps only the name, only for a source that asks for it, only with the headline right, and follows the listing', async () => {
  HOST = 'wire';
  const s = mk('wire'), plain = mk('wire', {}, null);
  const feed = rss([{ t: 'Sample A one', l: U('a'), creator: 'Ann Writer' }, { t: 'Sample B two', l: U('b'), author: 'x@example.com' }, { t: 'Sample C three', l: U('c') }]);
  const a = await run(regOf(s), feed, emptyState(), NOW - 30 * 60e3);
  const byUrl = Object.fromEntries(Object.values(a.state.items).map(r => [r.url, r]));
  assert.equal(byUrl[U('a')].by, 'Ann Writer');
  assert.ok(!('by' in byUrl[U('b')]) && !('by' in byUrl[U('c')]));
  assert.deepEqual([a.stats.bylinePresent, a.stats.bylineDiscarded, a.stats.bylineAbsent], [1, 1, 1], 'discarded by the parser and absent from the feed are counted apart');
  const p = await run(regOf(plain), feed, emptyState(), NOW - 30 * 60e3);
  assert.ok(Object.values(p.state.items).every(r => !('by' in r)), 'a source with no requirement keeps no author name');
  const noHead = await run(regOf({ ...s, rights: { ...s.rights, headline: { status: 'pending', basis: 'none', clause: 'x' }, excerpt: { status: 'pending', basis: 'none', clause: 'x' } } }), feed, emptyState(), NOW - 30 * 60e3);
  assert.ok(Object.values(noHead.state.items).every(r => !('by' in r)), 'a grouping-only item carries no author credit');
  // The later listing is the current statement.
  const b = await run(regOf(s), feed.replace('Ann Writer', 'Ann W. Writer'), a.state, NOW - 20 * 60e3);
  assert.equal(Object.values(b.state.items).find(r => r.url === U('a')).by, 'Ann W. Writer');
  const c = await run(regOf(s), feed.replace('<dc:creator>Ann Writer</dc:creator>', ''), b.state, NOW - 10 * 60e3);
  assert.ok(!('by' in Object.values(c.state.items).find(r => r.url === U('a'))), 'a listing with no author removes it, so the item can no longer be credited');
  // The sweep: the requirement removed, or the headline right withdrawn.
  const d = await run(regOf(plain), 'x', clone(a.state), NOW - 5 * 60e3);
  assert.ok(Object.values(d.state.items).every(r => !('by' in r)));
});

test('ATT-6 the snapshot fails closed: attributed sources are not displayed until the site renders credit, and an item with no author never is', async () => {
  HOST = 'wire';
  const s = mk('wire');
  const feed = rss([{ t: 'Sample A one', l: U('a'), creator: 'Ann Writer', d: 'A longer fictional summary for the excerpt.' }, { t: 'Sample B two', l: U('b') }]);
  const a = await run(regOf(s), feed, emptyState(), NOW - 30 * 60e3);
  const off = snapOf(regOf(s), a.state, { creditRendering: false });
  assert.equal(off.items.length, 0, 'with the gate closed no credit-requiring source is displayed');
  assert.equal(off.counts.hidden.creditNotRendered, 2); assert.equal(off.sources.length, 0); assert.deepEqual(off.attribution, {});
  const on = snapOf(regOf(s), a.state, { creditRendering: true });
  assert.equal(on.items.length, 1, 'the item with no author is left out');
  assert.equal(on.counts.hidden.creditIncomplete, 1);
  const it = on.items[0];
  assert.equal(it.credit.by, 'Ann Writer'); assert.equal(it.credit.modified, 'Reduced to plain text by Observable.', 'an uncut excerpt carries the plain-text label only');
  assert.deepEqual(Object.keys(on.attribution), ['wire']);
  assert.equal(on.attribution.wire.licence.url, ATT.licence.url); assert.equal(on.attribution.wire.publisher, 'Fictional Wire'); assert.equal(on.attribution.wire.original, true);
  const errs = validateSnapshot(on).filter(e => /author|shortened|credit|original/.test(e));
  assert.deepEqual(errs, []);
  const tampered = clone(on); delete tampered.items[0].credit.by;
  assert.match(validateSnapshot(tampered).join('\n'), /requires the author's name/);
  const lie = clone(on); delete lie.items[0].credit.modified;
  assert.match(validateSnapshot(lie).join('\n'), /without the label that says it was shortened/);
  const stray = clone(on); stray.attribution = {};
  assert.match(validateSnapshot(stray).join('\n'), /credit for a source with no attribution requirements/);
});

test('ATT-7 a byline never stands in for an organisation or the organisation selector, and an item policy source is unaffected', async () => {
  HOST = 'wire';
  const s = mk('wire');
  const feed = rss([{ t: 'Sample A one', l: U('a'), creator: 'Department for Sample Works' }]);
  const a = await run(regOf(s), feed, emptyState(), NOW - 30 * 60e3);
  const r = Object.values(a.state.items)[0];
  assert.equal(r.by, 'Department for Sample Works');
  assert.ok(!('org' in r), 'the byline is not recorded as an organisation');
  assert.equal(creditFor(s, r).credit.by, 'Department for Sample Works');
  assert.equal(r.ownerGroup, s.ownerGroup, 'the owner group still comes from the register');
});

test('ATT-8 the snapshot default is the production credit gate, and a gate that records no verification cannot be open', async () => {
  const { productionCreditRendering, productionCreditGate, validateCreditGate } = await import('../src/sources/credit-gate.mjs');
  HOST = 'wire';
  const s = mk('wire');
  const a = await run(regOf(s), rss([{ t: 'Sample A one', l: U('a'), creator: 'Ann Writer' }]), emptyState(), NOW - 30 * 60e3);
  const dflt = buildSiteSnapshot({ register: regOf(s), state: clone(a.state), taxonomy: TAX, library: LIB, now: NOW, synthetic: false, itemPolicy: P.NO_ITEM_POLICY, signals: R.NO_SIGNAL_MAPPINGS, holds: NO_HOLDS });
  assert.equal(dflt.items.length, productionCreditRendering() ? 1 : 0, 'with no explicit setting the build follows config/credit-rendering.json');
  const g = productionCreditGate();
  if (g.enabled) {
    assert.match(g.verified.commit, /^[0-9a-f]{40}$/); assert.ok(g.verified.run && g.verified.checks.length >= 1);
    const stripped = JSON.parse(JSON.stringify(g)); delete stripped.verified;
    assert.equal(validateCreditGate(stripped).ok, false, 'an enabled gate without its verification record is invalid');
  }
});
