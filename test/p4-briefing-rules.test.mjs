// P4 corrective review: the precedence of the briefing rules, and what happens when they cannot all be met.
//
// These tests use an ORACLE written independently of src/personal/briefing.mjs: it re-derives, from the shared candidate list alone, what the
// stated precedence requires, and checks every edition against it. Fictional data only; no network, no Astro.
//
// The precedence (docs/product/P4-SCOPE.md, "Precedence of the briefing rules"):
//   0. Hard limits, never broken: only stories whose lead source permits the headline to be displayed and that fall inside the window;
//      at most 12 items; one item per story group; at most three items led by one publishing ORGANISATION (ownerGroup).
//   1. Top-story floor: the first three stories reported by two or more publishers, by the shared score.
//   2. Section guarantee: UK, World and Business each keep one item where an eligible story exists.
//   3. General-news share: at least GENERAL_FLOOR (six) of the twelve items, or every eligible general story if there are fewer.
//   4. Preferences: more and less change order and prominence, and which optional items come next, never rules 1 to 3.
//   5. The shared score order.
// A rule that cannot be met because a rule above it, or a lack of eligible stories, prevents it is REPORTED (edition.shortfalls), not hidden.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LEVELS, GENERAL_LAUNCHES, topicsOf, groupTopics, groupLevel, groupDecision, emptyPreferences } from '../src/personal/preferences.mjs';
import { personalSelector, TOP_FLOOR, GENERAL_FLOOR } from '../src/personal/briefing.mjs';
import { editionCandidates, CAP, MAX_LEADS_PER_PUBLISHER } from '../src/site/edition.mjs';
import { PATCHES } from '../src/personal/app/patches.mjs';

const RAW = JSON.parse(readFileSync(new URL('../config/taxonomy.json', import.meta.url), 'utf8'));
const TOPICS = topicsOf(RAW);
const launchOfSection = id => (RAW.sections.find(s => s.id === id) || {}).launch || null;
const SELECT = prefs => personalSelector({ prefs, topics: TOPICS, launchNames: RAW.launchSections, launchOfSection });
const SECTION_FOR_LAUNCH = { uk: 'uk', world: 'world', business: 'business', 'science-space': 'science', 'technology-ai': 'technology', 'defence-aerospace': 'defence' };
const DATE = '2026-12-06', TO = Date.UTC(2026, 11, 6, 5, 45), FROM = Date.UTC(2026, 11, 5, 6, 0);

// ---- a scenario builder: explicit sources (with owner organisation and headline permission) and groups (launch, member sources in order) ----
// The first member is the lead (equal source type, earliest). Groups listed earlier are fresher, so they score higher among equals.
function scenario({ sources, groups }) {
  const srcMap = new Map(), items = new Map(), gs = []; let n = 0;
  for (const [id, v] of Object.entries(sources)) srcMap.set(id, { id, ownerGroup: v.org, sourceType: v.type || 'independent-news', rights: { headline: { status: v.headline || 'confirmed' } } });
  groups.forEach((g, gi) => {
    const t0 = TO - (gi + 1) * 9 * 60_000, ids = [];
    g.members.forEach((s, j) => { const id = `i${n++}`; items.set(id, { id, src: s, at: new Date(t0 + j * 1000).toISOString() }); ids.push(id); });
    gs.push({ id: g.id, items: ids, section: SECTION_FOR_LAUNCH[g.launch], tags: g.tags || [] });
  });
  return { date: DATE, builtAt: new Date(TO).toISOString(), groups: gs, items, sources: srcMap, launchOf: g => launchOfSection(g.section), consulted: { items: items.size, sources: srcMap.size } };
}
const orgsOf = (prefix, org, k) => Object.fromEntries(Array.from({ length: k }, (_, i) => [`${prefix}${i + 1}`, { org }]));
const distinct = (prefix, k) => Object.fromEntries(Array.from({ length: k }, (_, i) => [`${prefix}${i + 1}`, { org: `${prefix}${i + 1}-org` }]));
const leadOrg = (args, e) => args.sources.get(args.items.get(e.lead).src).ownerGroup;
const isGeneral = e => GENERAL_LAUNCHES.includes(e.launch);
const shortfall = (ed, rule, launch) => (ed.shortfalls || []).find(s => s.rule === rule && (launch === undefined || s.launch === launch));

// ---- the oracle ----
function check(ed, args, prefs, label) {
  const { candidates } = editionCandidates(args);
  const eligible = candidates.filter(c => args.sources.get(c.lead.src).rights.headline.status === 'confirmed');
  const idx = new Map(candidates.map((c, i) => [c.g.id, i])), byId = new Map(candidates.map(c => [c.g.id, c]));
  const ids = ed.items.map(e => e.group), orgCount = {};
  for (const e of ed.items) orgCount[leadOrg(args, e)] = (orgCount[leadOrg(args, e)] || 0) + 1;
  // 0. hard limits
  assert.ok(ed.items.length <= CAP, `${label}: at most ${CAP} items`);
  assert.equal(new Set(ids).size, ids.length, `${label}: one item per group`);
  for (const id of ids) assert.ok(eligible.some(c => c.g.id === id), `${label}: ${id} is eligible (headline permitted)`);
  for (const [o, k] of Object.entries(orgCount)) assert.ok(k <= MAX_LEADS_PER_PUBLISHER, `${label}: organisation ${o} leads ${k} items`);
  const atCap = c => (orgCount[args.sources.get(c.lead.src).ownerGroup] || 0) >= MAX_LEADS_PER_PUBLISHER;
  const picked = new Set(ids);
  // 1. top-story floor
  const top = eligible.filter(c => c.owners >= 2).slice(0, TOP_FLOOR).map(c => c.g.id);
  assert.deepEqual(ids.slice(0, top.length), top, `${label}: the top stories come first, unchanged by preferences`);
  assert.deepEqual(ed.items.filter(e => e.why.rule === 'top').map(e => e.group), top, `${label}: exactly those are explained as top stories`);
  const sTop = shortfall(ed, 'top');
  assert.equal(!!sTop, top.length < TOP_FLOOR, `${label}: a top-story shortfall is reported exactly when fewer than ${TOP_FLOOR} qualify`);
  if (sTop) assert.deepEqual([sTop.wanted, sTop.got, sTop.reason], [TOP_FLOOR, top.length, 'not-enough-stories']);
  // 2. section guarantees
  for (const l of GENERAL_LAUNCHES) {
    const cands = eligible.filter(c => c.launch === l), s = shortfall(ed, 'section', l);
    if (ed.items.some(e => e.launch === l)) { assert.equal(s, undefined, `${label}: no shortfall for ${l}, which has an item`); continue; }
    assert.ok(s, `${label}: ${l} has no item, so the briefing must say why`);
    if (!cands.length) assert.equal(s.reason, 'not-enough-stories', `${label}: ${l}`);
    else { assert.equal(s.reason, 'publisher-cap', `${label}: ${l} had eligible stories, so only the publisher limit can explain it`); assert.ok(cands.every(atCap), `${label}: every eligible ${l} story is led by an organisation already at its limit`); }
  }
  // 3. general-news share: reserved only for general stories that can still be shown; reported when below half of what is shown
  const eligibleGeneral = eligible.filter(c => GENERAL_LAUNCHES.includes(c.launch)), have = ed.items.filter(isGeneral).length, target = Math.min(GENERAL_FLOOR, eligibleGeneral.length);
  const left = eligibleGeneral.filter(c => !picked.has(c.g.id)), half = Math.ceil(ed.items.length / 2), sGen = shortfall(ed, 'general');
  if (have < target) assert.ok(left.every(atCap), `${label}: general news is ${have}, below ${target}, yet a general story that could still have been added was left out (the share was not reserved)`);
  if (ed.items.length && have < half) {
    assert.ok(sGen, `${label}: general news is ${have} of ${ed.items.length}, below half, so the briefing must say so`);
    assert.deepEqual([sGen.wanted, sGen.got, sGen.items], [half, have, ed.items.length], `${label}: general shortfall data`);
    assert.equal(sGen.reason, left.length ? 'publisher-cap' : 'not-enough-stories', `${label}: general shortfall reason`);
    if (left.length) assert.ok(left.every(atCap), `${label}: the remaining general stories are all led by organisations at their limit`);
  } else assert.equal(sGen, undefined, `${label}: general share met, nothing to report`);
  // 3b. the general-news share is the most that the hard limits and the top stories allow, up to GENERAL_FLOOR. Independent of the selector: the
  //     general stories reachable are, per organisation, the smaller of its eligible general stories and what its limit leaves after the top stories;
  //     the top stories that are not general news also use items.
  {
    const topUsed = {}; let topGeneral = 0, topOther = 0;
    for (const id of top) { const c = byId.get(id), o = args.sources.get(c.lead.src).ownerGroup; topUsed[o] = (topUsed[o] || 0) + 1; if (GENERAL_LAUNCHES.includes(c.launch)) topGeneral++; else topOther++; }
    const perOrg = {}; for (const c of eligibleGeneral) if (!top.includes(c.g.id)) { const o = args.sources.get(c.lead.src).ownerGroup; perOrg[o] = (perOrg[o] || 0) + 1; }
    let reachable = topGeneral; for (const [o, k] of Object.entries(perOrg)) reachable += Math.max(0, Math.min(k, MAX_LEADS_PER_PUBLISHER - (topUsed[o] || 0)));
    reachable = Math.min(reachable, CAP - topOther);
    assert.ok(have >= Math.min(GENERAL_FLOOR, reachable), `${label}: general news is ${have}, but ${Math.min(GENERAL_FLOOR, reachable)} was reachable: something else used the capacity that the general share needed`);
  }
  // 4. order: top, topic (more), normal, lowered; each in the shared order
  const level = c => groupDecision(groupTopics(c.g, launchOfSection, TOPICS), prefs, TOPICS).level;
  const bucket = e => e.why.rule === 'top' ? 0 : e.why.rule === 'topic' ? 1 : level(byId.get(e.group)) === 'less' ? 3 : 2;
  for (let i = 1; i < ed.items.length; i++) {
    const a = ed.items[i - 1], b = ed.items[i];
    assert.ok(bucket(a) <= bucket(b) && (bucket(a) < bucket(b) || idx.get(a.group) < idx.get(b.group)), `${label}: order at ${i}: ${a.group} (${a.why.rule}) before ${b.group} (${b.why.rule})`);
  }
  // every shortfall carries wording made from its data
  for (const s of ed.shortfalls || []) assert.ok(typeof s.text === 'string' && s.text.length > 10 && !/confirm|verified|independent/i.test(s.text), `${label}: shortfall wording`);
}

// ---- the specific cases the review named ----
test('R1 a single-publisher day: three items at most, every shortfall reported, nothing invented', () => {
  const launches = ['uk', 'world', 'business', 'science-space', 'technology-ai', 'defence-aerospace'];
  const args = scenario({ sources: { solo: { org: 'solo-org' } }, groups: launches.flatMap((l, i) => [0, 1].map(k => ({ id: `${l}-${k}`, launch: l, members: ['solo'] }))) });
  for (const prefs of [emptyPreferences(), { topics: { world: 'less' } }, { topics: { 'science-space': 'more' } }]) {
    const ed = SELECT(prefs)(args); check(ed, args, prefs, 'single-publisher');
    assert.equal(ed.items.length, MAX_LEADS_PER_PUBLISHER); assert.equal(ed.status, 'short');
    assert.ok(shortfall(ed, 'top')); assert.equal(shortfall(ed, 'general'), undefined, 'three of three items are general news: the share is met');
  }
});

test('R2 several feeds of one organisation share one limit (the cap is per publishing organisation, not per feed)', () => {
  const args = scenario({
    sources: { ...orgsOf('a', 'org-a', 5), ...distinct('b', 8) },
    groups: [
      ...['uk', 'world', 'business', 'uk', 'world'].map((l, i) => ({ id: `a-${i}`, launch: l, members: [`a${i + 1}`] })),   // five groups, five different feeds, ONE organisation
      ...Array.from({ length: 8 }, (_, i) => ({ id: `b-${i}`, launch: ['uk', 'world', 'business', 'science-space', 'technology-ai', 'uk', 'world', 'defence-aerospace'][i], members: [`b${i + 1}`] })),
    ],
  });
  for (const prefs of [emptyPreferences(), { topics: { uk: 'more' } }]) {
    const ed = SELECT(prefs)(args); check(ed, args, prefs, 'one organisation');
    assert.ok(ed.items.filter(e => leadOrg(args, e) === 'org-a').length <= MAX_LEADS_PER_PUBLISHER, 'at most three led by org-a');
  }
});

test('R3 missing general sections: the quotas give way to the general-news share, and the briefing says what is missing', () => {
  const args = scenario({
    sources: distinct('u', 9),
    groups: [...Array.from({ length: 8 }, (_, i) => ({ id: `uk-${i}`, launch: 'uk', members: [`u${i + 1}`] })), ...Array.from({ length: 4 }, (_, i) => ({ id: `sc-${i}`, launch: 'science-space', members: [`u${i + 1}`] })), { id: 'te-0', launch: 'technology-ai', members: ['u9'] }],
  });
  for (const prefs of [emptyPreferences(), { topics: { uk: 'less' } }, { topics: { 'science-space': 'more' } }]) {
    const ed = SELECT(prefs)(args); check(ed, args, prefs, 'only UK');
    assert.ok(ed.items.filter(e => e.launch === 'uk').length >= GENERAL_FLOOR, 'UK fills the general share beyond its usual three');
    assert.equal(shortfall(ed, 'section', 'world').reason, 'not-enough-stories'); assert.equal(shortfall(ed, 'section', 'business').reason, 'not-enough-stories');
    assert.equal(shortfall(ed, 'general'), undefined);
  }
});

test('R4 general stories that the publisher limit makes unreachable are not reserved for: the briefing is not left short', () => {
  // six UK stories, all led by one organisation (three can be shown), plus ten specialist stories from ten organisations. With the three specialist
  // topics marked more their quotas allow nine specialist items, so a correct briefing is full: 3 general + 9 specialist = 12. A rule that still
  // reserved slots for the three general stories that cannot be shown would stop short.
  const args = scenario({ sources: { ...orgsOf('a', 'org-a', 6), ...distinct('b', 10) }, groups: [...Array.from({ length: 6 }, (_, i) => ({ id: `ga-${i}`, launch: 'uk', members: [`a${i + 1}`] })), ...Array.from({ length: 10 }, (_, i) => ({ id: `ns-${i}`, launch: ['science-space', 'technology-ai', 'defence-aerospace'][i % 3], members: [`b${i + 1}`] }))] });
  for (const prefs of [{ topics: { 'science-space': 'more', 'technology-ai': 'more', 'defence-aerospace': 'more' } }]) {
    const ed = SELECT(prefs)(args); check(ed, args, prefs, 'unreachable general');
    assert.equal(ed.items.filter(isGeneral).length, MAX_LEADS_PER_PUBLISHER, 'only three general stories can be shown');
    assert.equal(ed.items.length, CAP, 'the remaining slots are filled with eligible stories, not held back for general stories that cannot be shown');
    assert.equal(shortfall(ed, 'general').reason, 'publisher-cap');
  }
  const plain = SELECT(emptyPreferences())(args); check(plain, args, emptyPreferences(), 'unreachable general, no preferences');
  assert.equal(plain.items.length, MAX_LEADS_PER_PUBLISHER + 5, 'without preferences the specialist quotas (2+2+1) are the only limit');
});

test('R5 the section guarantees are met together where a feasible choice exists (one organisation, one slot, two sections)', () => {
  // the two top stories are led by org C, leaving C one slot. UK has a C story (fresher) and a D story; World has only a C story. UK must take D so that World can take C.
  const args = scenario({
    sources: { c1: { org: 'C' }, c2: { org: 'C' }, c3: { org: 'C' }, c4: { org: 'C' }, d1: { org: 'D' }, e1: { org: 'E' }, f1: { org: 'F' }, g1: { org: 'G' } },
    groups: [
      { id: 'top-1', launch: 'science-space', members: ['c1', 'f1', 'g1'] }, { id: 'top-2', launch: 'technology-ai', members: ['c2', 'f1', 'g1'] },
      { id: 'uk-c', launch: 'uk', members: ['c3'] }, { id: 'uk-d', launch: 'uk', members: ['d1'] }, { id: 'world-c', launch: 'world', members: ['c4'] }, { id: 'biz-e', launch: 'business', members: ['e1'] },
    ],
  });
  const ed = SELECT(emptyPreferences())(args); check(ed, args, emptyPreferences(), 'matching');
  for (const l of GENERAL_LAUNCHES) assert.ok(ed.items.some(e => e.launch === l), `${l} keeps an item`);
  assert.equal(ed.items.find(e => e.launch === 'uk').group, 'uk-d'); assert.equal(ed.items.find(e => e.launch === 'world').group, 'world-c');
  assert.equal((ed.shortfalls || []).filter(s => s.rule === 'section').length, 0);
});

test('R6 exhausted publisher limits: a section guarantee that cannot be met is reported with its reason, and the limit is not broken', () => {
  // three top stories, all led by org A (A is then at its limit). World has only an A-led story.
  const args = scenario({
    sources: { a1: { org: 'A' }, a2: { org: 'A' }, a3: { org: 'A' }, a4: { org: 'A' }, b1: { org: 'B' }, c1: { org: 'C' }, d1: { org: 'D' }, e1: { org: 'E' } },
    groups: [
      { id: 'top-1', launch: 'uk', members: ['a1', 'b1', 'c1'] }, { id: 'top-2', launch: 'science-space', members: ['a2', 'b1', 'c1'] }, { id: 'top-3', launch: 'technology-ai', members: ['a3', 'b1', 'd1'] },
      { id: 'world-a', launch: 'world', members: ['a4'] }, { id: 'biz-e', launch: 'business', members: ['e1'] },
    ],
  });
  const ed = SELECT(emptyPreferences())(args); check(ed, args, emptyPreferences(), 'exhausted caps');
  assert.equal(ed.items.some(e => e.launch === 'world'), false);
  assert.equal(shortfall(ed, 'section', 'world').reason, 'publisher-cap');
  assert.equal(ed.items.filter(e => leadOrg(args, e) === 'A').length, 3);
});

test('R7 no story is reported by two or more publishers: no top stories, and the briefing says so', () => {
  const launches = ['uk', 'world', 'business', 'science-space', 'technology-ai', 'defence-aerospace'];
  const args = scenario({ sources: distinct('s', 14), groups: Array.from({ length: 14 }, (_, i) => ({ id: `g${i}`, launch: launches[i % 6], members: [`s${i + 1}`] })) });
  for (const prefs of [emptyPreferences(), { topics: { world: 'less', uk: 'less', business: 'less' } }]) {
    const ed = SELECT(prefs)(args); check(ed, args, prefs, 'no multi-publisher');
    assert.equal(ed.items.filter(e => e.why.rule === 'top').length, 0); assert.deepEqual([shortfall(ed, 'top').wanted, shortfall(ed, 'top').got], [3, 0]);
    assert.ok(ed.items.filter(isGeneral).length >= GENERAL_FLOOR || shortfall(ed, 'general'));
  }
});

test('R8 sparse coverage: a briefing of three stories is shown as short, with each missing section named', () => {
  const args = scenario({ sources: distinct('s', 4), groups: [{ id: 'uk-0', launch: 'uk', members: ['s1', 's2'] }, { id: 'sc-0', launch: 'science-space', members: ['s3'] }, { id: 'wo-0', launch: 'world', members: ['s4'] }] });
  const ed = SELECT(emptyPreferences())(args); check(ed, args, emptyPreferences(), 'sparse');
  assert.equal(ed.items.length, 3); assert.equal(ed.status, 'short');
  assert.equal(shortfall(ed, 'section', 'business').reason, 'not-enough-stories'); assert.equal(shortfall(ed, 'general'), undefined, 'both eligible general stories are in: nothing to report');
  const none = SELECT(emptyPreferences())({ ...args, groups: [], items: new Map() }); assert.equal(none.status, 'none'); assert.equal(none.items.length, 0);
});

test('R9 a story whose lead source does not permit the headline is never counted towards a guarantee', () => {
  const args = scenario({
    sources: { ...distinct('s', 12), blocked: { org: 'blocked-org', headline: 'pending' } },
    groups: [{ id: 'uk-blocked', launch: 'uk', members: ['blocked', 's1', 's2'] }, { id: 'world-blocked', launch: 'world', members: ['blocked'] }, ...Array.from({ length: 12 }, (_, i) => ({ id: `g${i}`, launch: ['uk', 'business', 'science-space', 'technology-ai', 'defence-aerospace', 'world'][i % 6], members: [`s${i + 1}`] }))],
  });
  const ed = SELECT(emptyPreferences())(args); check(ed, args, emptyPreferences(), 'blocked lead');
  assert.ok(!ed.items.some(e => e.group.endsWith('-blocked')));
  for (const l of GENERAL_LAUNCHES) assert.ok(ed.items.some(e => e.launch === l), `${l} is satisfied by a displayable story, not by the blocked one`);
});

// ---- ordering: a topic marked less must stay after the normal ones in what is shown ----
test('R10 the display order keeps top stories, then topics marked more, then normal stories, then topics marked less', () => {
  let sawLess = 0;
  for (const seed of [1, 2, 3]) {
    const args = populated(seed);
    for (const prefs of [{ topics: { world: 'less' } }, { topics: { world: 'less', uk: 'less', 'science-space': 'less' } }, { topics: { 'science-space': 'more', 'technology-ai': 'less', business: 'less' } }, { topics: Object.fromEntries(TOPICS.map(t => [t.id, 'less'])) }]) {
      const ed = SELECT(prefs)(args); check(ed, args, prefs, `order seed ${seed}`);
      sawLess += ed.items.filter(e => groupDecision(groupTopics(args.groups.find(g => g.id === e.group), launchOfSection, TOPICS), prefs, TOPICS).level === 'less').length;
    }
  }
  assert.ok(sawLess > 0, 'the cases did place topics marked less');
});

// ---- overlapping preferences: the narrower topic decides ----
test('R11 a narrower topic marked more or less decides over the broader section, in either direction', () => {
  const T = ['science-space', 'nuclear-energy'];
  const decide = (ids, topics) => groupDecision(ids, { topics }, TOPICS);
  assert.deepEqual(decide(T, { 'science-space': 'less', 'nuclear-energy': 'more' }), { level: 'more', topic: 'nuclear-energy' }, 'section less, narrower more: more');
  assert.deepEqual(decide(T, { 'science-space': 'more', 'nuclear-energy': 'less' }), { level: 'less', topic: 'nuclear-energy' }, 'section more, narrower less: less');
  assert.deepEqual(decide(T, { 'science-space': 'less' }), { level: 'less', topic: 'science-space' }, 'narrower unmarked: the section decides');
  assert.deepEqual(decide(T, { 'science-space': 'more' }), { level: 'more', topic: 'science-space' });
  assert.deepEqual(decide(T, {}), { level: 'normal', topic: null });
  assert.deepEqual(decide(['science-space'], { 'nuclear-energy': 'more' }), { level: 'normal', topic: null }, 'a story without the narrower topic is not affected by it');
  assert.equal(groupLevel(T, { topics: { 'science-space': 'less', 'nuclear-energy': 'more' } }, TOPICS), 'more');
  // in a whole briefing
  const args = populated(11), nuclear = args.groups.filter(g => g.tags.includes('nuclear-energy')).map(g => g.id), sci = args.groups.filter(g => g.section === 'science' && !g.tags.includes('nuclear-energy')).map(g => g.id);
  const a = { topics: { 'science-space': 'less', 'nuclear-energy': 'more' } }, ea = SELECT(a)(args); check(ea, args, a, 'less science, more nuclear');
  for (const e of ea.items) { if (nuclear.includes(e.group) && e.why.rule !== 'top') assert.notEqual(e.why.lowered, true); if (sci.includes(e.group) && e.why.rule === 'ranked') assert.equal(e.why.lowered, true); }
  const b = { topics: { 'science-space': 'more', 'nuclear-energy': 'less' } }, eb = SELECT(b)(args); check(eb, args, b, 'more science, less nuclear');
  for (const e of eb.items) { if (nuclear.includes(e.group) && e.why.rule === 'ranked') assert.equal(e.why.lowered, true); if (nuclear.includes(e.group)) assert.notEqual(e.why.rule, 'topic', 'a nuclear story is not promoted as "more" when nuclear energy is marked less'); }
});

// ---- the interface never promises coverage the briefing cannot give, nor implies corroboration ----
test('R12 the interface promises only what the rules can deliver, and never calls publisher counts confirmation', () => {
  const patchText = PATCHES.filter(p => p[0] === 'src/components/Edition.astro').map(p => p[2]).join('\n');
  assert.ok(!/\balways\b/i.test(patchText), 'the briefing page text does not say general news or top stories are "always" included');
  assert.ok(/where (eligible|enough)/i.test(patchText) || /eligible/i.test(patchText), 'it says the guarantee depends on eligible stories');
  assert.ok(patchText.includes('data-shortfalls'), 'the briefing page shows the shortfall notice');
  assert.ok(!/confirm|verified|corroborat|independent(ly)?/i.test(patchText.replace(/independent-news/g, '')), 'no corroboration wording in the briefing page text');
});

// ---- the property sweep: sparse, uneven, shared-organisation days against the oracle, over many preference combinations ----
test('R15 taking a story must not use up capacity that the general-news share still needs (an organisation that leads both kinds)', () => {
  // Organisation G has four feeds and leads one science story (marked more) and three general stories (UK, World, Business). The limit is three.
  // H, I and J lead the first (best) general story of each section, so the guarantees take them. Six general stories can then be shown: H, I, J and
  // all three of G's. Taking G's science story first would leave G room for only two general stories, so general news would end at five of twelve
  // although six was reachable the whole time. The check "after taking it, are enough general stories still obtainable?" must compare with what
  // was obtainable BEFORE taking it: it must not accept a story merely because fewer general stories than needed are left after it.
  const args = scenario({
    sources: { ...orgsOf('g', 'G', 4), h1: { org: 'H' }, i1: { org: 'I' }, j1: { org: 'J' }, ...distinct('s', 9) },
    groups: [
      { id: 'h-uk', launch: 'uk', members: ['h1'] }, { id: 'i-world', launch: 'world', members: ['i1'] }, { id: 'j-biz', launch: 'business', members: ['j1'] },
      { id: 'g-sci', launch: 'science-space', members: ['g1'] },
      { id: 'g-uk', launch: 'uk', members: ['g2'] }, { id: 'g-world', launch: 'world', members: ['g3'] }, { id: 'g-biz', launch: 'business', members: ['g4'] },
      ...Array.from({ length: 9 }, (_, i) => ({ id: `n-${i}`, launch: ['science-space', 'technology-ai', 'defence-aerospace'][i % 3], members: [`s${i + 1}`] })),
    ],
  });
  for (const prefs of [{ topics: { 'science-space': 'more' } }, emptyPreferences(), { topics: { 'science-space': 'more', 'technology-ai': 'more', 'defence-aerospace': 'more' } }]) {
    const ed = SELECT(prefs)(args); check(ed, args, prefs, 'shared capacity');
    assert.equal(ed.items.filter(isGeneral).length, GENERAL_FLOOR, 'six general stories: H, I, J and all three of G');
    assert.equal(ed.items.filter(e => leadOrg(args, e) === 'G').length, MAX_LEADS_PER_PUBLISHER, 'G is used up by the general stories');
    assert.equal(ed.items.some(e => e.group === 'g-sci'), false, 'the science story of the shared organisation is the one that gives way');
    assert.equal(shortfall(ed, 'general'), undefined, 'the general share is met, so nothing is reported');
    assert.equal(ed.items.length, Object.keys(prefs.topics).length ? CAP : GENERAL_FLOOR + 5, 'filled to twelve; with no preference only the usual specialist quotas (2+2+1) apply');
  }
});

test('R16 equally valid guarantee combinations: the choice cannot change how much general news is reachable, only which stories fill it', () => {
  // UK can take X's story (better ranked) or Y's; World and Business have one candidate each. Both combinations meet all three guarantees, and the
  // general stories that can be shown in the end are the same either way, because the reachable total is, per organisation, the smaller of its
  // general stories and its limit, whichever of its stories is shown first. Checked by reversing the order of the candidates (which reverses
  // the tie-break) and by the independent oracle in check().
  const mk = reverse => {
    const groups = [
      { id: 'x-uk', launch: 'uk', members: ['x1'] }, { id: 'y-uk', launch: 'uk', members: ['y1'] }, { id: 'w', launch: 'world', members: ['w1'] }, { id: 'b', launch: 'business', members: ['b1'] },
      { id: 'x-w', launch: 'world', members: ['x2'] }, { id: 'x-b', launch: 'business', members: ['x3'] }, { id: 'x-u2', launch: 'uk', members: ['x4'] },
      ...Array.from({ length: 8 }, (_, i) => ({ id: `n-${i}`, launch: ['science-space', 'technology-ai', 'defence-aerospace'][i % 3], members: [`s${i + 1}`] })),
    ];
    return scenario({ sources: { ...orgsOf('x', 'X', 4), y1: { org: 'Y' }, w1: { org: 'W' }, b1: { org: 'B' }, ...distinct('s', 8) }, groups: reverse ? groups.slice().reverse() : groups });
  };
  const counts = [];
  for (const reverse of [false, true]) {
    const args = mk(reverse), ed = SELECT(emptyPreferences())(args); check(ed, args, emptyPreferences(), reverse ? 'reversed' : 'as listed');
    for (const l of GENERAL_LAUNCHES) assert.ok(ed.items.some(e => e.launch === l), `${l} keeps an item`);
    counts.push(ed.items.filter(isGeneral).length);
  }
  assert.equal(counts[0], counts[1], 'the same amount of general news whichever tie-break applies');
  assert.equal(counts[0], GENERAL_FLOOR);
});

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function populated(seed) {   // the well-populated day (one organisation per source)
  const r = rng(seed), nS = 16, sources = {}; for (let i = 0; i < nS; i++) sources[`s${i}`] = { org: `o${i}`, type: i % 4 === 0 ? 'institution' : 'independent-news' };
  const groups = []; for (const l of Object.keys(SECTION_FOR_LAUNCH)) for (let k = 0; k < 6; k++) { const m = [], c = 1 + Math.floor(r() * 4); while (m.length < c) { const s = `s${Math.floor(r() * nS)}`; if (!m.includes(s)) m.push(s); } groups.push({ id: `g-${l}-${k}`, launch: l, members: m, tags: l === 'science-space' && k % 2 === 0 ? ['nuclear-energy'] : [] }); }
  return scenario({ sources, groups });
}
function uneven(seed) {   // sparse and uneven: few organisations with many feeds, empty sections, some blocked headlines
  const r = rng(seed), nOrg = 2 + Math.floor(r() * 8), nS = nOrg + Math.floor(r() * 8), sources = {};
  for (let i = 0; i < nS; i++) sources[`s${i}`] = { org: `o${i < nOrg ? i : Math.floor(r() * nOrg)}`, type: r() < 0.2 ? 'institution' : 'independent-news', headline: r() < 0.12 ? 'pending' : 'confirmed' };
  const groups = []; for (const l of Object.keys(SECTION_FOR_LAUNCH)) { const count = r() < 0.2 ? 0 : Math.floor(r() * 9); for (let k = 0; k < count; k++) { const m = [], c = 1 + Math.floor(r() * 3); while (m.length < Math.min(c, nS)) { const s = `s${Math.floor(r() * nS)}`; if (!m.includes(s)) m.push(s); } groups.push({ id: `g-${l}-${k}`, launch: l, members: m, tags: l === 'science-space' && r() < 0.4 ? ['nuclear-energy'] : [] }); } }
  return scenario({ sources, groups });
}
const SAMPLE = (() => { const out = [], rec = (i, cur) => { if (i === TOPICS.length) { out.push({ topics: { ...cur } }); return; } for (const l of LEVELS) { if (l !== 'normal') cur[TOPICS[i].id] = l; rec(i + 1, cur); delete cur[TOPICS[i].id]; } }; rec(0, {}); return out.filter((_, i) => i % 29 === 0); })();

test('R13 property sweep: 120 uneven days, every precedence rule against the oracle, over a spread of preference combinations', () => {
  let editions = 0, withShortfall = 0, kinds = new Set();
  for (let seed = 100; seed < 220; seed++) {
    const args = uneven(seed);
    for (const prefs of SAMPLE) {
      const ed = SELECT(prefs)(args); check(ed, args, prefs, `uneven ${seed} ${JSON.stringify(prefs)}`); editions++;
      if ((ed.shortfalls || []).length) withShortfall++; for (const s of ed.shortfalls || []) kinds.add(`${s.rule}:${s.reason}`);
    }
  }
  assert.ok(editions > 5000); assert.ok(withShortfall > 200, 'the sweep reaches infeasible days');
  for (const k of ['top:not-enough-stories', 'section:not-enough-stories', 'section:publisher-cap', 'general:publisher-cap', 'general:not-enough-stories']) assert.ok(kinds.has(k), `the sweep exercised ${k} (${[...kinds]})`);
});

test('R14 the sweep is deterministic and independent of input order; preferences never change which top stories or guarantees apply', () => {
  for (const seed of [301, 302, 303, 304]) {
    const args = uneven(seed), prefs = { topics: { 'science-space': 'more', world: 'less', 'nuclear-energy': 'less' } };
    const a = SELECT(prefs)(args), b = SELECT(prefs)({ ...args, groups: [...args.groups].reverse() });
    assert.deepEqual(a, b);
    const none = SELECT(emptyPreferences())(args), tops = ed => ed.items.filter(e => e.why.rule === 'top').map(e => e.group);
    assert.deepEqual(tops(a), tops(none));
    for (const l of GENERAL_LAUNCHES) assert.equal(a.items.some(e => e.launch === l), none.items.some(e => e.launch === l), `${l}: the section guarantee does not depend on preferences`);
  }
});

// ---- PR #49: the home page's briefing card never describes Personal as a scheduled, identical-for-everyone briefing ----
test('R16 the briefing card says what each product does: Public wording stays for Public, Personal says refresh, own topics, no background collection', async () => {
  const { readFileSync } = await import('node:fs');
  const home = readFileSync(new URL('../site/src/pages/index.astro', import.meta.url), 'utf8');
  const PUBLIC = 'Selected automatically each morning, the same for every reader.';
  assert.equal(home.split(PUBLIC).length - 1, 2, 'the Public page keeps its own wording in the rail card and in the briefing section');
  const patch = PATCHES.filter(p => p[0] === 'src/pages/index.astro' && p[1].includes(PUBLIC));
  assert.equal(patch.length, 2, 'Personal replaces the sentence in both places in its own copy');
  // applied in order, as applyPatches does: each anchor must occur exactly once in the page as it stands then, and no anchor may span a line (CRLF checkouts)
  let page = home;
  for (const p of patch) { assert.ok(!/[\r\n]/.test(p[1]), 'an anchor is one line'); assert.equal(page.split(p[1]).length - 1, 1, `anchor occurs once: ${p[1].slice(-40)}`); page = page.replace(p[1], () => p[2]); }
  assert.ok(PATCHES.every(p => !/[\r\n]/.test(p[1])), 'no patch anchor in the whole list spans a line (a Windows checkout has CRLF line endings)');
  assert.ok(!page.includes(PUBLIC), 'no Public wording is left in the Personal copy'); assert.equal(page.split(patch[0][2].replace('</span></div>', '')).length - 1, 2, 'the Personal wording stands in both places');
  const text = patch.map(p => p[2]).join('\n');
  assert.ok(/when you refresh/i.test(text) && /your own sources and topics/i.test(text) && /not?hing is collected in the background/i.test(text), 'the Personal wording says it is built on refresh, from the person\'s own sources and topics, with no background collection');
  assert.ok(!/each morning|every reader|automatically|scheduled/i.test(text), 'the Personal wording has no schedule, no "automatically" and no "same for every reader"');
  assert.equal(home.split('shortNote &&').length - 1, 1, 'the shortfall note under the card is still rendered from the edition\'s own shortfalls');
});

test('R17 no Personal surface keeps the Public claim of a scheduled morning selection or of one briefing for every reader; Public keeps its own wording', async () => {
  const { readFileSync } = await import('node:fs');
  const read = f => readFileSync(new URL(`../site/src/${f}`, import.meta.url), 'utf8');
  const files = ['components/Menu.astro', 'components/Edition.astro', 'pages/index.astro', 'pages/briefing/index.astro', 'pages/about/index.astro', 'pages/about/sources/index.astro'];
  const OBSOLETE = [/Selected each morning/, /Selected automatically each morning/, /every morning, normally by/, /Each morning the briefing/, /The morning edition/, /the morning briefing/, /rules this morning/, /this morning’s top stories/, /stories from overnight/];
  // Public still says each of these somewhere, so the patches are doing real work
  for (const re of OBSOLETE) assert.ok(files.some(f => re.test(read(f))), `Public keeps: ${re}`);
  const pages = Object.fromEntries(files.map(f => [f, read(f)]));
  for (const p of PATCHES) { if (!(p[0].replace('src/', '') in pages)) continue; const k = p[0].replace('src/', ''); assert.ok(!/[\r\n]/.test(p[1]), 'an anchor is one line'); assert.equal(pages[k].split(p[1]).length - 1, 1, `anchor occurs once in ${k}: ${p[1].slice(0, 50)}`); pages[k] = pages[k].replace(p[1], () => p[2]); }
  for (const f of files) for (const re of OBSOLETE) assert.ok(!re.test(pages[f]), `${f} (Personal copy) no longer says ${re}`);
  // the one place "the same for every reader" may remain is the Public branch of the conditional the P4 patch added
  const sames = pages['components/Edition.astro'].split('same for every reader').length - 1; assert.equal(sames, 1, 'one remaining mention');
  assert.ok(/ed\.personal \? [^]*?: ' The same for every reader\.'\}/.test(pages['components/Edition.astro']), 'and it is only the non-personal branch');
  assert.ok(!/every reader/i.test(pages['components/Menu.astro'] + pages['pages/about/index.astro'] + pages['pages/briefing/index.astro'] + pages['pages/index.astro'].replace(/<!--[^]*?-->/g, '')), 'no "every reader" elsewhere in the Personal copy of these pages');
});
