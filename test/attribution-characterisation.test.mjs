// M2A step A1: characterisation tests for attribution and the shared owner rule.
// Part 1 is the intended rule (permanent). Part 2 pins DEFECTS that exist today;
// each pin fails when its defect is fixed, so the fix must replace it with a real
// test (docs/attribution/KNOWN-DEFECTS.md). Nothing here changes site or grouping behaviour.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { byOwner, countOwners, countIndependentOwners, describeAttribution, sharedHomepageAudit, ownerOf, OWNER_RULE_VERSION } from '../src/site/attribution.mjs';
import { describeGroup } from '../src/site/rank.mjs';
import { collect, emptyState } from '../src/ingest/collect.mjs';
import { fixtureSnapshot } from '../scripts/build-site-data.mjs';
import * as W from '../fixtures/site/world.mjs';

const REGISTER = JSON.parse(readFileSync(new URL('../config/sources.json', import.meta.url), 'utf8'));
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

test('A1-3 the result never depends on item order', () => {
  const items = [it('1', 'b-news'), it('2', 'a-news'), it('3', 'c-gov'), it('4', 'a-politics')];
  const fwd = describeAttribution(items, SOURCES), rev = describeAttribution([...items].reverse(), SOURCES);
  assert.deepEqual([fwd.publishers, fwd.owners], [rev.publishers, rev.owners]);
  assert.deepEqual([...byOwner(items, SOURCES).keys()], ['org-a', 'org-b', 'org-c']);
});

test('A1-4 a shared homepage host does not merge organisations; it is reported for evidence', () => {
  const items = [it('1', 'd-times'), it('2', 'e-post')];
  assert.equal(countOwners(items, SOURCES), 2, 'different ownerGroups stay different');
  assert.deepEqual(sharedHomepageAudit([...SOURCES.values()]), [{ host: 'shared.example', owners: ['org-d', 'org-e'], sourceIds: ['d-times', 'e-post'] }]);
  const same = [mk('x', 'o1', { homepage: 'https://h.example/a' }), mk('y', 'o1', { homepage: 'https://h.example/b' })];
  assert.deepEqual(sharedHomepageAudit(same), [], 'one owner on one host is not a finding');
});

test('A1-5 missing owner or unknown source is an error, never a guess', () => {
  assert.throws(() => ownerOf({ id: 'z' }), /no ownerGroup/);
  assert.throws(() => ownerOf({ id: 'z', ownerGroup: '  ' }), /no ownerGroup/);
  assert.throws(() => byOwner([it('1', 'nope')], SOURCES), /unknown source nope/);
  assert.equal(OWNER_RULE_VERSION, 'owner-1');
});

test('A1-6 the real register: every source has an owner, and no two organisations share a homepage host without being listed', () => {
  for (const s of REGISTER.sources) assert.ok(ownerOf(s), s.id);
  const audit = sharedHomepageAudit(REGISTER.sources);
  assert.deepEqual(audit, [], `sources of different owners share a homepage host (look for evidence, do not merge): ${JSON.stringify(audit)}`);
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

test('KNOWN DEFECT D-ATTR-1: the snapshot counts feeds as publishers (do not treat as desired)', () => {
  const reg = new Map(W.register.sources.map(s => [s.id, s]));
  const items = [{ id: 'p', src: 'specimen-times', at: '2026-11-25T08:00:00Z' }, { id: 'q', src: 'placeholder-post', at: '2026-11-25T09:00:00Z' }];
  const g = describeGroup('g1', items, reg);
  const corrected = describeAttribution(items, reg).publishers;
  pinDefect('D-ATTR-1', { observed: g.publishers, defective: 2, corrected });
  assert.equal(corrected, 1, 'the shared rule gives one organisation');
});

const SRC = (id, owner, url) => ({ id, name: id, homepage: url, sourceType: 'independent-news', ownerGroup: owner, sections: ['uk'],
  rights: { fetch: { status: 'confirmed' }, analyse: { status: 'confirmed' }, group: { status: 'confirmed' }, headline: { status: 'confirmed' }, excerpt: { status: 'pending' }, images: { status: 'pending' }, embed: { status: 'pending' } } });
const NOW = Date.parse('2026-11-28T12:00:00Z');
const rss = (title, link, pub) => Buffer.from(`<?xml version="1.0"?><rss version="2.0"><channel><title>T</title><item><title>${title}</title><link>${link}</link><pubDate>${pub}</pubDate></item></channel></rss>`);
const TITLE = 'Government announces new rail fare freeze for commuters across England';

test('KNOWN DEFECT D-ATTR-2: stored state and snapshot disagree on the publisher count (do not treat as desired)', async () => {
  const a = SRC('feed-one', 'org-x', 'https://one.example/'), b = SRC('feed-two', 'org-x', 'https://one.example/politics');
  const fetchSource = async s => ({ status: 200, body: rss(TITLE, `https://one.example/${s.id}/story`, 'Fri, 27 Nov 2026 09:00:00 GMT') });
  const { state } = await collect({ register: { sources: [a, b] }, state: emptyState(), fetchSource, now: NOW });
  const groups = Object.values(state.groups);
  assert.equal(groups.length, 1, 'the two same-title reports form one group');
  const reg = new Map([a, b].map(s => [s.id, s]));
  const items = Object.values(state.items).map(i => ({ id: i.id, src: i.sourceId, at: i.publishedAt }));
  const snapshotCount = describeGroup(groups[0].id, items, reg).publishers;
  const corrected = describeAttribution(items, reg).publishers;
  assert.equal(groups[0].publishers, corrected, 'the stored state already uses the corrected rule (one organisation)');
  pinDefect('D-ATTR-2', { observed: [groups[0].publishers, snapshotCount], defective: [1, 2], corrected: [1, 1] });
});

test('KNOWN DEFECT D-ATTR-3: a changed headline on the same URL is ignored (do not treat as desired)', async () => {
  const s = SRC('feed-one', 'org-x', 'https://one.example/');
  const url = 'https://one.example/story';
  const run = (title, state) => collect({ register: { sources: [s] }, state, fetchSource: async () => ({ status: 200, body: rss(title, url, 'Fri, 27 Nov 2026 09:00:00 GMT') }), now: NOW });
  const first = await run(TITLE, emptyState());
  const second = await run(TITLE + ' (updated: freeze extended to March)', first.state);
  const stored = Object.values(second.state.items);
  assert.equal(stored.length, 1);
  assert.ok(!('revisions' in stored[0]) && !('previousTitles' in stored[0]), 'no revision record exists');
  pinDefect('D-ATTR-3', {
    observed: { title: stored[0].title, duplicates: second.stats.duplicates, newItems: second.stats.newItems },
    defective: { title: TITLE, duplicates: 1, newItems: 0 },
    corrected: { title: TITLE + ' (updated: freeze extended to March)', duplicates: 0, newItems: 0, revisionRecorded: true },
  });
});

test('A1-8 unchanged titles and a second source with the same URL stay duplicates (behaviour kept)', async () => {
  const s = SRC('feed-one', 'org-x', 'https://one.example/');
  const fetchSource = async () => ({ status: 200, body: rss(TITLE, 'https://one.example/story', 'Fri, 27 Nov 2026 09:00:00 GMT') });
  const a = await collect({ register: { sources: [s] }, state: emptyState(), fetchSource, now: NOW });
  const b = await collect({ register: { sources: [s] }, state: a.state, fetchSource, now: NOW });
  assert.deepEqual([a.stats.newItems, b.stats.newItems, b.stats.duplicates], [1, 0, 1]);
});

test('A1-9 every defect named in a pin is documented with its fixing step', () => {
  for (const id of ['D-ATTR-1', 'D-ATTR-2', 'D-ATTR-3']) assert.match(DEFECTS_DOC, new RegExp(`\\| ${id} \\|[^\\n]*\\| (A2|A3, after A4) \\|`), id);
});
