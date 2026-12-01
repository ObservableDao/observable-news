// M2A step A4, review corrections: joint publications, per-profile purpose eligibility, expiry and evidence dates, duplicates
// and changed permissions, provenance of stored organisations, retained state without a sweep. Fictional content only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { collect, emptyState } from '../src/ingest/collect.mjs';
import { readiness } from '../src/sources/readiness.mjs';
import { coverage } from '../src/sources/register.mjs';
import { rightEvidenced } from '../src/sources/eligibility.mjs';
import { buildSiteSnapshot } from '../src/site/snapshot.mjs';
import * as P from '../src/ingest/item-policy.mjs';
import * as W from '../fixtures/site/world.mjs';

const NOW = Date.parse('2026-11-25T14:36:00Z');
const REAL = JSON.parse(readFileSync(new URL('../config/sources.json', import.meta.url), 'utf8'));
const TAXONOMY = JSON.parse(readFileSync(new URL('../config/taxonomy.json', import.meta.url), 'utf8'));
const ALLOW = (id, match, rights, extra = {}) => ({ id, match, action: 'allow', rights, evidence: { ref: 'fixture-ev', reviewedAt: '2026-11-20' }, ...extra });
const EXC = (id, match) => ({ id, match, action: 'exclude', reason: 'fictional exclusion' });
const FULL = { fetch: 'confirmed', analyse: 'confirmed', group: 'confirmed', headline: 'confirmed', excerpt: 'confirmed' };
const HEAD = { fetch: 'confirmed', headline: 'confirmed' };
const AUTHOR = { from: 'author', status: 'resolved', evidence: 'fictional' };
const CAT = { from: 'category', status: 'resolved', evidence: 'fictional', categoryPrefix: 'Organisation:' };
const rawOf = (profiles, org = AUTHOR, sid = 'portal') => ({ version: 1, sources: { [sid]: { requires: 'profile', organisation: org, profiles } } });
const policyOf = (profiles, org = AUTHOR, sid = 'portal') => P.loadItemPolicy(rawOf(profiles, org, sid));
const mk = (id, o = {}) => W.makeSource(id, id, { type: 'government', label: 'Portal', sections: ['uk'], excerpt: true, ...o });
const rss = items => `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>${items.map(i => `<item><title>${i.t}</title><link>${i.l}</link><pubDate>${new Date(i.at ?? NOW - 3600e3).toUTCString()}</pubDate>${i.author ? `<author>${i.author}</author>` : ''}${(i.cats || []).map(c => `<category>${c}</category>`).join('')}<description>${i.d || 'fictional summary'}</description></item>`).join('')}</channel></rss>`;
const feeds = byId => async s => ({ status: 200, body: Buffer.from(byId[s.id] || rss([])) });
const run = (register, byId, policy, state = emptyState(), now = NOW) => collect({ register, state, fetchSource: feeds(byId), now, itemPolicy: policy });
const clone = x => JSON.parse(JSON.stringify(x));
const portal = mk('portal', { owner: 'gov' });
const decide = (policy, raw, now = NOW, src = portal) => P.decideItem({ source: src, raw, policy, now });

test('R1 a joint publication needs EVERY organisation resolved: one unknown, excluded or unsupported organisation excludes the item', () => {
  const p = policyOf([ALLOW('a', ['dept a'], FULL), ALLOW('b', ['dept b'], HEAD), EXC('x', ['dept x']), ALLOW('old', ['dept old'], FULL, { expires: '2026-11-01', evidence: { ref: 'e', reviewedAt: '2026-10-01' } }), ALLOW('fut', ['dept fut'], FULL, { evidence: { ref: 'e', reviewedAt: '2026-12-31' } })], CAT);
  const d = cats => decide(p, { categories: cats.map(c => `Organisation: ${c}`) });
  assert.equal(d(['Dept A']).decision, 'allow');
  assert.equal(d(['Dept A', 'Dept Unknown']).reason, 'organisation-unknown', 'known plus unknown: excluded, the known one does not carry the unknown');
  assert.equal(d(['Dept A', 'Dept X']).reason, 'excluded:x', 'known plus excluded: excluded');
  assert.equal(d(['Dept X', 'Dept Unknown']).reason, 'excluded:x', 'an explicit exclusion wins over an unknown organisation too');
  assert.equal(d(['Dept A', 'Dept Old']).reason, 'profile-expired:old', 'expired support for one organisation excludes the item');
  assert.equal(d(['Dept A', 'Dept Fut']).reason, 'profile-evidence-future:fut', 'evidence dated in the future is unsupported');
  const both = d(['Dept A', 'Dept B']);
  assert.equal(both.decision, 'allow'); assert.deepEqual(both.profile, ['a', 'b']);
  assert.deepEqual([both.rights.group, both.rights.excerpt, both.rights.headline], ['absent', 'absent', 'confirmed'], 'all approved: the narrowest rights apply');
  assert.equal(d([]).reason, 'organisation-missing');
  // An empty value after the prefix is an organisation-bearing category with no name: unresolved, never dropped.
  assert.equal(decide(p, { categories: ['Organisation:', 'Organisation: Dept A'] }).reason, 'organisation-unknown');
});

test('R2 generic categories are never organisations; a category field needs a declared prefix; conflicting profiles are refused', () => {
  const p = policyOf([ALLOW('a', ['dept a'], FULL), ALLOW('news', ['news'], FULL)], CAT);
  assert.equal(decide(p, { categories: ['News'] }).reason, 'organisation-missing', 'a profile that happens to be named "news" is not reached through a generic category');
  assert.equal(decide(p, { categories: ['Organisation: News'] }).decision, 'allow', 'only the prefixed value is read');
  assert.throws(() => P.loadItemPolicy(rawOf([ALLOW('a', ['dept a'], FULL)], { from: 'category', status: 'resolved', evidence: 'x' })), /categoryPrefix is required/);
  assert.throws(() => P.loadItemPolicy(rawOf([], { from: 'author', status: 'resolved', evidence: 'x', categoryPrefix: 'Organisation:' })), /applies only to a category field/);
  assert.throws(() => P.loadItemPolicy(rawOf([ALLOW('a', ['Dept A'], FULL), ALLOW('b', ['  dept   a '], HEAD)])), /one organisation, one profile/);
  assert.throws(() => P.loadItemPolicy(rawOf([ALLOW('a', ['Dept A'], FULL), EXC('x', ['DEPT A'])])), /one organisation, one profile/);
  // Defence in depth: if overlapping profiles ever reached the decision, exclusion would win and the narrowest rights would apply.
  const loose = { version: 1, sources: new Map([['portal', { from: 'author', resolved: true, prefix: null, selector: 'author', profiles: [ALLOW('a', ['d'], FULL), ALLOW('b', ['d'], HEAD)].map(x => ({ ...x, keys: new Set(['d']) })) }]]) };
  const r = decide(loose, { author: 'd' });
  assert.deepEqual([r.decision, r.rights.group], ['allow', 'absent']);
  loose.sources.get('portal').profiles.push({ ...EXC('x', ['d']), keys: new Set(['d']) });
  assert.equal(decide(loose, { author: 'd' }).reason, 'excluded:x');
});

test('R3 purpose eligibility needs ONE complete profile: rights of different organisations are never combined', () => {
  const src = clone(portal); src.evidence = { termsArchive: { status: 'archived' }, writtenPermission: { status: 'not-requested' } };
  for (const r of Object.keys(src.rights)) if (src.rights[r].status === 'confirmed') src.rights[r].basis = 'public-licence-terms';
  const reg = { ...W.register, sources: [src] };
  assert.ok(rightEvidenced(src, 'excerpt'));
  // A has the headline but no excerpt; B has the excerpt but no headline. Together they would satisfy "excerpts"; separately neither does.
  const split = policyOf([ALLOW('a', ['org a'], { fetch: 'confirmed', headline: 'confirmed' }), ALLOW('b', ['org b'], { fetch: 'confirmed', excerpt: 'confirmed' })]);
  const rd = readiness(reg, null, { asOf: '2026-12-01', itemPolicy: split });
  assert.deepEqual([rd.purposes.display.eligible, rd.purposes.excerpts.eligible], [['portal'], []], 'display via A; excerpts met by no single profile');
  const whole = policyOf([ALLOW('a', ['org a'], { fetch: 'confirmed', headline: 'confirmed' }), ALLOW('c', ['org c'], { fetch: 'confirmed', headline: 'confirmed', excerpt: 'confirmed' })]);
  assert.deepEqual(readiness(reg, null, { asOf: '2026-12-01', itemPolicy: whole }).purposes.excerpts.eligible, ['portal']);
  assert.equal(P.itemPolicyStatus(src, split, '2026-12-01').potential, true, 'the figure is labelled potential: it is not evidence that items are available');
});

test('R4 profile expiry and evidence dates use explicit as-of days; an unexpired profile with an expiry date still counts', () => {
  const src = clone(portal);
  const withExpiry = policyOf([ALLOW('a', ['org a'], FULL, { expires: '2026-12-10' })]);
  assert.equal(P.itemPolicyStatus(src, withExpiry, '2026-12-01').allowingProfiles, 1, 'an expiry date alone does not exclude a profile');
  assert.equal(P.itemPolicyStatus(src, withExpiry, '2026-12-10').allowingProfiles, 1, 'the expiry day itself is still valid (inclusive whole UTC day)');
  assert.equal(P.itemPolicyStatus(src, withExpiry, '2026-12-11').allowingProfiles, 0, 'the day after is expired');
  assert.equal(P.itemPolicyStatus(src, withExpiry, Date.parse('2026-12-10T23:59:59Z')).allowingProfiles, 1, 'a time is read as its UTC day');
  const dec = (day, p = withExpiry) => decide(p, { author: 'org a' }, Date.parse(`${day}T12:00:00Z`)).decision;
  assert.deepEqual([dec('2026-12-01'), dec('2026-12-10'), dec('2026-12-11')], ['allow', 'allow', 'exclude']);
  // Evidence reviewed after the as-of day does not support that day.
  const future = policyOf([ALLOW('a', ['org a'], FULL, { evidence: { ref: 'e', reviewedAt: '2026-12-05' } })]);
  assert.deepEqual([dec('2026-12-04', future), dec('2026-12-05', future)], ['exclude', 'allow']);
  assert.equal(P.itemPolicyStatus(src, future, '2026-12-04').allowingProfiles, 0);
  // Invalid dates and an expiry before the review are refused when the policy is loaded.
  assert.throws(() => P.loadItemPolicy(rawOf([ALLOW('a', ['x'], FULL, { expires: '2026-02-31' })])), /expires must be YYYY-MM-DD/);
  assert.throws(() => P.loadItemPolicy(rawOf([ALLOW('a', ['x'], FULL, { expires: '2026-11-01' })])), /before the evidence was reviewed/);
  assert.throws(() => P.loadItemPolicy(rawOf([ALLOW('a', ['x'], FULL, { evidence: { ref: 'e', reviewedAt: 'tomorrow' } })])), /needs evidence/);
});

test('R5 deduplication cannot keep an item whose permission has changed, and a copy from another feed never replaces provenance', async () => {
  const other = { ...mk('other', { type: 'independent-news', owner: 'other' }), homepage: 'https://portal.example/' };   // same host: a second feed returning the same URL
  const wide = policyOf([ALLOW('a', ['dept a'], FULL), ALLOW('b', ['dept b'], FULL), EXC('x', ['dept x'])]);
  const reg = { sources: [portal, other] };
  const first = await run(reg, { portal: rss([{ t: 'Sample: Alpha bridge reopens', l: 'https://portal.example/1', author: 'Dept A' }]) }, wide);
  const id = Object.keys(first.state.items)[0];
  assert.equal(first.state.items[id].sourceId, 'portal');
  const later = (xml, st) => run(reg, { portal: xml }, wide, clone(st), NOW + 3600e3);
  // (a) The same URL now names an excluded organisation: the stored item is removed.
  const a = await later(rss([{ t: 'Sample: Alpha bridge reopens', l: 'https://portal.example/1', author: 'Dept X' }]), first.state);
  assert.equal(a.state.items[id], undefined); assert.equal(a.state.quarantine['removed:excluded:x'], 1); assert.equal(a.stats.removedOnRecheck, 1);
  // (b) ... or an unknown organisation, or none at all.
  assert.equal((await later(rss([{ t: 'Sample: Alpha bridge reopens', l: 'https://portal.example/1', author: 'Dept Q' }]), first.state)).state.items[id], undefined);
  assert.equal((await later(rss([{ t: 'Sample: Alpha bridge reopens', l: 'https://portal.example/1' }]), first.state)).state.items[id], undefined);
  // (c) ... or a joint publication with one unknown: the Atom/RSS author is one value, so use a category policy.
  const cp = policyOf([ALLOW('a', ['dept a'], FULL)], CAT);
  const f2 = await run(reg, { portal: rss([{ t: 'Sample: Beta', l: 'https://portal.example/2', cats: ['Organisation: Dept A'] }]) }, cp);
  const id2 = Object.keys(f2.state.items)[0];
  const f3 = await run(reg, { portal: rss([{ t: 'Sample: Beta', l: 'https://portal.example/2', cats: ['Organisation: Dept A', 'Organisation: Dept Zed'] }]) }, cp, clone(f2.state), NOW + 3600e3);
  assert.equal(f3.state.items[id2], undefined, 'a previously allowed item that now also names an unknown organisation is removed');
  // (d) Still allowed: it stays, and its recorded organisation is the freshly read one.
  const d = await later(rss([{ t: 'Sample: Alpha bridge reopens', l: 'https://portal.example/1', author: 'Dept B' }]), first.state);
  assert.equal(d.state.items[id].org[0], 'dept b'); assert.equal(d.state.items[id].orgFrom, 'author');
  // (e) Another feed returns the same URL: the first source keeps it, nothing is transferred, and that feed's organisation cannot decide it.
  const e = await run(reg, { portal: rss([]), other: rss([{ t: 'Sample: Alpha bridge reopens', l: 'https://portal.example/1' }]) }, wide, clone(first.state), NOW + 3600e3);
  assert.deepEqual([e.state.items[id].sourceId, e.state.items[id].ownerGroup, e.state.items[id].org], ['portal', 'gov', ['dept a']]);
});

test('R6 a stored organisation is evidence only for the rule that read it', async () => {
  const reg = { sources: [portal] };
  const byAuthor = policyOf([ALLOW('a', ['dept a'], FULL)]);
  const first = await run(reg, { portal: rss([{ t: 'Sample: Alpha', l: 'https://portal.example/9', author: 'Dept A' }]) }, byAuthor);
  const rec = Object.values(first.state.items)[0];
  assert.equal(rec.orgFrom, 'author');
  // The policy now reads a category field that also happens to list "Dept A": the author decision is not carried over.
  const byCat = policyOf([ALLOW('a', ['dept a'], FULL)], CAT);
  const swept = await run(reg, {}, byCat, clone(first.state), NOW + 3600e3);
  assert.equal(Object.keys(swept.state.items).length, 0);
  assert.equal(swept.state.quarantine['removed:organisation-provenance'], 1);
  // A different prefix is a different rule too; and a record that lacks orgFrom (older format) cannot be trusted.
  const other = policyOf([ALLOW('a', ['dept a'], FULL)], { ...CAT, categoryPrefix: 'Dept:' });
  const c = clone(first.state); for (const i of Object.values(c.items)) i.orgFrom = 'category:organisation:';
  assert.equal(Object.keys((await run(reg, {}, other, c, NOW + 3600e3)).state.items).length, 0);
  const old = clone(first.state); for (const i of Object.values(old.items)) delete i.orgFrom;
  assert.equal(Object.keys((await run(reg, {}, byAuthor, old, NOW + 3600e3)).state.items).length, 0);
  assert.equal(P.decideItem({ source: portal, org: ['dept a'], orgFrom: 'author', policy: byAuthor, now: NOW }).decision, 'allow');
});

test('R7 a snapshot built straight from retained state obeys the current permission, with no sweep', async () => {
  const other = mk('other', { type: 'independent-news', owner: 'other' });
  const wide = policyOf([ALLOW('a', ['dept a'], FULL)]);
  const reg = { ...W.register, sources: [portal, other] };
  const first = await run(reg, { portal: rss([{ t: 'Sample: Alpha bridge reopens', l: 'https://portal.example/1', author: 'Dept A' }]), other: rss([{ t: 'Sample: Gamma lighthouse', l: 'https://other.example/1' }]) }, wide);
  const snap = (register, state, policy) => buildSiteSnapshot({ register, state: clone(state), taxonomy: TAXONOMY, library: { items: [] }, now: NOW + 7200e3, synthetic: true, itemPolicy: policy });
  assert.equal(snap(reg, first.state, wide).items.length, 2);
  // Exclusion added after state was stored: the item is gone from the snapshot although state still holds it.
  const withdrawn = policyOf([EXC('a', ['dept a'])]);
  const s1 = snap(reg, first.state, withdrawn);
  assert.deepEqual(s1.items.map(i => i.src), ['other']); assert.equal(s1.counts.hidden.excludedByItemPolicy, 1);
  // Source fetch withdrawn in the register, ordinary and policy source alike.
  const noFetch = id => ({ ...reg, sources: reg.sources.map(s => s.id === id ? { ...s, rights: { ...s.rights, fetch: { status: 'not-permitted' } } } : s) });
  assert.deepEqual(snap(noFetch('other'), first.state, wide).items.map(i => i.src), ['portal']);
  assert.deepEqual(snap(noFetch('portal'), first.state, wide).items.map(i => i.src), ['other']);
  assert.equal(snap(noFetch('other'), first.state, wide).counts.hidden.fetchNotPermitted, 1);
  // Headline right withdrawn.
  const noHead = { ...reg, sources: reg.sources.map(s => s.id === 'other' ? { ...s, rights: { ...s.rights, headline: { status: 'not-permitted' } } } : s) };
  assert.deepEqual(snap(noHead, first.state, wide).items.map(i => i.src), ['portal']);
  // Expiry reached after state was stored.
  const exp = policyOf([ALLOW('a', ['dept a'], FULL, { expires: '2026-11-25' })]);
  assert.equal(snap(reg, first.state, exp).items.length, 2);
  assert.deepEqual(buildSiteSnapshot({ register: reg, state: clone(first.state), taxonomy: TAXONOMY, library: { items: [] }, now: Date.parse('2026-11-26T09:00:00Z'), synthetic: true, itemPolicy: exp }).items.map(i => i.src), ['other']);
  // Grouping right withdrawn: the stored hash is not honoured, the report stands alone.
  const headOnly = policyOf([ALLOW('a', ['dept a'], HEAD)]);
  const s2 = snap(reg, first.state, headOnly);
  assert.equal(s2.items.find(i => i.src === 'portal').gid.startsWith('u-'), true); assert.equal(s2.counts.hidden.ungrouped, 1);
});

test('R8 narrowing a group right takes the item out of its group and strips the stored fingerprint; other members and ids stay', async () => {
  const other = mk('other', { type: 'independent-news', owner: 'other' });
  const wide = policyOf([ALLOW('a', ['dept a'], FULL)]);
  const reg = { sources: [portal, other] };
  const T = 'Sample: Alpha bridge across the river reopens after repairs';
  const first = await run(reg, { portal: rss([{ t: T, l: 'https://portal.example/1', author: 'Dept A' }]), other: rss([{ t: T, l: 'https://other.example/1' }]) }, wide);
  const items = Object.values(first.state.items);
  assert.equal(new Set(items.map(i => i.groupId)).size, 1, 'both reports share one group');
  const gid = items[0].groupId;
  const narrow = policyOf([ALLOW('a', ['dept a'], HEAD)]);
  const swept = await run(reg, {}, narrow, clone(first.state), NOW + 3600e3);
  const p = Object.values(swept.state.items).find(i => i.sourceId === 'portal'), o = Object.values(swept.state.items).find(i => i.sourceId === 'other');
  assert.equal(p.sh, undefined); assert.notEqual(p.groupId, gid); assert.equal(o.groupId, gid, 'the other member keeps its group id');
  assert.equal(swept.stats.sweep.ungrouped, 1);
  assert.equal(swept.state.groups[gid].publishers, 1); assert.equal(swept.state.groups[p.groupId].publishers, 1);
  assert.ok(Number(p.groupId.slice(1)) < swept.state.nextGroupId, 'the new id is below the counter, so it is never reused');
});

test('R9 excluded items leave no text, link, summary or organisation anywhere in state, statistics or logs', async () => {
  const CAN = 'CANARY-REVIEW-EXCLUDED';
  const p = policyOf([ALLOW('a', ['dept a'], FULL), EXC('x', ['dept x'])], CAT);
  const xml = rss([
    { t: `${CAN} title`, l: `https://portal.example/${CAN}`, cats: ['Organisation: Dept X'], d: `${CAN} summary` },
    { t: `${CAN} unknown title`, l: `https://portal.example/${CAN}-2`, cats: [`Organisation: ${CAN} Org`], d: `${CAN} summary` },
    { t: `${CAN} joint`, l: `https://portal.example/${CAN}-3`, cats: ['Organisation: Dept A', `Organisation: ${CAN} Other`], d: `${CAN} summary` },
    { t: 'Sample: kept', l: 'https://portal.example/kept', cats: ['Organisation: Dept A', 'News'] },
  ]);
  const r = await run({ sources: [portal] }, { portal: xml }, p);
  assert.equal(Object.keys(r.state.items).length, 1);
  const dump = JSON.stringify({ state: r.state, stats: r.stats });
  assert.ok(!dump.includes(CAN), 'no canary text appears in state or statistics');
  assert.ok(!dump.includes('dept x'), 'the organisation of an excluded item is not retained either');
  assert.deepEqual(Object.keys(r.stats.excludedByReason).sort(), ['excluded:x', 'organisation-unknown']);
});

test('R10 evidence for confirmed rights is a register invariant the pipeline relies on: every confirmed right in the real register is evidenced', () => {
  for (const s of REAL.sources) for (const r of ['fetch', 'analyse', 'group', 'headline', 'excerpt', 'images', 'embed']) {
    if (s.rights[r].status === 'confirmed') assert.ok(rightEvidenced(s, r), `${s.id}.${r} is confirmed without its evidence`);
  }
  assert.ok(coverage(REAL, { itemPolicy: P.productionItemPolicy(), asOf: '2026-12-01' }));
});
