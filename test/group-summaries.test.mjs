// Stored group summaries (state.groups) must describe the reports the state
// still holds: after retention pruning, a group's itemCount, publishers
// (independent organisations) and firstSeen are recounted from its retained
// reports, whether or not the group received a new report in that run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collect, emptyState } from '../src/ingest/collect.mjs';

const H = 3600e3, T0 = Date.parse('2026-11-16T08:00:00Z');
const SRC = (id, owner = id) => ({ id, name: id, homepage: `https://${id}.example/`, sourceType: 'independent-news', ownerGroup: owner, sections: ['uk'],
  feeds: [{ url: `https://${id}.example/feed.xml`, verified: true }],
  rights: Object.fromEntries(['fetch', 'analyse', 'group', 'headline', 'excerpt', 'images', 'embed'].map(r => [r, { status: ['excerpt', 'images', 'embed'].includes(r) ? 'pending' : 'confirmed', basis: 'open-licence', clause: 'x' }])),
  evidence: { termsArchive: { status: 'pending' } } });
const rss = (s, items) => `<?xml version="1.0"?><rss version="2.0"><channel><title>${s.id}</title><link>${s.homepage}</link>${items.map(i => `<item><title>${i.title}</title><link>${i.link}</link><pubDate>${new Date(i.at).toUTCString()}</pubDate></item>`).join('')}</channel></rss>`;
const feedOf = byId => async s => ({ status: 200, body: Buffer.from(rss(s, byId[s.id] || [])) });

function recount(state) {
  const out = {};
  for (const it of Object.values(state.items)) {
    const g = out[it.groupId] || (out[it.groupId] = { itemCount: 0, owners: new Set(), firstSeen: it.publishedAt, lastSeen: it.publishedAt });
    g.itemCount++; g.owners.add(it.ownerGroup);
    if (it.publishedAt < g.firstSeen) g.firstSeen = it.publishedAt;
    if (it.publishedAt > g.lastSeen) g.lastSeen = it.publishedAt;
  }
  return out;
}
const assertSummariesMatch = state => {
  const r = recount(state);
  for (const g of Object.values(state.groups)) {
    const want = r[g.id];
    assert.ok(want, `group ${g.id} kept with no retained reports`);
    assert.equal(g.itemCount, want.itemCount, `group ${g.id} itemCount`);
    assert.equal(g.publishers, want.owners.size, `group ${g.id} publishers (independent organisations)`);
    assert.equal(g.firstSeen, want.firstSeen, `group ${g.id} firstSeen`);
  }
};

test('S1 pruning old reports updates the summaries of groups that received nothing new', async () => {
  // Two organisations report the same headline 30 hours apart (SimHash joins
  // them). Retention is 2 days, so 60 hours later the first report is pruned
  // while the group survives through the second.
  const register = { sources: [SRC('a'), SRC('b')] };
  const headline = 'Storm Ilsa brings 90mph gusts to Scotland as amber warnings take effect';
  const feeds = { a: [{ title: headline, link: 'https://a.example/1', at: T0 }], b: [] };
  let st = (await collect({ register, state: emptyState(), fetchSource: feedOf(feeds), now: T0 + H, retentionDays: 2 })).state;
  feeds.b = [{ title: headline, link: 'https://b.example/1', at: T0 + 30 * H }];
  st = (await collect({ register, state: st, fetchSource: feedOf(feeds), now: T0 + 31 * H, retentionDays: 2 })).state;
  const gid = Object.values(st.items)[0].groupId;
  assert.equal(new Set(Object.values(st.items).map(i => i.groupId)).size, 1, 'setup: both reports in one group');
  assert.deepEqual([st.groups[gid].itemCount, st.groups[gid].publishers], [2, 2], 'setup: two reports, two organisations');
  feeds.a = []; feeds.b = [];
  st = (await collect({ register, state: st, fetchSource: feedOf(feeds), now: T0 + 60 * H, retentionDays: 2 })).state;
  assert.equal(Object.keys(st.items).length, 1, 'the first report was pruned');
  assertSummariesMatch(st);
});

test('S2 a group whose reports are all pruned is removed, even if its lastSeen is recent', async () => {
  const register = { sources: [SRC('a')] };
  const feeds = { a: [{ title: 'Large fire at Leeds warehouse sends smoke across city', link: 'https://a.example/1', at: T0 }] };
  let st = (await collect({ register, state: emptyState(), fetchSource: feedOf(feeds), now: T0 + H, retentionDays: 2 })).state;
  feeds.a = [];
  st = (await collect({ register, state: st, fetchSource: feedOf(feeds), now: T0 + 49 * H, retentionDays: 2 })).state;
  assertSummariesMatch(st);
  assert.equal(Object.keys(st.groups).length, Object.keys(recount(st)).length);
});

// ---------- further regression coverage
const HEADLINE = 'Storm Ilsa brings 90mph gusts to Scotland as amber warnings take effect';
const run = async (register, state, feeds, now, retentionDays = 2) => (await collect({ register, state, fetchSource: feedOf(feeds), now, retentionDays })).state;
const iso = t => new Date(t).toISOString();

test('S3 a group that receives a new report in the same run is counted from retained reports only', async () => {
  const register = { sources: [SRC('a'), SRC('b'), SRC('c')] };
  const feeds = { a: [{ title: HEADLINE, link: 'https://a.example/1', at: T0 }], b: [{ title: HEADLINE, link: 'https://b.example/1', at: T0 + 30 * H }], c: [] };
  let st = await run(register, emptyState(), feeds, T0 + 31 * H);
  feeds.c = [{ title: HEADLINE, link: 'https://c.example/1', at: T0 + 59 * H }];
  st = await run(register, st, feeds, T0 + 60 * H); // a is pruned in this run; c joins
  const gid = Object.values(st.items)[0].groupId;
  assert.equal(new Set(Object.values(st.items).map(i => i.groupId)).size, 1, 'b and c share the group');
  assert.deepEqual(st.groups[gid], { id: gid, firstSeen: iso(T0 + 30 * H), lastSeen: iso(T0 + 59 * H), itemCount: 2, publishers: 2 });
  assertSummariesMatch(st);
});

test('S4 groups with nothing pruned and nothing new are left exactly as they were', async () => {
  const register = { sources: [SRC('a'), SRC('b')] };
  const feeds = { a: [{ title: HEADLINE, link: 'https://a.example/1', at: T0 }, { title: 'Large fire at Leeds warehouse sends smoke across city', link: 'https://a.example/2', at: T0 + H }], b: [{ title: HEADLINE, link: 'https://b.example/1', at: T0 + 2 * H }] };
  const st1 = await run(register, emptyState(), feeds, T0 + 3 * H, 7);
  const before = structuredClone(st1.groups);
  feeds.a = []; feeds.b = [];
  const st2 = await run(register, st1, feeds, T0 + 5 * H, 7);
  assert.deepEqual(st2.groups, before);
  assertSummariesMatch(st2);
});

test('S5 publishers counts independent organisations, not feeds, and drops when an organisation\'s only report is pruned', async () => {
  // a and a2 are two feeds of one owner; b is a second organisation.
  const register = { sources: [SRC('a', 'ownerA'), SRC('a2', 'ownerA'), SRC('b', 'ownerB')] };
  const feeds = {
    a: [{ title: HEADLINE, link: 'https://a.example/1', at: T0 }],
    a2: [{ title: HEADLINE, link: 'https://a2.example/1', at: T0 + H }],
    b: [{ title: HEADLINE, link: 'https://b.example/1', at: T0 + 30 * H }],
  };
  let st = await run(register, emptyState(), feeds, T0 + 31 * H);
  const gid = Object.values(st.items)[0].groupId;
  assert.deepEqual([st.groups[gid].itemCount, st.groups[gid].publishers], [3, 2], 'three reports, two organisations');
  for (const k of Object.keys(feeds)) feeds[k] = [];
  st = await run(register, st, feeds, T0 + 60 * H); // both ownerA reports pruned, b retained
  assert.deepEqual([st.groups[gid].itemCount, st.groups[gid].publishers], [1, 1]);
  assertSummariesMatch(st);
});

test('S6 firstSeen moves to the earliest retained report; lastSeen stays at the latest', async () => {
  const register = { sources: [SRC('a'), SRC('b'), SRC('c')] };
  const feeds = { a: [{ title: HEADLINE, link: 'https://a.example/1', at: T0 }], b: [{ title: HEADLINE, link: 'https://b.example/1', at: T0 + 20 * H }], c: [{ title: HEADLINE, link: 'https://c.example/1', at: T0 + 40 * H }] };
  let st = await run(register, emptyState(), { ...feeds, b: [], c: [] }, T0 + H);
  st = await run(register, st, { ...feeds, c: [] }, T0 + 21 * H);
  st = await run(register, st, feeds, T0 + 41 * H);
  const gid = Object.values(st.items)[0].groupId;
  assert.equal(st.groups[gid].firstSeen, iso(T0), 'setup: nothing pruned yet');
  for (const k of Object.keys(feeds)) feeds[k] = [];
  st = await run(register, st, feeds, T0 + 55 * H); // cutoff T0+7h: a pruned
  assert.deepEqual([st.groups[gid].firstSeen, st.groups[gid].lastSeen, st.groups[gid].itemCount], [iso(T0 + 20 * H), iso(T0 + 40 * H), 2]);
  st = await run(register, st, feeds, T0 + 75 * H); // cutoff T0+27h: b pruned
  assert.deepEqual([st.groups[gid].firstSeen, st.groups[gid].lastSeen, st.groups[gid].itemCount], [iso(T0 + 40 * H), iso(T0 + 40 * H), 1]);
  assertSummariesMatch(st);
});

test('S7 repeated runs are idempotent: re-serving the same feeds, or none, changes nothing', async () => {
  const register = { sources: [SRC('a'), SRC('b')] };
  const feeds = { a: [{ title: HEADLINE, link: 'https://a.example/1', at: T0 }], b: [{ title: HEADLINE, link: 'https://b.example/1', at: T0 + 30 * H }] };
  const st1 = await run(register, emptyState(), feeds, T0 + 60 * H);
  const snap = structuredClone({ groups: st1.groups, items: st1.items, nextGroupId: st1.nextGroupId });
  const st2 = await run(register, st1, feeds, T0 + 60 * H);
  const st3 = await run(register, st2, { a: [], b: [] }, T0 + 60 * H);
  assert.deepEqual({ groups: st3.groups, items: st3.items, nextGroupId: st3.nextGroupId }, snap);
  assertSummariesMatch(st3);
});

test('S8 a persisted and reloaded state keeps correct summaries and still joins new reports to its groups', async () => {
  const register = { sources: [SRC('a'), SRC('b'), SRC('c')] };
  const feeds = { a: [{ title: HEADLINE, link: 'https://a.example/1', at: T0 }], b: [{ title: HEADLINE, link: 'https://b.example/1', at: T0 + 30 * H }], c: [] };
  let st = await run(register, emptyState(), feeds, T0 + 31 * H);
  st = JSON.parse(JSON.stringify(await run(register, st, { a: [], b: [], c: [] }, T0 + 60 * H))); // prune, then write and reload
  assertSummariesMatch(st);
  const gid = Object.values(st.items)[0].groupId;
  st = await run(register, st, { a: [], b: [], c: [{ title: HEADLINE, link: 'https://c.example/1', at: T0 + 61 * H }] }, T0 + 62 * H);
  assert.equal(new Set(Object.values(st.items).map(i => i.groupId)).size, 1, 'the new report joined the reloaded group');
  assert.deepEqual([st.groups[gid].itemCount, st.groups[gid].publishers], [2, 2]);
  assertSummariesMatch(st);
});

test('S9 summaries left stale by an earlier version are corrected on the next run', async () => {
  const register = { sources: [SRC('a')] };
  const feeds = { a: [{ title: HEADLINE, link: 'https://a.example/1', at: T0 }] };
  let st = await run(register, emptyState(), feeds, T0 + H, 7);
  const gid = Object.values(st.items)[0].groupId;
  st.groups[gid] = { id: gid, firstSeen: iso(T0 - 40 * H), lastSeen: iso(T0), itemCount: 9, publishers: 5 };
  st.groups.g99 = { id: 'g99', firstSeen: iso(T0), lastSeen: iso(T0 + H), itemCount: 3, publishers: 2 }; // no retained reports
  st = await run(register, st, feeds, T0 + 2 * H, 7);
  assert.equal(st.groups.g99, undefined);
  assert.deepEqual(st.groups[gid], { id: gid, firstSeen: iso(T0), lastSeen: iso(T0), itemCount: 1, publishers: 1 });
});

test('S10 removing a group never lets its id be reused', async () => {
  const register = { sources: [SRC('a')] };
  const feeds = { a: [{ title: 'Large fire at Leeds warehouse sends smoke across city', link: 'https://a.example/1', at: T0 }] };
  let st = await run(register, emptyState(), feeds, T0 + H);
  const firstId = Object.values(st.items)[0].groupId;
  st = await run(register, st, { a: [] }, T0 + 60 * H); // everything pruned, group removed
  assert.equal(Object.keys(st.groups).length, 0);
  st = await run(register, st, { a: [{ title: 'Large fire at Leeds warehouse sends smoke across city', link: 'https://a.example/2', at: T0 + 59 * H }] }, T0 + 61 * H);
  const secondId = Object.values(st.items)[0].groupId;
  assert.notEqual(secondId, firstId);
});
