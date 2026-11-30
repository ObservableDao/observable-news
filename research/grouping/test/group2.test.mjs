// RESEARCH ONLY. group-2 story grouping: features, vetoes, organisation-counted
// joining, anti-chaining, permissions, migration from SimHash state and
// determinism. These tests describe an engine that FAILED acceptance; they keep
// it understandable and reproducible, not endorsed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Grouper2, headlineFeatures, summaryKeys, GROUP_RULES, PARAMS } from '../src/group2.mjs';
import { summaryGroupingAllowed, applyRightsWithSummary, validateRegisterWithTextScope } from '../src/summary-scope.mjs';
import { applyRights } from '../../../src/ingest/rights.mjs';
import { collectExperimental, emptyState } from '../src/harness.mjs';
import { readFileSync } from 'node:fs';
import { expectedFailure } from './expected-failure.mjs';

const T0 = Date.parse('2026-11-16T08:00:00Z');
let n = 0;
const rep = (title, owner, hours = 0, extra = {}) => ({ id: `i${++n}`, url: `https://${owner}.example/${n}`, publishedAt: new Date(T0 + hours * 3600e3).toISOString(), ownerGroup: owner, groupText: title, groupSummary: null, ...extra });
// Background reports give the word statistics a realistic spread.
const background = () => ['Council approves new budget for schools', 'Train services resume after signal fault', 'Hospital opens new cancer unit',
  'Museum reopens after refit', 'Police appeal for witnesses after crash', 'Ferry fares to rise in January', 'Shop prices fall for a second month',
  'Football club appoints new manager', 'University cuts courses to save money', 'Bus routes changed in city centre'].map((t, i) => rep(t, `bg${i}`, -10 + i));
const group = items => { const g = new Grouper2(); const res = g.addBatch([...background(), ...items]); return id => res.get(id).gid; };

test('E1 features: numbers with units, periods, places, event type, repeats, capitals', () => {
  const f = headlineFeatures('Brightwell to cut 1,200 jobs; £1.5bn charge as inflation hits 3.1pc in October');
  assert.ok(f.nums.includes('#n:1200') && f.nums.includes('#gbp:1500000000') && f.nums.includes('#%:3.1'));
  assert.deepEqual(headlineFeatures('Inflation at 3.1% in 2026').nums, ['#%:3.1'], 'years are not distinctive numbers');
  assert.deepEqual(f.months, [10]);
  assert.deepEqual(headlineFeatures('UK economy grew 0.2% in third quarter').quarters, [3]);
  assert.deepEqual(headlineFeatures('Large fire at Leeds warehouse').places, ['leeds']);
  assert.equal(headlineFeatures('Man charged with murder after stabbing').type, 'charge');
  assert.equal(headlineFeatures('Tern-2 lunar lander launch scrubbed minutes before lift-off').type, 'scrub', 'a scrubbed launch is a scrub');
  assert.equal(headlineFeatures('Typhoons scrambled again as aircraft approach').repeat, true);
  assert.equal(headlineFeatures('Ilsa Batters Scotland With Hurricane-Force Winds').cap.length, 0, 'title case carries no name evidence');
  assert.ok(headlineFeatures('Cumbria braced for Storm Ilsa overnight').cap.length >= 1);
  assert.equal(headlineFeatures('Strikes set for October as walkout looms').cap.length, 0, 'months are not names');
  assert.ok(summaryKeys('The Met Office warning covers the Highlands.').every(k => !/[A-Z ]/.test(k)), 'summaries are kept as hashed keys only');
});

test('E2 same event joins across wording and owners', () => {
  const a = rep('Storm Ilsa brings 90mph gusts to Scotland', 'o1'), b = rep('Scotland: Storm Ilsa disrupts rail and ferries', 'o2', 1), c = rep('Cumbria braced for Storm Ilsa overnight', 'o3', 3);
  const g = group([a, b, c]);
  assert.equal(g(a.id), g(b.id));
  assert.equal(g(a.id), g(c.id), 'different places, same named storm');
});

test('E3 vetoes: places, periods, decisions, incompatible types, repeats days apart', () => {
  const leeds = rep('Large fire at Leeds warehouse sends smoke across city', 'o1'), bristol = rep('Large fire at Bristol warehouse sends smoke across city', 'o2', 2);
  let g = group([leeds, bristol]);
  assert.notEqual(g(leeds.id), g(bristol.id), 'same words, different city');
  const cpi = rep('UK inflation falls to 3.1% in October', 'o1'), gdp = rep('UK inflation and growth: economy grew 0.2% in third quarter', 'o2', 4);
  g = group([cpi, gdp]);
  assert.notEqual(g(cpi.id), g(gdp.id), 'different reporting periods');
  const stab = rep('Man dies after stabbing in Coventry city centre', 'o1'), charge = rep('Man charged with murder after Coventry city centre stabbing', 'o2', 20);
  g = group([stab, charge]);
  assert.notEqual(g(stab.id), g(charge.id), 'a charge is a new decision, not the incident');
  const scrub = rep('Tern-2 lunar lander launch scrubbed after sensor fault', 'o1'), launch = rep('Tern-2 lunar lander launches on second attempt', 'o2', 30);
  g = group([scrub, launch]);
  assert.notEqual(g(scrub.id), g(launch.id), 'a launch after a scrub is a new attempt');
  const first = rep('RAF Typhoons scrambled to intercept Russian bombers', 'o1'), again = rep('RAF Typhoons scrambled again to intercept Russian bombers', 'o2', 60);
  g = group([first, again]);
  assert.notEqual(g(first.id), g(again.id), 'a repeat days later is a new occurrence');
  const far = rep('Storm Ilsa brings 90mph gusts to Scotland', 'o3', 0), later = rep('Storm Ilsa brings 90mph gusts to Scotland', 'o4', 80);
  g = group([far, later]);
  assert.notEqual(g(far.id), g(later.id), 'beyond the 72-hour window nothing joins');
});

// Seed reports straight into one group, to test the join rule in isolation.
const seeded = (members, gid = 'g1') => {
  const g = new Grouper2({ nextId: 100 });
  for (const m of [...background()]) g.seed({ id: m.id, url: m.url, title: m.groupText, publishedAt: m.publishedAt, ownerGroup: m.ownerGroup }, `b${m.id}`);
  for (const m of members) g.seed({ id: m.id, url: m.url, title: m.groupText, publishedAt: m.publishedAt, ownerGroup: m.ownerGroup }, gid);
  const events = []; g.trace = e => events.push(e);
  return { g, events };
};

test('E4 support is counted by organisation: one publisher\'s many articles cannot carry a join', () => {
  // Owner A wrote three articles in one wording; owners B and C reported the
  // event in other words. X repeats only A's wording.
  const a = [0, 1, 2].map(i => rep('Kestrel radar deal: Fife plant to build antennas for new radars', 'A', i * 0.2));
  const b = rep('MoD signs £1bn air defence contract', 'B', 0.5), c = rep('Six long-range systems ordered for UK airspace', 'C', 0.6);
  const x = rep('Fife plant to build antennas for Kestrel radar deal', 'D', 3);
  const { g, events } = seeded([...a, b, c]);
  const res = g.addBatch([x]);
  const seen = events.find(e => e.g === 'g1');
  assert.ok(seen, 'the group was considered');
  assert.ok(Math.abs(seen.support - 1 / 3) < 1e-9 || seen.why === 'weak', `support is 1 of 3 organisations, not 3 of 5 articles (got ${JSON.stringify(seen)})`);
  assert.notEqual(res.get(x.id).gid, 'g1', 'one organisation agreeing is not most organisations');
});

test('E5 no chaining without shared names: C matches B only, so C stays out of the A+B group', () => {
  const A = rep('Warehouse fire forces evacuation of nearby homes', 'o1');
  const B = rep('Evacuated families from warehouse fire moved to school hall', 'o2', 1);
  const C = rep('School hall families appeal for donations of winter clothes', 'o3', 2);
  const { g } = seeded([A, B]);
  assert.notEqual(g.addBatch([C]).get(C.id).gid, 'g1');
});

// The labelling rules make the protest announcement a separate event from the
// fine. group-2 joins it because "Wye" is a distinctive name shared with both
// reports. This diagnostic case is kept as a test of the CORRECT outcome, so a
// future grouper that fixes it makes this test pass visibly rather than break.
const wye = () => {
  const A = rep('Avonmere Water fined over sewage spills into River Wye', 'o1'), B = rep('River Wye sewage: Avonmere Water fined, campaigners call for clean-up', 'o2', 1);
  const C = rep('River Wye clean-up campaigners plan protest march', 'o3', 2);
  return { A, B, C, g: group([A, B, C]) };
};
test('E5c the two reports of the fine join (the part of the E5b case group-2 gets right)', () => {
  const { A, B, g } = wye();
  assert.equal(g(A.id), g(B.id));
});
expectedFailure('E5b a related but separate report that shares a distinctive name stays out of the group', 'group-2 lets a shared distinctive name override event separation (see RECORD.md, failure analysis)', () => {
  const { A, C, g } = wye();
  assert.notEqual(g(C.id), g(A.id), 'the protest announcement is a separate event from the fine');
});

test('E6 deterministic: batch order and incremental batches give the same groups and ids', () => {
  const items = [rep('Storm Ilsa brings 90mph gusts to Scotland', 'o1'), rep('Scotland: Storm Ilsa disrupts rail and ferries', 'o2', 1),
    rep('Large fire at Leeds warehouse sends smoke across city', 'o3', 2), rep('Leeds warehouse fire: residents told to shut windows', 'o4', 3), rep('Cumbria braced for Storm Ilsa overnight', 'o5', 4)];
  const run = list => { const g = new Grouper2(); const r = g.addBatch(list); return items.map(i => r.get(i.id).gid).join(','); };
  const once = run(items);
  assert.equal(run([...items].reverse()), once);
  // Incremental: the first two, then the rest after a restart from stored records.
  const g1 = new Grouper2(); const r1 = g1.addBatch(items.slice(0, 2));
  const g2 = new Grouper2({ nextId: g1.next });
  for (const it of items.slice(0, 2)) g2.seed({ id: it.id, url: it.url, title: it.groupText, publishedAt: it.publishedAt, ownerGroup: it.ownerGroup }, r1.get(it.id).gid);
  const r2 = g2.addBatch(items.slice(2));
  assert.equal(items.map(i => (r1.get(i.id) || r2.get(i.id)).gid).join(','), once);
});

test('E7 permissions: no group right means exact URL only; summaries need explicit, evidenced scope', () => {
  const noRight = rep('Storm Ilsa brings 90mph gusts to Scotland', 'o1', 0, { groupText: null });
  const other = rep('Storm Ilsa brings 90mph gusts to Scotland', 'o2', 1);
  const g = group([noRight, other]);
  assert.notEqual(g(noRight.id), g(other.id));
  const base = { rights: { group: { status: 'confirmed', basis: 'open-licence', clause: 'x' } }, evidence: { termsArchive: { status: 'archived', sha256: 'a'.repeat(64) } } };
  assert.equal(summaryGroupingAllowed(base), false, 'no textScope: headlines only');
  assert.equal(summaryGroupingAllowed({ ...base, rights: { group: { ...base.rights.group, textScope: 'headline-and-summary' } } }), false, 'scope without the clause');
  const full = { ...base, rights: { group: { ...base.rights.group, textScope: 'headline-and-summary', textScopeClause: 'The terms permit automated reading of summaries.' } } };
  assert.equal(summaryGroupingAllowed(full), true);
  assert.equal(summaryGroupingAllowed({ ...full, evidence: { termsArchive: { status: 'pending' } } }), false, 'scope without archived terms');
  const src = { ...full, homepage: 'https://x.example/', sourceType: 'independent-news', ownerGroup: 'x', sections: ['uk'], rights: { ...Object.fromEntries(['fetch', 'analyse', 'headline', 'excerpt', 'images', 'embed'].map(r => [r, { status: 'confirmed', basis: 'open-licence', clause: 'x', maxChars: 100 }])), group: full.rights.group } };
  assert.equal(applyRightsWithSummary({ title: 't', summary: 's' }, src).groupSummary, 's');
  assert.equal(applyRights({ title: 't', summary: 's' }, src).groupSummary, undefined, 'production applyRights never offers a summary to grouping');
  assert.equal(applyRightsWithSummary({ title: 't', summary: 's' }, { ...src, rights: { ...src.rights, group: base.rights.group } }).groupSummary, null);
  // The real register: valid, and no real source has summary scope today.
  const REAL = JSON.parse(readFileSync(new URL('../../../config/sources.json', import.meta.url), 'utf8'));
  assert.deepEqual(validateRegisterWithTextScope(REAL).errors, []);
  assert.deepEqual(REAL.sources.filter(s => summaryGroupingAllowed(s)).map(s => s.id), [], 'no real source is evidenced for summary grouping');
  const bad = structuredClone(REAL); bad.sources[0].rights.group.textScope = 'headline-and-summary';
  assert.ok(validateRegisterWithTextScope(bad).errors.some(e => e.startsWith('text-scope-without-evidence')));
  const wrong = structuredClone(REAL); wrong.sources[0].rights.headline.textScope = 'headline';
  assert.ok(validateRegisterWithTextScope(wrong).errors.some(e => e.startsWith('text-scope-on-wrong-right')));
});

// A minimal register and feed for collect() tests.
const SRC = (id, owner = id) => ({ id, name: id, homepage: `https://${id}.example/`, sourceType: 'independent-news', ownerGroup: owner, sections: ['uk'], feeds: [{ url: `https://${id}.example/feed.xml`, verified: true }],
  rights: Object.fromEntries(['fetch', 'analyse', 'group', 'headline', 'excerpt', 'images', 'embed'].map(r => [r, { status: r === 'excerpt' || r === 'images' || r === 'embed' ? 'pending' : 'confirmed', basis: 'open-licence', clause: 'x' }])),
  evidence: { termsArchive: { status: 'pending' } } });
const rss = (s, items) => `<?xml version="1.0"?><rss version="2.0"><channel><title>${s.id}</title><link>${s.homepage}</link>${items.map(i => `<item><title>${i.title}</title><link>${i.link}</link><pubDate>${new Date(i.at).toUTCString()}</pubDate></item>`).join('')}</channel></rss>`;
const feedOf = byId => async s => ({ status: 200, body: Buffer.from(rss(s, byId[s.id] || [])) });

test('E8 migration: switching from SimHash keeps every existing assignment and continues ids', async () => {
  const register = { sources: [SRC('a'), SRC('b'), SRC('c')] };
  const day = 86400e3, t1 = T0, t2 = T0 + day;
  const feeds = { a: [{ title: 'Storm Ilsa brings 90mph gusts to Scotland', link: 'https://a.example/1', at: t1 - 3600e3 }], b: [{ title: 'Large fire at Leeds warehouse sends smoke across city', link: 'https://b.example/1', at: t1 - 1800e3 }] };
  const old = (await collectExperimental({ register, state: emptyState(), fetchSource: feedOf(feeds), now: t1, engine: 'simhash-1' })).state;
  const before = Object.fromEntries(Object.entries(old.items).map(([k, v]) => [k, v.groupId]));
  const st = JSON.parse(JSON.stringify(old)); delete st.groupRules;   // a state written before rules were recorded
  feeds.c = [{ title: 'Scotland: Storm Ilsa disrupts rail and ferries', link: 'https://c.example/1', at: t2 - 3600e3 }];
  const r = await collectExperimental({ register, state: st, fetchSource: feedOf(feeds), now: t2, engine: GROUP_RULES });
  for (const [k, gid] of Object.entries(before)) assert.equal(r.state.items[k].groupId, gid, 'an existing story keeps its group, so its URL');
  assert.equal(r.state.groupRules, GROUP_RULES);
  assert.equal(r.state.groupRulesPrevious, 'simhash-1');
  const ids = Object.values(r.state.items).map(i => Number(i.groupId.slice(1)));
  assert.equal(new Set(Object.values(r.state.items).map(i => i.groupId)).size <= 3, true);
  assert.ok(Math.max(...ids) < r.state.nextGroupId, 'ids continue from the stored counter');
});

test('E9 owners are counted from the stored reports, past 48 hours as well', async () => {
  const register = { sources: [SRC('a'), SRC('b'), SRC('c')] };
  const h = 3600e3;
  const feeds = { a: [{ title: 'Storm Ilsa brings 90mph gusts to Scotland', link: 'https://a.example/1', at: T0 }], b: [{ title: 'Storm Ilsa: Scotland braced for 90mph gusts', link: 'https://b.example/1', at: T0 + 2 * h }] };
  let st = (await collectExperimental({ register, state: emptyState(), fetchSource: feedOf(feeds), now: T0 + 3 * h, engine: GROUP_RULES })).state;
  feeds.a = []; feeds.b = [];
  feeds.c = [{ title: 'Storm Ilsa clean-up begins in Scotland as gusts ease', link: 'https://c.example/1', at: T0 + 30 * h }];
  st = (await collectExperimental({ register, state: st, fetchSource: feedOf(feeds), now: T0 + 50 * h, engine: GROUP_RULES })).state;
  for (const g of Object.values(st.groups)) assert.equal(g.publishers, new Set(Object.values(st.items).filter(i => i.groupId === g.id).map(i => i.ownerGroup)).size);
  const gid = st.items[Object.keys(st.items).find(k => st.items[k].url === 'https://c.example/1')].groupId;
  const owners = new Set(Object.values(st.items).filter(i => i.groupId === gid).map(i => i.ownerGroup));
  assert.equal(st.groups[gid].publishers, owners.size);
});

test('E10 group-2 rules are versioned: changing a parameter needs a new version', () => {
  assert.equal(GROUP_RULES, 'group-2');
  assert.ok(Object.isFrozen(PARAMS));
  assert.deepEqual(Object.keys(PARAMS).sort(), ['anchorBonus', 'centroid', 'decayPerDay', 'longGapHours', 'maxPosting', 'minShared', 'numberBonus', 'placeWeight', 'queryTerms', 'seedExtraHours', 'strong', 'summaryWeight', 'support', 'supportShare', 'windowHours']);
});
