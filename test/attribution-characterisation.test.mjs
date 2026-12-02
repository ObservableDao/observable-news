// M2A step A1: characterisation tests for attribution and the shared owner rule.
// Part 1 is the intended rule (permanent). Part 2 pins DEFECTS that exist today;
// each pin fails when its defect is fixed, so the fix must replace it with a real
// test (docs/attribution/KNOWN-DEFECTS.md). Nothing here changes site or grouping behaviour.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { byOwner, countOwners, countIndependentOwners, describeAttribution, sharedHomepageAudit, unreviewedSharedHosts, ownerOf, OWNER_RULE_VERSION } from '../src/site/attribution.mjs';
import { describeGroup } from '../src/site/rank.mjs';
import { collect, emptyState } from '../src/ingest/collect.mjs';
import { fixtureSnapshot } from '../scripts/build-site-data.mjs';
import * as W from '../fixtures/site/world.mjs';

const REGISTER = JSON.parse(readFileSync(new URL('../config/sources.json', import.meta.url), 'utf8'));
const REVIEWS = JSON.parse(readFileSync(new URL('../config/shared-host-reviews.json', import.meta.url), 'utf8')).reviews;
const DEFECTS_DOC = readFileSync(new URL('../docs/attribution/KNOWN-DEFECTS.md', import.meta.url), 'utf8');
const mk = (id, owner, extra = {}) => ({ id, ownerGroup: owner, sourceType: 'independent-news', homepage: `https://${id}.example/`, ...extra });
const SOURCES = new Map([
  mk('a-news', 'org-a'), mk('a-politics', 'org-a'), mk('b-news', 'org-b'), mk('c-gov', 'org-c', { sourceType: 'government' }),
  mk('d-times', 'org-d', { homepage: 'https://shared.example/times' }), mk('e-post', 'org-e', { homepage: 'https://www.shared.example/post' }),
].map(s => [s.id, s]));
const it = (id, src, at = '2026-11-25T10:00:00Z') => ({ id, src, at });

// A pin: the observed behaviour must equal the defective value, and differ from the corrected value.
function pinDefect(id, { observed, defective, corrected }) {
  assert.match(DEFECTS_DOC, new RegExp(`\\| ${id} \\|`), `${id} must be listed in docs/attribution/KNOWN-DEFECTS.md`);
  assert.notDeepEqual(defective, corrected, `${id}: a pin must differ from the corrected behaviour`);
  assert.deepEqual(observed, defective, `${id} no longer reproduces. If it was fixed on purpose: delete this pin, add an ordinary test asserting ${JSON.stringify(corrected)}, and mark ${id} fixed in docs/attribution/KNOWN-DEFECTS.md. Do not edit this pin to match new output.`);
}

// ---------- Part 1: the intended rule (shared module) ----------

test('A1-1 one organisation is one publisher however many feeds or articles it has', () => {
  const items = [it('1', 'a-news'), it('2', 'a-politics'), it('3', 'a-news')];
  const d = describeAttribution(items, SOURCES);
  assert.deepEqual([d.publishers, d.feeds, d.owners], [1, 2, ['org-a']]);
  assert.deepEqual(byOwner(items, SOURCES).get('org-a'), { owner: 'org-a', sourceIds: ['a-news', 'a-politics'], itemIds: ['1', '2', '3'], items: 3 });
});

test('A1-2 distinct organisations are counted separately; independence counts only independent news', () => {
  const items = [it('1', 'a-news'), it('2', 'b-news'), it('3', 'c-gov'), it('4', 'a-politics')];
  assert.equal(countOwners(items, SOURCES), 3);
  assert.equal(countIndependentOwners(items, SOURCES), 2, 'government is an owner but not independent news');
});

test('A1-3 owners and counts never depend on item order; article ids keep input order (they are not sorted here)', () => {
  const items = [it('1', 'b-news'), it('2', 'a-news'), it('3', 'c-gov'), it('4', 'a-politics')];
  const fwd = describeAttribution(items, SOURCES), rev = describeAttribution([...items].reverse(), SOURCES);
  assert.deepEqual([fwd.publishers, fwd.owners], [rev.publishers, rev.owners]);
  assert.deepEqual([...byOwner(items, SOURCES).keys()], ['org-a', 'org-b', 'org-c'], 'owners are sorted');
  assert.deepEqual(byOwner(items, SOURCES).get('org-a').itemIds, ['2', '4'], 'itemIds follow the input order');
  assert.deepEqual(byOwner([...items].reverse(), SOURCES).get('org-a').itemIds, ['4', '2'], 'and so are NOT a sorted, reader-facing order');
});

test('A1-4 a shared homepage host does not merge organisations; it is reported for evidence', () => {
  const items = [it('1', 'd-times'), it('2', 'e-post')];
  assert.equal(countOwners(items, SOURCES), 2, 'different ownerGroups stay different');
  assert.deepEqual(sharedHomepageAudit([...SOURCES.values()]), [{ host: 'shared.example', owners: ['org-d', 'org-e'], sourceIds: ['d-times', 'e-post'] }]);
  const same = [mk('x', 'o1', { homepage: 'https://h.example/a' }), mk('y', 'o1', { homepage: 'https://h.example/b' })];
  assert.deepEqual(sharedHomepageAudit(same), [], 'one owner on one host is not a finding');
});

test('A1-4b a reviewed shared host is documented without changing any count; an unreviewed one stays listed', () => {
  const all = [...SOURCES.values()];
  assert.equal(unreviewedSharedHosts(all, []).length, 1);
  const review = { host: 'shared.example', owners: ['org-e', 'org-d'], reviewedAt: '2026-12-01', conclusion: 'separately-owned', evidence: 'imprint pages name different companies' };
  assert.deepEqual(unreviewedSharedHosts(all, [review]), []);
  assert.equal(unreviewedSharedHosts(all, [{ ...review, evidence: '' }]).length, 1, 'a review without evidence does not count');
  assert.equal(unreviewedSharedHosts(all, [{ ...review, owners: ['org-d'] }]).length, 1, 'a review of different owners does not cover it');
  assert.equal(countOwners([it('1', 'd-times'), it('2', 'e-post')], SOURCES), 2, 'review or not, ownership is only the ownerGroup');
});

test('A1-5 missing owner or unknown source is an error, never a guess', () => {
  assert.throws(() => ownerOf({ id: 'z' }), /no ownerGroup/);
  assert.throws(() => ownerOf({ id: 'z', ownerGroup: '  ' }), /no ownerGroup/);
  assert.throws(() => byOwner([it('1', 'nope')], SOURCES), /unknown source nope/);
  assert.throws(() => countIndependentOwners([it('1', 'a-news'), it('2', 'nope')], SOURCES), /unknown source nope/, 'countIndependentOwners shares the contract');
  assert.throws(() => countOwners([it('1', 'nope')], SOURCES), /unknown source nope/);
  assert.throws(() => describeAttribution([it('1', 'nope')], SOURCES), /unknown source nope/);
  assert.equal(OWNER_RULE_VERSION, 'owner-1');
});

test('A1-6 the real register: every source has an owner, and every shared homepage host has a documented review', () => {
  for (const s of REGISTER.sources) assert.ok(ownerOf(s), s.id);
  const open = unreviewedSharedHosts(REGISTER.sources, REVIEWS);
  assert.deepEqual(open, [], `sources of different owners share a homepage host. Look for evidence, then add a record to config/shared-host-reviews.json (this documents the review; it never merges anything): ${JSON.stringify(open)}`);
});

// ---------- Part 2: what the code does today ----------

test('A1-7 same-organisation behaviour that is already correct: gates and penalties use owners', async () => {
  // Fixture world: specimen-times and placeholder-post share owner 'sample-media-group'.
  const reg = new Map(W.register.sources.map(s => [s.id, s]));
  const same = [{ id: 'p', src: 'specimen-times', at: '2026-11-25T08:00:00Z' }, { id: 'q', src: 'placeholder-post', at: '2026-11-25T09:00:00Z' }];
  const g = describeGroup('g1', same, reg);
  assert.equal(g.owners, 1);
  assert.equal(g.independent, 1);
  // Consumers gate on owners (snapshot.mjs: page = owners >= 2; rank.mjs: lead needs owners >= 2).
  const snap = await fixtureSnapshot();
  for (const grp of snap.groups) {
    assert.equal(grp.page, grp.owners >= 2, grp.id);
    const a = describeAttribution(grp.items.map(id => snap.items.find(i => i.id === id)), reg);
    assert.equal(grp.owners, a.publishers, `owners must equal the shared module's count (${grp.id})`);
    assert.equal(grp.independent, a.independent, `independent must equal the shared module's count (${grp.id})`);
  }
});

test('A2 (was D-ATTR-1, fixed) the snapshot counts publishing organisations, not feeds', () => {
  const reg = new Map(W.register.sources.map(s => [s.id, s]));
  const items = [{ id: 'p', src: 'specimen-times', at: '2026-11-25T08:00:00Z' }, { id: 'q', src: 'placeholder-post', at: '2026-11-25T09:00:00Z' }];
  const g = describeGroup('g1', items, reg);
  assert.deepEqual([g.publishers, g.owners, g.feeds, g.articles, g.independent], [1, 1, 2, 2, 1]);
  assert.equal(g.publishers, describeAttribution(items, reg).publishers, 'one rule, from the shared module');
  assert.equal(g.coverage, '2 articles from one publisher', 'two feeds of one organisation never read as "2 sources" or "2 publishers"');
});

const SRC = (id, owner, url) => ({ id, name: id, homepage: url, sourceType: 'independent-news', ownerGroup: owner, sections: ['uk'],
  rights: { fetch: { status: 'confirmed' }, analyse: { status: 'confirmed' }, group: { status: 'confirmed' }, headline: { status: 'confirmed' }, excerpt: { status: 'pending' }, images: { status: 'pending' }, embed: { status: 'pending' } } });
const NOW = Date.parse('2026-11-28T12:00:00Z');
const rss = (title, link, pub) => Buffer.from(`<?xml version="1.0"?><rss version="2.0"><channel><title>T</title><item><title>${title}</title><link>${link}</link><pubDate>${pub}</pubDate></item></channel></rss>`);
const TITLE = 'Government announces new rail fare freeze for commuters across England';

test('A2 (was D-ATTR-2, fixed) stored state and snapshot give the same publisher count', async () => {
  const a = SRC('feed-one', 'org-x', 'https://one.example/'), b = SRC('feed-two', 'org-x', 'https://one.example/politics');
  const fetchSource = async s => ({ status: 200, body: rss(TITLE, `https://one.example/${s.id}/story`, 'Fri, 27 Nov 2026 09:00:00 GMT') });
  const { state } = await collect({ register: { sources: [a, b] }, state: emptyState(), fetchSource, now: NOW });
  const groups = Object.values(state.groups);
  assert.equal(groups.length, 1, 'the two same-title reports form one group');
  const reg = new Map([a, b].map(s => [s.id, s]));
  const items = Object.values(state.items).map(i => ({ id: i.id, src: i.sourceId, at: i.publishedAt }));
  const g = describeGroup(groups[0].id, items, reg);
  assert.deepEqual([groups[0].publishers, g.publishers], [1, 1], 'state field and snapshot field mean the same thing');
  assert.equal(groups[0].publishers, describeAttribution(items, reg).publishers);
});

test('A3 (was D-ATTR-3, fixed) a changed headline on the same URL updates the current headline; no previous wording is kept without the history right', async () => {
  const s = SRC('feed-one', 'org-x', 'https://one.example/');
  const url = 'https://one.example/story';
  const run = (title, state) => collect({ register: { sources: [s] }, state, fetchSource: async () => ({ status: 200, body: rss(title, url, 'Fri, 27 Nov 2026 09:00:00 GMT') }), now: NOW });
  const first = await run(TITLE, emptyState());
  const second = await run(TITLE + ' (updated: freeze extended to March)', first.state);
  const stored = Object.values(second.state.items);
  assert.equal(stored.length, 1);
  assert.equal(stored[0].title, TITLE + ' (updated: freeze extended to March)', 'the current headline is the publisher\'s present wording');
  assert.deepEqual([second.stats.duplicates, second.stats.newItems], [1, 0]);
  assert.ok(!('rev' in stored[0]), 'this source has no headline-history right, so the earlier wording is not kept anywhere');
  assert.ok(!JSON.stringify(stored[0]).includes(TITLE + '"'), 'the earlier title does not survive');
});

test('A1-8 an unchanged title from the same source on a later run stays a duplicate (behaviour kept)', async () => {
  const s = SRC('feed-one', 'org-x', 'https://one.example/');
  const fetchSource = async () => ({ status: 200, body: rss(TITLE, 'https://one.example/story', 'Fri, 27 Nov 2026 09:00:00 GMT') });
  const a = await collect({ register: { sources: [s] }, state: emptyState(), fetchSource, now: NOW });
  const b = await collect({ register: { sources: [s] }, state: a.state, fetchSource, now: NOW });
  assert.deepEqual([a.stats.newItems, b.stats.newItems, b.stats.duplicates], [1, 0, 1]);
});

test('A1-10 two sources returning the same URL: one item, first source keeps it, no attribution or permission is transferred', async () => {
  const mkSrc = (id, owner, home, rights = {}, extra = {}) => ({ ...SRC(id, owner, home), ...extra, rights: { ...SRC(id, owner, home).rights, ...rights } });
  const url = 'https://a.example/story?utm_source=rss';
  const body = rss(TITLE, url, 'Fri, 27 Nov 2026 09:00:00 GMT');
  const fetchSource = async () => ({ status: 200, body });
  const run = register => collect({ register, state: emptyState(), fetchSource, now: NOW });

  // Both may display and group. The second source is allowed to link to a.example (linkHosts), so its item is not quarantined.
  const a = mkSrc('feed-a', 'org-a', 'https://a.example/'), b = mkSrc('feed-b', 'org-b', 'https://b.example/', {}, { linkHosts: ['a.example'] });
  const r1 = await run({ sources: [a, b] });
  const items = Object.values(r1.state.items);
  assert.equal(items.length, 1, 'canonical URL deduplication still applies across sources');
  assert.deepEqual([items[0].sourceId, items[0].ownerGroup], ['feed-a', 'org-a'], 'the first source in register order keeps the item');
  assert.equal(r1.stats.duplicates, 1);
  assert.equal(Object.values(r1.state.groups)[0].publishers, 1, 'the second source does not add a publisher');
  const flipped = Object.values((await run({ sources: [b, a] })).state.items);
  assert.deepEqual([flipped[0].sourceId, flipped[0].ownerGroup], ['feed-b', 'org-b'], 'which source wins depends on register order only (documented behaviour, not a design goal)');

  // Permissions are not transferred: if the first source has no headline or group right, the stored record carries no
  // title, and the second source's rights do not upgrade it.
  const noRights = mkSrc('feed-a', 'org-a', 'https://a.example/', { headline: { status: 'pending' }, group: { status: 'pending' } });
  const r2 = await run({ sources: [noRights, b] });
  const kept = Object.values(r2.state.items)[0];
  assert.equal(kept.sourceId, 'feed-a');
  assert.ok(!('title' in kept), 'no title is stored under the first source, and the second source does not supply one');
});

test('A1-9 every defect is recorded as fixed, with the step that fixed it', () => {
  assert.match(DEFECTS_DOC, /\| D-ATTR-3 \|[^\n]*\| \*\*Fixed in A3\*\* \|/, 'D-ATTR-3 is recorded as fixed in A3');
  for (const id of ['D-ATTR-1', 'D-ATTR-2']) assert.match(DEFECTS_DOC, new RegExp(`\\| ${id} \\|[^\\n]*\\| \\*\\*Fixed in A2\\*\\* \\|`), `${id} is recorded as fixed`);
});
