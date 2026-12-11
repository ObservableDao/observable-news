// M2A step A4: item-level permission enforcement. Fictional sources, feeds and organisations only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { collect, emptyState } from '../src/ingest/collect.mjs';
import { RIGHTS as REGISTER_RIGHTS, validateRegister, coverage } from '../src/sources/register.mjs';
import { readiness } from '../src/sources/readiness.mjs';
import { buildSiteSnapshot } from '../src/site/snapshot.mjs';
import { validateSnapshot } from '../src/site/validate.mjs';
import { fixtureSnapshot } from '../scripts/build-site-data.mjs';
import * as P from '../src/ingest/item-policy.mjs';
import * as W from '../fixtures/site/world.mjs';
import { fileURLToPath } from 'node:url';

const NOW = Date.parse('2026-11-25T14:36:00Z');
const REAL = JSON.parse(readFileSync(new URL('../config/sources.json', import.meta.url), 'utf8'));
const PROD_RAW = JSON.parse(readFileSync(new URL('../config/item-policy.json', import.meta.url), 'utf8'));
const FIX_RAW = JSON.parse(readFileSync(new URL('../fixtures/site/item-policy.json', import.meta.url), 'utf8'));
const TAXONOMY = JSON.parse(readFileSync(new URL('../config/taxonomy.json', import.meta.url), 'utf8'));

const ALLOW = (id, match, rights, extra = {}) => ({ id, match, action: 'allow', rights, evidence: { ref: 'fixture-ev', reviewedAt: '2026-11-20' }, ...extra });
const FULL = { fetch: 'confirmed', analyse: 'confirmed', group: 'confirmed', headline: 'confirmed', excerpt: 'confirmed' };
const policyOf = (profiles, org = { from: 'author', status: 'resolved', evidence: 'fictional' }, sid = 'portal') => P.loadItemPolicy({ version: 1, sources: { [sid]: { requires: 'profile', organisation: org, profiles } } });
const mk = (id, o = {}) => W.makeSource(id, id, { type: 'government', label: 'Portal', sections: ['uk'], ...o });
const rss = items => `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>${items.map(i => `<item><title>${i.t}</title><link>${i.l}</link><pubDate>${new Date(i.at ?? NOW - 3600e3).toUTCString()}</pubDate>${i.author ? `<author>${i.author}</author>` : ''}${(i.cats || []).map(c => `<category>${c}</category>`).join('')}<description>${i.d || 'fictional summary'}</description></item>`).join('')}</channel></rss>`;
const feeds = byId => async s => ({ status: 200, body: Buffer.from(byId[s.id] || rss([])) });
const run = (register, byId, policy, state = emptyState(), now = NOW) => collect({ register, state, fetchSource: feeds(byId), now, itemPolicy: policy });
const CAN = 'CANARY-EXCLUDED-ITEM';

test('A4-1 the production policy is valid, covers GOV.UK only, and leaves its organisation field unresolved', () => {
  assert.deepEqual(P.validateItemPolicy(PROD_RAW, REAL), []);
  const p = P.productionItemPolicy();
  assert.deepEqual([...p.sources.keys()], ['gov-uk']);
  assert.equal(p.sources.get('gov-uk').resolved, false);
  assert.equal(p.sources.get('gov-uk').profiles.length, 0, 'no profile is invented for the real feed');
  assert.deepEqual(P.validateItemPolicy(FIX_RAW, W.register), []);
  assert.deepEqual(P.RIGHTS, REGISTER_RIGHTS, 'the duplicated right names equal the register\'s');
});

test('A4-2 the real GOV.UK profile fails closed: every item is excluded, whatever it says, and nothing is stored or counted', async () => {
  const gov = REAL.sources.find(s => s.id === 'gov-uk');
  const items = [
    { t: `${CAN} Ministry of Defence announces a fictional thing`, l: 'https://www.gov.uk/government/news/a', author: 'Ministry of Defence' },
    { t: `${CAN} Department of Fictional Statistics publishes a table`, l: 'https://www.gov.uk/government/news/b', author: 'Office for National Statistics' },
    { t: `${CAN} Item with no organisation`, l: 'https://www.gov.uk/government/news/c' },
  ];
  const r = await run({ sources: [gov] }, { 'gov-uk': rss(items) }, P.productionItemPolicy());
  assert.equal(r.stats.parsed, 3);
  assert.equal(r.stats.newItems, 0);
  assert.equal(r.stats.excluded, 3);
  assert.deepEqual(r.stats.excludedByReason, { 'organisation-unresolved': 3 });
  assert.deepEqual(Object.keys(r.state.items), []);
  assert.deepEqual(Object.keys(r.state.groups), []);
  assert.ok(!JSON.stringify(r.state).includes(CAN), 'no excluded text anywhere in state');
  assert.ok(!JSON.stringify(r.stats).includes(CAN), 'nor in the statistics');
});

test('A4-3 MOD items are not treated as cleared merely because they appear on GOV.UK; GOV.UK excerpts and images stay held', () => {
  const gov = REAL.sources.find(s => s.id === 'gov-uk');
  const d = P.decideItem({ source: gov, raw: { author: 'Ministry of Defence', categories: ['Ministry of Defence'] }, policy: P.productionItemPolicy() });
  assert.equal(d.decision, 'exclude');
  for (const r of ['excerpt', 'images']) assert.equal(gov.rights[r].status, 'pending', `${r} is still held at source level`);
  // Even an allowing profile written later cannot unlock a held right.
  const wide = policyOf([ALLOW('any', ['ministry of defence'], { ...FULL, images: 'confirmed' })], undefined, 'gov-uk');
  const d2 = P.decideItem({ source: gov, raw: { author: 'Ministry of Defence' }, policy: wide, now: NOW });
  assert.equal(d2.rights.excerpt, 'pending'); assert.equal(d2.rights.images, 'pending');
});

test('A4-4 profiles only narrow: the effective right is never wider than the source\'s, over every combination', () => {
  const states = ['confirmed', 'pending', 'absent', 'not-permitted'];
  for (const right of REGISTER_RIGHTS) for (const src of states) for (const prof of [...states, undefined]) {
    const source = mk('portal'); source.rights = { ...source.rights, [right]: { status: src } };
    // keep the source otherwise usable so that exclusion for other reasons does not hide the case
    const policy = policyOf([ALLOW('p', ['org'], { ...FULL, ...(prof ? { [right]: prof } : {}) })]);
    const d = P.decideItem({ source, raw: { author: 'Org' }, policy, now: NOW });
    if (d.decision === 'allow') assert.ok(P.RIGHT_RANK[d.rights[right]] <= P.RIGHT_RANK[src], `${right}: source ${src}, profile ${prof} gave ${d.rights[right]}`);
    for (const r of REGISTER_RIGHTS) if (d.decision === 'allow') assert.ok(P.RIGHT_RANK[d.rights[r]] <= P.RIGHT_RANK[P.sourceRightsMap(source)[r]], `${r} widened`);
  }
  // A right the profile does not mention is not granted at all.
  const d = P.decideItem({ source: mk('portal'), raw: { author: 'Org' }, policy: policyOf([ALLOW('p', ['org'], { fetch: 'confirmed', headline: 'confirmed' })]), now: NOW });
  assert.equal(d.rights.group, 'absent'); assert.equal(d.rights.analyse, 'absent');
});

test('A4-5 unresolved is excluded: field unresolved, no organisation, unknown organisation, expired, unusable rights', () => {
  const src = mk('portal'), ok = ALLOW('p', ['dept a'], FULL);
  const dec = (policy, raw, now = NOW) => P.decideItem({ source: src, raw, policy, now });
  assert.equal(dec(policyOf([], { from: 'author', status: 'unresolved' }), { author: 'Dept A' }).reason, 'organisation-unresolved');
  assert.equal(dec(policyOf([ok]), {}).reason, 'organisation-missing');
  assert.equal(dec(policyOf([ok]), { author: '   ' }).reason, 'organisation-missing');
  assert.equal(dec(policyOf([ok]), { author: 'Dept B' }).reason, 'organisation-unknown');
  assert.equal(dec(policyOf([ALLOW('p', ['dept a'], FULL, { expires: '2026-11-24' })]), { author: 'Dept A' }).reason, 'profile-expired:p');
  assert.equal(dec(policyOf([ALLOW('p', ['dept a'], FULL, { expires: '2026-11-25' })]), { author: 'Dept A' }).decision, 'allow', 'valid through its expiry day');
  assert.equal(dec(policyOf([ALLOW('p', ['dept a'], { fetch: 'confirmed', analyse: 'confirmed' })]), { author: 'Dept A' }).reason, 'no-usable-right');
  assert.equal(P.decideItem({ source: null, policy: policyOf([ok]) }).reason, 'unknown-source');
  const noFetch = mk('portal'); noFetch.rights.fetch = { status: 'pending' };
  assert.equal(P.decideItem({ source: noFetch, raw: { author: 'Dept A' }, policy: policyOf([ok]), now: NOW }).reason, 'fetch-not-permitted');
});

test('A4-6 matching is exact: no substring, prefix, lookalike or inferred match; only trimming, spacing, case and Unicode folding', () => {
  const p = policyOf([ALLOW('p', ['Department for Sample Works'], FULL)]);
  const dec = a => P.decideItem({ source: mk('portal'), raw: { author: a }, policy: p, now: NOW }).decision;
  for (const a of ['  department   for sample works ', 'DEPARTMENT FOR SAMPLE WORKS', 'Department for Sample Works']) assert.equal(dec(a), 'allow', a);
  for (const a of ['Department for Sample', 'Sample Works', 'Department for Sample Works and Others', 'Department for Sample Work', 'Dеpartment for Sample Works' /* Cyrillic е */, 'Department for Sample Works.gov.uk']) assert.equal(dec(a), 'exclude', a);
  assert.equal(P.decideItem({ source: mk('portal', {}), raw: { author: 'Ministry' }, policy: policyOf([ALLOW('p', ['ministry'], FULL)]), now: NOW }).decision, 'allow');
});

test('A4-7 category fields work only through a declared prefix; exclusion wins; every organisation of a joint item must be approved; the narrowest rights apply', () => {
  const cat = { from: 'category', status: 'resolved', evidence: 'fictional', categoryPrefix: 'Organisation: ' };
  const a = ALLOW('a', ['dept a'], FULL), b = ALLOW('b', ['dept b'], { fetch: 'confirmed', headline: 'confirmed' });
  const x = { id: 'x', match: ['dept x'], action: 'exclude', reason: 'fictional' };
  const p = policyOf([a, b, x], cat);
  const dec = cats => P.decideItem({ source: mk('portal'), raw: { categories: cats }, policy: p, now: NOW });
  assert.equal(dec(['News', 'Organisation: Dept A']).decision, 'allow', 'generic categories are ignored, the prefixed one is the organisation');
  assert.equal(dec(['Organisation: Dept A', 'Organisation: Dept X']).reason, 'excluded:x', 'a joint item with an excluded organisation is excluded');
  const joint = dec(['Organisation: Dept A', 'Organisation: Dept B']);
  assert.equal(joint.decision, 'allow');
  assert.equal(joint.rights.group, 'absent', 'the narrower profile (no group right) governs a joint item');
  assert.equal(joint.rights.excerpt, 'absent');
  assert.equal(dec(['News']).reason, 'organisation-missing', 'a generic category such as "News" is never an organisation');
  assert.equal(dec(['Dept A']).reason, 'organisation-missing', 'an organisation name WITHOUT the prefix is not read either');
  assert.equal(dec(['Organisation: Dept Z']).reason, 'organisation-unknown');
});

test('A4-8 the policy file itself is validated and never half-applied', () => {
  const bad = (mutate, re) => { const raw = structuredClone(FIX_RAW); mutate(raw.sources['sample-gov-portal']); assert.throws(() => P.loadItemPolicy(raw), re); };
  bad(e => { delete e.profiles[0].evidence; }, /needs evidence/);
  bad(e => { e.profiles[0].evidence.reviewedAt = '2026-02-30'; }, /needs evidence/);
  bad(e => { e.profiles[2].reason = ''; }, /needs a reason/);
  bad(e => { e.requires = 'any'; }, /requires must be "profile"/);
  bad(e => { e.organisation.status = 'maybe'; }, /status must be/);
  bad(e => { delete e.organisation.evidence; }, /evidence note/);
  bad(e => { e.profiles[0].rights.teleport = 'confirmed'; }, /not a register right/);
  bad(e => { e.profiles[0].rights.headline = 'granted'; }, /unknown status/);
  bad(e => { e.profiles[1].id = e.profiles[0].id; }, /repeated/);
  bad(e => { e.profiles[0].match = []; }, /exact organisation values/);
  bad(e => { e.organisation.status = 'unresolved'; }, /cannot sit beside an unresolved/);
  assert.throws(() => P.loadItemPolicy({ version: 2, sources: {} }), /version must be 1/);
  assert.throws(() => P.loadItemPolicy({ version: 1, sources: { nope: FIX_RAW.sources['sample-gov-portal'] } }, W.register), /not in the register/);
});

test('A4-9 exclusion happens before analysis, grouping, storage and counting: an excluded item adds no publisher, no group member, no page', async () => {
  const wire = mk('wire', { type: 'independent-news', owner: 'wire' }), portal = mk('portal', { owner: 'gov' });
  const headline = 'Sample: Council confirms new harbour crossing';
  const byId = {
    wire: rss([{ t: headline, l: 'https://wire.example/a' }]),
    portal: rss([{ t: headline, l: 'https://portal.example/a', author: 'Dept Excluded' }, { t: `${CAN} other`, l: 'https://portal.example/b', author: 'Dept Unknown' }]),
  };
  const policy = policyOf([{ id: 'ex', match: ['dept excluded'], action: 'exclude', reason: 'fictional' }]);
  const r = await run({ sources: [wire, portal] }, byId, policy);
  assert.equal(r.stats.newItems, 1); assert.equal(r.stats.excluded, 2);
  assert.equal(Object.keys(r.state.groups).length, 1);
  const g = Object.values(r.state.groups)[0];
  assert.equal(g.publishers, 1, 'the excluded item did not add a publisher');
  assert.equal(g.itemCount, 1);
  assert.equal(r.stats.comparisons, 0, 'the excluded item was never compared with anything');
  assert.ok(!JSON.stringify(r).includes(CAN));
  // The same feed with the exclusion lifted DOES join the group: the exclusion is what kept it out.
  const open = policyOf([ALLOW('ex', ['dept excluded'], FULL)]);
  const r2 = await run({ sources: [wire, portal] }, byId, open);
  assert.equal(Object.values(r2.state.groups).find(x => x.itemCount === 2).publishers, 2);
});

test('A4-10 an allowed headline-only profile shows the headline and is never grouped by text', async () => {
  const wire = mk('wire', { type: 'independent-news', owner: 'wire' }), portal = mk('portal', { owner: 'gov' });
  const headline = 'Sample: Ferry timetable changes announced';
  const byId = { wire: rss([{ t: headline, l: 'https://wire.example/a' }]), portal: rss([{ t: headline, l: 'https://portal.example/a', author: 'Bureau', d: 'a long fictional summary' }]) };
  const policy = policyOf([ALLOW('b', ['bureau'], { fetch: 'confirmed', headline: 'confirmed' })]);
  const r = await run({ sources: [wire, portal] }, byId, policy);
  const stored = Object.values(r.state.items).find(i => i.sourceId === 'portal');
  assert.ok(stored.title, 'headline kept for display');
  assert.equal(stored.sh, undefined, 'no text fingerprint without the group right');
  assert.equal(stored.excerpt, undefined, 'no excerpt without the excerpt right');
  assert.deepEqual(stored.org, ['bureau']);
  assert.equal(Object.keys(r.state.groups).length, 2, 'not grouped with the identical headline');
});

test('A4-11 retained items follow the CURRENT permission: exclusion, narrowing and withdrawal all act on state already stored', async () => {
  const portal = mk('portal', { owner: 'gov' }), other = mk('other', { type: 'independent-news', owner: 'other' });
  const byId = {
    portal: rss([{ t: 'Sample: Alpha bridge reopens', l: 'https://portal.example/1', author: 'Dept A', d: 'summary a' }, { t: 'Sample: Beta road works', l: 'https://portal.example/2', author: 'Dept B', d: 'summary b' }]),
    other: rss([{ t: 'Sample: Gamma lighthouse', l: 'https://other.example/1' }]),
  };
  const wide = policyOf([ALLOW('a', ['dept a'], FULL), ALLOW('b', ['dept b'], FULL)]);
  const first = await run({ sources: [portal, other] }, byId, wide);
  assert.equal(Object.keys(first.state.items).length, 3);
  const stored = JSON.parse(JSON.stringify(first.state));
  const idOf = u => Object.values(stored.items).find(i => i.url === u).id;

  // (a) Dept B is withdrawn: its item leaves state at the next run; Dept A's stays.
  const narrowB = policyOf([ALLOW('a', ['dept a'], FULL), { id: 'b', match: ['dept b'], action: 'exclude', reason: 'fictional withdrawal' }]);
  const a = await run({ sources: [portal, other] }, {}, narrowB, JSON.parse(JSON.stringify(stored)));
  assert.equal(a.state.items[idOf('https://portal.example/2')], undefined);
  assert.ok(a.state.items[idOf('https://portal.example/1')]);
  assert.deepEqual(a.stats.sweep.byReason, { 'excluded:b': 1 });
  assert.equal(a.state.quarantine['removed:excluded:b'], 1);
  assert.ok(!Object.values(a.state.groups).some(g => g.itemCount === 0));

  // (b) Dept A is narrowed to headline only: its excerpt, fingerprint and categories are stripped, the headline stays.
  const narrowA = policyOf([ALLOW('a', ['dept a'], { fetch: 'confirmed', headline: 'confirmed' }), ALLOW('b', ['dept b'], FULL)]);
  const b = await run({ sources: [portal, other] }, {}, narrowA, JSON.parse(JSON.stringify(stored)));
  const ra = b.state.items[idOf('https://portal.example/1')];
  assert.ok(ra.title); assert.equal(ra.sh, undefined); assert.equal(ra.excerpt, undefined);
  assert.equal(b.stats.sweep.narrowed >= 1, true);

  // (c) The source's fetch right is withdrawn in the register: everything of that source goes at once.
  const withdrawn = { ...portal, rights: { ...portal.rights, fetch: { status: 'not-permitted' } } };
  const c = await run({ sources: [withdrawn, other] }, {}, wide, JSON.parse(JSON.stringify(stored)));
  assert.deepEqual(Object.values(c.state.items).map(i => i.sourceId), ['other']);
  assert.equal(c.stats.sweep.byReason['fetch-withdrawn'], 2);

  // (d) The source leaves the register altogether.
  const d = await run({ sources: [other] }, {}, wide, JSON.parse(JSON.stringify(stored)));
  assert.deepEqual(Object.values(d.state.items).map(i => i.sourceId), ['other']);

  // (e) An item of a policy source whose organisation was never recorded cannot be decided, so it is removed.
  const old = JSON.parse(JSON.stringify(stored)); for (const i of Object.values(old.items)) if (i.sourceId === 'portal') delete i.org;
  const e = await run({ sources: [portal, other] }, {}, wide, old);
  assert.deepEqual(Object.values(e.state.items).map(i => i.sourceId), ['other']);
  assert.equal(e.stats.sweep.byReason['organisation-not-recorded'], 2);
});

test('A4-12 excluded content cannot re-enter through old state, a later policy change, or the snapshot', async () => {
  const portal = mk('portal', { owner: 'gov' });
  const byId = { portal: rss([{ t: `${CAN} Sample: Delta embargoed notice`, l: 'https://portal.example/9', author: 'Dept A' }]) };
  const exclude = policyOf([{ id: 'a', match: ['dept a'], action: 'exclude', reason: 'fictional' }]);
  const r1 = await run({ sources: [portal] }, byId, exclude);
  assert.equal(Object.keys(r1.state.items).length, 0);
  // Lifting the exclusion later does not resurrect anything: it was never stored, and the next fetch is judged afresh.
  const r2 = await run({ sources: [portal] }, {}, policyOf([ALLOW('a', ['dept a'], FULL)]), r1.state);
  assert.equal(Object.keys(r2.state.items).length, 0);

  // Defence in depth: hand a stale state that STILL holds an excluded item (an old run, an import, a restored backup).
  const stale = emptyState();
  stale.items.x1 = { id: 'x1', sourceId: 'portal', url: 'https://portal.example/9', publishedAt: new Date(NOW - 3600e3).toISOString(), groupId: 'g1', ownerGroup: 'gov', title: `${CAN} Sample: stale excluded`, org: ['dept a'] };
  stale.items.x2 = { id: 'x2', sourceId: 'portal', url: 'https://portal.example/10', publishedAt: new Date(NOW - 3600e3).toISOString(), groupId: 'g2', ownerGroup: 'gov', title: `${CAN} Sample: stale no organisation` };
  const reg = { ...W.register, sources: [...W.register.sources, portal] };
  const snap = buildSiteSnapshot({ register: reg, state: stale, taxonomy: TAXONOMY, library: { items: [] }, now: NOW, synthetic: true, itemPolicy: exclude });
  assert.equal(snap.items.length, 0);
  assert.equal(snap.counts.hidden.excludedByItemPolicy, 2);
  assert.ok(!JSON.stringify(snap).includes(CAN), 'the snapshot (and so the site and its search index) is clean');
  assert.deepEqual(validateSnapshot(snap).filter(e => /CANARY/.test(e)), []);
});

test('A4-13 publisher counts, ranking and the story page need allowed items only: an excluded second publisher changes nothing', async () => {
  const wire = mk('wire', { type: 'independent-news', owner: 'wire' }), portal = mk('portal', { owner: 'gov' });
  const headline = 'Sample: Museum reopens after repairs';
  const byId = { wire: rss([{ t: headline, l: 'https://wire.example/m' }]), portal: rss([{ t: headline, l: 'https://portal.example/m', author: 'Dept Excluded' }]) };
  const reg = { ...W.register, sources: [...W.register.sources, wire, portal] };
  const make = async policy => { const { state } = await run({ sources: [wire, portal] }, byId, policy); return buildSiteSnapshot({ register: reg, state, taxonomy: TAXONOMY, library: { items: [] }, now: NOW, synthetic: true, itemPolicy: policy }); };
  const withEx = await make(policyOf([{ id: 'e', match: ['dept excluded'], action: 'exclude', reason: 'fictional' }]));
  const g1 = withEx.groups.find(g => g.items.length >= 1 && withEx.items.find(i => i.id === g.lead).src === 'wire');
  assert.equal(g1.publishers, 1); assert.equal(g1.page, false, 'no comparison page from one allowed publisher');
  assert.equal(g1.independent, 1); assert.equal(g1.owners, 1);
  const allowed = await make(policyOf([ALLOW('e', ['dept excluded'], FULL)]));
  const g2 = allowed.groups.find(g => g.items.length === 2);
  assert.equal(g2.publishers, 2); assert.equal(g2.page, true);
  assert.ok(g2.score > g1.score, 'ranking sees the second publisher only when it is allowed');
});

test('A4-14 the fictional mixed-organisation feed behaves end to end: allowed shown, headline-only shown, the rest never reach the snapshot', async () => {
  const snap = await fixtureSnapshot();
  assert.deepEqual(validateSnapshot(snap), []);
  const portalItems = snap.items.filter(i => i.src === 'sample-gov-portal');
  assert.deepEqual(portalItems.map(i => i.title).sort(), ['Sample: Harbour dredging schedule released', 'Sample: Regional bridge repair programme published']);
  const st = snap.collection.stats;
  assert.equal(st.excluded, 3);
  assert.deepEqual(st.excludedByReason, { 'excluded:ministry-imaginary-defence': 1, 'organisation-unknown': 1, 'organisation-missing': 1 });
  assert.ok(!JSON.stringify(snap).includes(W.ITEM_CANARY));
  assert.ok(portalItems.every(i => i.excerpt === null), 'the portal keeps no excerpt right in either profile');
});

test('A4-15 old stored state and the state schema are compatible: no version change, no new required field, non-policy sources untouched', async () => {
  const s = emptyState();
  assert.equal(s.version, 1);
  // P1 adds one field, the product stamp; state written before it (no stamp) is still accepted by the Public run (P1-8).
  assert.deepEqual(Object.keys(s).sort(), ['groups', 'items', 'nextGroupId', 'product', 'quarantine', 'sources', 'version']);
  assert.equal(s.product, 'public');
  const src = mk('plain', { type: 'independent-news', owner: 'plain' });
  const old = emptyState();
  old.items.p1 = { id: 'p1', sourceId: 'plain', url: 'https://plain.example/1', publishedAt: new Date(NOW - 3600e3).toISOString(), groupId: 'g1', ownerGroup: 'plain', title: 'Sample: old stored item', sh: 'abc' };
  old.groups.g1 = { id: 'g1', firstSeen: old.items.p1.publishedAt, lastSeen: old.items.p1.publishedAt, itemCount: 1, publishers: 1 };
  old.nextGroupId = 2; old.sources.plain = { health: 'ok' };
  const before = structuredClone(old.items.p1);
  const r = await run({ sources: [src] }, {}, P.NO_ITEM_POLICY, old);
  assert.deepEqual(r.state.items.p1, before, 'an old record is byte-for-byte unchanged');
  assert.equal(r.stats.sweep.removed, 0); assert.equal(r.stats.sweep.narrowed, 0);
  assert.equal(r.state.version, 1);
  // An item of a non-policy source never gains an `org` field.
  const fresh = await run({ sources: [src] }, { plain: rss([{ t: 'Sample: fresh item', l: 'https://plain.example/2', author: 'Someone' }]) }, P.NO_ITEM_POLICY);
  assert.ok(Object.values(fresh.state.items).every(i => i.org === undefined));
});

test('A4-16 the default is protection: collect and the snapshot use the production policy when none is passed', async () => {
  const gov = REAL.sources.find(s => s.id === 'gov-uk');
  const r = await collect({ register: { sources: [gov] }, state: emptyState(), now: NOW, fetchSource: feeds({ 'gov-uk': rss([{ t: 'Sample: anything at all', l: 'https://www.gov.uk/x', author: 'Anyone' }]) }) });
  assert.equal(r.stats.excluded, 1); assert.equal(r.stats.newItems, 0);
  const src = readFileSync(new URL('../src/ingest/collect.mjs', import.meta.url), 'utf8');
  assert.match(src, /itemPolicy = productionItemPolicy\(\)/);
  assert.match(readFileSync(new URL('../src/site/snapshot.mjs', import.meta.url), 'utf8'), /itemPolicy = productionItemPolicy\(\)/);
  // The one-line escape hatch is explicit and named.
  assert.equal(P.NO_ITEM_POLICY.sources.size, 0);
});

test('A4-17 readiness and the launch gate count a mixed feed only through profiles that can let items through, and agree with each other', () => {
  const reg = structuredClone(REAL);
  const prod = P.productionItemPolicy();
  const before = readiness(reg, TAXONOMY, { asOf: '2026-12-01' }), after = readiness(reg, TAXONOMY, { asOf: '2026-12-01', itemPolicy: prod });
  assert.ok(before.purposes.display.eligible.includes('gov-uk'), 'at source level GOV.UK is display-eligible');
  assert.ok(!after.purposes.display.eligible.includes('gov-uk'), 'under the fail-closed item policy it contributes nothing');
  assert.ok(!after.purposes.grouping.eligible.includes('gov-uk'));
  assert.deepEqual(after.sources.find(s => s.id === 'gov-uk').itemPolicy, { required: true, organisationResolved: false, allowingProfiles: 0 });
  assert.equal(after.independent.displayEligible, before.independent.displayEligible, 'GOV.UK is not independent news: that count is unchanged');
  // Only GOV.UK moved: every other source is exactly as before.
  for (const p of Object.keys(before.purposes)) assert.deepEqual(before.purposes[p].eligible.filter(x => x !== 'gov-uk'), after.purposes[p].eligible);
  // Gate and report share the rule.
  const gate = coverage(reg, { itemPolicy: prod });
  assert.deepEqual(new Set(Object.values(gate.perSection).flatMap(x => x.sources)), new Set(after.stages.displayPermitted));
  // The default (no policy) keeps the previous behaviour exactly.
  assert.deepEqual(coverage(reg).perSection, coverage(reg, { itemPolicy: null }).perSection);
  // A resolved, evidenced, headline-only profile lets a source contribute to display but not to grouping.
  const portal = mk('portal'); portal.evidence = { termsArchive: { status: 'archived' } }; portal.rights.fetch.basis = portal.rights.headline.basis = 'terms'; const synthetic = { ...W.register, sources: [portal] };
  const headlineOnly = policyOf([ALLOW('h', ['org'], { fetch: 'confirmed', headline: 'confirmed' })]);
  const rd = readiness(synthetic, null, { asOf: '2026-12-01', itemPolicy: headlineOnly });
  assert.deepEqual([rd.purposes.display.eligible, rd.purposes.grouping.eligible], [['portal'], []]);
  assert.ok(validateRegister(REAL).ok);
});

test('A4-18 the real register is unchanged by A4, and GOV.UK section coverage is reported as provisional, not as defence coverage', () => {
  const gov = REAL.sources.find(s => s.id === 'gov-uk');
  assert.equal(gov.rights.headline.status, 'confirmed', 'source-level rights are not edited by A4');
  assert.equal(gov.rights.excerpt.status, 'pending'); assert.equal(gov.rights.images.status, 'pending');
  const r = readiness(REAL, TAXONOMY, { asOf: '2026-12-01', itemPolicy: P.productionItemPolicy() });
  const def = r.sections.find(s => s.section === 'defence-aerospace');
  assert.equal(def.rightsConfirmed, 0, 'no defence coverage is claimed');
  assert.equal(def.groupingPermitted, 0);
});

test('A4-19 synthetic and real content stay apart: the fixture policy names only fictional sources, the production policy none of them', () => {
  const fixtureIds = new Set(W.register.sources.map(s => s.id));
  for (const sid of Object.keys(PROD_RAW.sources)) assert.ok(!fixtureIds.has(sid), `${sid} is a fixture id`);
  for (const sid of Object.keys(FIX_RAW.sources)) assert.ok(fixtureIds.has(sid) && !REAL.sources.some(s => s.id === sid), `${sid} must be fictional only`);
  assert.ok(W.register.sources.find(s => s.id === 'sample-gov-portal').homepage.endsWith('.example/'));
});

test('A4-20 the built-site check refuses text of an excluded item anywhere in the output, search index included', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dist-'));
  mkdirSync(join(dir, 'pagefind'));
  writeFileSync(join(dir, 'index.html'), `<!doctype html><title>x</title><p>${W.ITEM_CANARY} leaked</p>`);
  writeFileSync(join(dir, '_headers'), "/*\n  Content-Security-Policy: default-src 'self'\n");
  const res = spawnSync(process.execPath, [fileURLToPath(new URL('../site/scripts/check-dist.mjs', import.meta.url)), dir], { encoding: 'utf8' });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /item-policy canary found in \/index\.html/);
  const clean = mkdtempSync(join(tmpdir(), 'dist-')); writeFileSync(join(clean, 'index.html'), '<!doctype html><title>x</title><p>fine</p>'); writeFileSync(join(clean, '_headers'), "/*\n  Content-Security-Policy: default-src 'self'\n");
  assert.ok(!/item-policy canary/.test(spawnSync(process.execPath, [fileURLToPath(new URL('../site/scripts/check-dist.mjs', import.meta.url)), clean], { encoding: 'utf8' }).stderr));
});
