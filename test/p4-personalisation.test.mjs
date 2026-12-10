// P4 tests: bounded topic preferences, the nuclear-energy taxonomy subject, the balance floor, the rule-based briefing, honest explanations,
// and the permission rules. No network and no Astro: the Personal snapshot is built by the real pipeline on fictional fixtures only.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { LEVELS, GENERAL_LAUNCHES, topicsOf, cleanPreferences, setLevel, levelOf, groupTopics, groupLevel, emptyPreferences } from '../src/personal/preferences.mjs';
import { personalSelector, whyText, TOP_FLOOR, MORE_MAX, GENERAL_FLOOR, PERSONAL_EDITION_VERSION } from '../src/personal/briefing.mjs';
import { editionCandidates, CAP, MAX_LEADS_PER_PUBLISHER } from '../src/site/edition.mjs';
import { loadTaxonomy, tagsFor, sectionFor } from '../src/site/taxonomy.mjs';
import { initPreviewHome, loadConfig, loadUser, loadStore, atomicWrite, rel, PREVIEW_PACK, PREVIEW_FEEDS } from '../src/personal/app/home.mjs';
import { previewTransport } from '../src/personal/app/feeds.mjs';
import { refresh } from '../src/personal/app/refresh.mjs';
import { personalSnapshot, currentGeneration } from '../src/personal/app/build.mjs';
import { decisionDigest } from '../src/personal/app/decision.mjs';
import { startServer } from '../src/personal/app/server.mjs';
import { installNetworkGuard } from '../src/personal/app/guard.mjs';
import { fileURLToPath } from 'node:url';

installNetworkGuard();
const RAW = JSON.parse(readFileSync(new URL('../config/taxonomy.json', import.meta.url), 'utf8'));
const TAX = loadTaxonomy(RAW), TOPICS = topicsOf(RAW);
const launchOfSection = id => (RAW.sections.find(s => s.id === id) || {}).launch || null;
const NAMES = RAW.launchSections;
const SELECT = prefs => personalSelector({ prefs, topics: TOPICS, launchNames: NAMES, launchOfSection });

// ---- a seeded synthetic day: groups in every launch section, many publishers, so the rules are exercised on realistic variety ----
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const SECTION_FOR_LAUNCH = { uk: 'uk', world: 'world', business: 'business', 'science-space': 'science', 'technology-ai': 'technology', 'defence-aerospace': 'defence' };
function day(seed, { perLaunch = 6 } = {}) {
  const r = rng(seed), date = '2026-12-06', from = Date.UTC(2026, 11, 5, 6, 0), span = 23 * 3_600_000;
  const sources = new Map(); for (let i = 0; i < 16; i++) sources.set(`s${i}`, { id: `s${i}`, ownerGroup: `o${i}`, sourceType: i % 4 === 0 ? 'institution' : 'independent-news', rights: { headline: { status: 'confirmed' } } });
  const items = new Map(), groups = []; let n = 0;
  for (const launch of Object.keys(SECTION_FOR_LAUNCH)) for (let k = 0; k < perLaunch; k++) {
    const gid = `g-${launch}-${k}`, members = [], count = 1 + Math.floor(r() * 4), used = new Set();
    for (let j = 0; j < count; j++) { let s; do { s = `s${Math.floor(r() * 16)}`; } while (used.has(s)); used.add(s); const id = `i${n++}`; items.set(id, { id, src: s, at: new Date(from + Math.floor(r() * span)).toISOString() }); members.push(id); }
    members.sort((a, b) => items.get(a).at < items.get(b).at ? -1 : 1);
    const tags = launch === 'science-space' && k % 2 === 0 ? ['nuclear-energy'] : [];
    groups.push({ id: gid, items: members, section: SECTION_FOR_LAUNCH[launch], tags });
  }
  return { date, builtAt: new Date(from + span).toISOString(), groups, items, sources, launchOf: g => launchOfSection(g.section), consulted: { items: items.size, sources: sources.size } };
}
const isGeneral = e => GENERAL_LAUNCHES.includes(e.launch);
function allPreferences() {   // every combination of the seven topics at three levels (2,187)
  const out = [];
  const rec = (i, cur) => { if (i === TOPICS.length) { out.push({ topics: { ...cur } }); return; } for (const l of LEVELS) { if (l !== 'normal') cur[TOPICS[i].id] = l; rec(i + 1, cur); delete cur[TOPICS[i].id]; } };
  rec(0, {}); return out;
}

test('P4-1 the topic list comes from the reviewed taxonomy: the launch sections and the nuclear-energy subject', () => {
  assert.deepEqual(TOPICS.map(t => t.id), ['uk', 'world', 'science-space', 'technology-ai', 'business', 'defence-aerospace', 'nuclear-energy']);
  assert.deepEqual(TOPICS.filter(t => t.general).map(t => t.id).sort(), ['business', 'uk', 'world']);
  assert.equal(TOPICS.find(t => t.id === 'nuclear-energy').kind, 'tag');
  assert.equal(TOPICS.length, 7);
});

test('P4-2 preferences are three fixed levels over a fixed topic list, stored as ids and levels only', () => {
  let p = emptyPreferences();
  p = setLevel(p, TOPICS, 'space' === 'x' ? '' : 'science-space', 'more'); p = setLevel(p, TOPICS, 'nuclear-energy', 'less');
  assert.deepEqual(p, { topics: { 'nuclear-energy': 'less', 'science-space': 'more' } });
  assert.equal(levelOf(p, 'uk'), 'normal'); assert.equal(levelOf(p, 'science-space'), 'more');
  p = setLevel(p, TOPICS, 'science-space', 'normal'); assert.deepEqual(p, { topics: { 'nuclear-energy': 'less' } });   // normal is the absence of a mark
  for (const [id, lvl] of [['not-a-topic', 'more'], ['uk', 'lots'], ['uk', undefined], [undefined, 'more'], ['__proto__', 'more'], ['constructor', 'less'], [{ toString() { return 'uk'; } }, 'more']]) {
    assert.throws(() => setLevel(p, TOPICS, id, lvl), e => e.code === 'bad-preference', `refused: ${String(id)} ${lvl}`);
  }
  // what is read back is cleaned: unknown topics, bad values, free text and extra keys are dropped
  const dirty = { topics: { uk: 'more', gone: 'more', world: 'MORE', business: 'less', 'science-space': 'a free-text interest', ['__proto__']: 'more' }, interests: ['rockets'], note: 'x' };
  assert.deepEqual(cleanPreferences(dirty, TOPICS), { topics: { business: 'less', uk: 'more' } });
  assert.deepEqual(cleanPreferences(null, TOPICS), { topics: {} }); assert.deepEqual(cleanPreferences({ topics: [1, 2] }, TOPICS), { topics: {} });
  assert.ok(Object.values(cleanPreferences(dirty, TOPICS).topics).every(v => LEVELS.includes(v)));
});

test('P4-3 nuclear energy: phrase rules, section and the false-positive checks', () => {
  const yes = ['UK approves new nuclear power station at Sizewell C', 'Nuclear power plant restart delayed', 'Small modular reactors ordered for the grid', 'Government backs nuclear energy expansion', 'Hinkley Point C reactor passes a test', 'Fusion energy breakthrough claimed'];
  const no = ['Nuclear powers meet in Geneva', 'Nuclear-armed submarine returns to base', 'Nuclear family holiday ideas', 'Government publishes nuclear deterrent review', 'Nuclear weapons talks resume', 'Nuclear option considered over the budget vote', 'Nuclear powered aircraft carrier launched', 'Solar power station opens', 'Reactor 4 jokes at the cinema'];
  for (const t of yes) assert.ok(tagsFor(t, TAX).includes('nuclear-energy'), `tagged: ${t}`);
  for (const t of no) assert.ok(!tagsFor(t, TAX).includes('nuclear-energy'), `not tagged: ${t}`);
  const src = { rights: { analyse: { status: 'confirmed' } }, sections: ['science-space'] };
  for (const t of ['Nuclear power station receives a licence extension', 'Small modular reactor design approved']) assert.equal(sectionFor({ title: t, cats: [] }, src, TAX).section, 'science', t);
  for (const t of ['Nuclear powers meet in Geneva', 'Nuclear weapons talks resume']) assert.notEqual(sectionFor({ title: t, cats: [] }, { rights: { analyse: { status: 'confirmed' } }, sections: ['uk', 'world'] }, TAX).section, 'science', t);
  // the existing tags are unchanged
  assert.deepEqual(tagsFor('A solar storm hits and the central bank moves', TAX).sort(), ['interest-rates', 'space-weather']);
});

test('P4-4 the balance floor holds for every preference combination: top stories, general news, per-organisation and length limits', () => {
  const combos = allPreferences(); assert.equal(combos.length, 2187);
  let checked = 0;
  for (const seed of [1, 2, 3, 4]) {
    const args = day(seed), { candidates } = editionCandidates(args);
    const baseTop = candidates.filter(c => c.owners >= 2).slice(0, TOP_FLOOR).map(c => c.g.id);
    assert.ok(baseTop.length >= 1, 'the synthetic day has top stories');
    const generalCandidates = candidates.filter(c => GENERAL_LAUNCHES.includes(c.launch));
    for (const prefs of combos) {
      const ed = SELECT(prefs)(args); checked++;
      const ids = ed.items.map(e => e.group);
      assert.deepEqual(ids.slice(0, baseTop.length), baseTop, `top stories first and unchanged (seed ${seed}, ${JSON.stringify(prefs)})`);
      assert.ok(ed.items.length <= CAP, 'length cap'); assert.equal(new Set(ids).size, ids.length, 'one item per story group');
      const perPub = {}; for (const e of ed.items) perPub[e.lead] = 0;
      const lead = new Map(candidates.map(c => [c.g.id, args.sources.get(c.lead.src).ownerGroup])); const count = {}; for (const id of ids) count[lead.get(id)] = (count[lead.get(id)] || 0) + 1;
      assert.ok(Object.values(count).every(v => v <= MAX_LEADS_PER_PUBLISHER), 'no more than the stated number from one publishing organisation');
      for (const l of GENERAL_LAUNCHES) if (generalCandidates.some(c => c.launch === l)) assert.ok(ed.items.some(e => e.launch === l), `${l} keeps an item (${JSON.stringify(prefs)})`);
      assert.ok(ed.items.filter(isGeneral).length >= Math.min(GENERAL_FLOOR, generalCandidates.length), `at least ${GENERAL_FLOOR} general-news items (${JSON.stringify(prefs)})`);
      assert.equal(ed.rulesVersion, PERSONAL_EDITION_VERSION); assert.equal(ed.personal, true);
    }
  }
  assert.equal(checked, 2187 * 4);
});

test('P4-5 the briefing is deterministic and does not depend on the order the groups arrive in', () => {
  const prefs = { topics: { 'science-space': 'more', 'nuclear-energy': 'more', world: 'less', 'defence-aerospace': 'less' } };
  for (const seed of [5, 6, 7]) {
    const args = day(seed), a = SELECT(prefs)(args), b = SELECT(prefs)({ ...args, groups: [...args.groups].reverse() }), c = SELECT(prefs)(args);
    assert.deepEqual(a, c); assert.deepEqual(a, b);
  }
});

test('P4-6 more and less change order and prominence, never the top stories or the general-news floor', () => {
  const args = day(11), none = SELECT(emptyPreferences())(args);
  const nuclear = SELECT({ topics: { 'nuclear-energy': 'more' } })(args), nuclearGroups = args.groups.filter(g => g.tags.includes('nuclear-energy')).map(g => g.id);
  const count = ed => ed.items.filter(e => nuclearGroups.includes(e.group)).length;
  assert.ok(count(nuclear) >= count(none), 'marking a topic more never reduces it');
  assert.ok(nuclear.items.some(e => nuclearGroups.includes(e.group) && ['top', 'topic'].includes(e.why.rule)) || count(none) === count(nuclear));
  // a topic marked more is capped, so it cannot take over the briefing
  const everything = SELECT({ topics: Object.fromEntries(TOPICS.filter(t => !t.general).map(t => [t.id, 'more'])) })(args);
  assert.ok(everything.items.filter(e => e.why.rule === 'topic').length <= MORE_MAX);
  assert.ok(everything.items.filter(isGeneral).length >= GENERAL_FLOOR, 'even with every specialist topic marked more, half the briefing is general news');
  // marking every topic less still leaves the top stories and the floor
  const lessAll = SELECT({ topics: Object.fromEntries(TOPICS.map(t => [t.id, 'less'])) })(args);
  assert.deepEqual(lessAll.items.slice(0, TOP_FLOOR).map(e => e.group), none.items.slice(0, TOP_FLOOR).map(e => e.group));
  assert.ok(lessAll.items.filter(isGeneral).length >= GENERAL_FLOOR);
  // a topic marked less sits after the normal ones
  const lessSci = SELECT({ topics: { 'science-space': 'less' } })(args), sciIdx = lessSci.items.map((e, i) => [e, i]).filter(([e]) => e.launch === 'science-space' && e.why.rule === 'ranked');
  for (const [e] of sciIdx) assert.equal(e.why.lowered, true);
});

test('P4-7 every explanation is generated from the rule data that placed the story, and names no other rule', () => {
  const kinds = new Set();
  for (const seed of [21, 22, 23, 24]) {
    const args = day(seed), { candidates } = editionCandidates(args);
    const baseTop = new Set(candidates.filter(c => c.owners >= 2).slice(0, TOP_FLOOR).map(c => c.g.id)), byId = new Map(args.groups.map(g => [g.id, g]));
    for (const prefs of [emptyPreferences(), { topics: { 'nuclear-energy': 'more', 'technology-ai': 'less' } }, { topics: { 'science-space': 'more', uk: 'less', world: 'less' } }, { topics: Object.fromEntries(TOPICS.map(t => [t.id, 'less'])) }]) {
      for (const e of SELECT(prefs)(args).items) {
        const w = e.why, g = byId.get(e.group), topics = groupTopics(g, launchOfSection, TOPICS), level = groupLevel(topics, prefs, TOPICS); kinds.add(w.rule);
        assert.equal(w.text, whyText(w), 'the text is produced from the rule data');
        assert.equal(w.text.includes('marked more'), w.rule === 'topic', 'only a topic placement says "marked more"');
        assert.equal(/marked less/.test(w.text), w.rule === 'ranked' && w.lowered === true, 'only a lowered story says "marked less"');
        assert.equal(/Top story/.test(w.text), w.rule === 'top'); assert.equal(/stays balanced/.test(w.text), w.rule === 'balance');
        if (w.rule === 'top') { assert.ok(baseTop.has(e.group), 'a top story is one of the top stories by the shared score'); assert.ok(w.publishers >= 2); }
        if (w.rule === 'topic') { assert.equal(level, 'more'); assert.ok(topics.includes(w.topic) && levelOf(prefs, w.topic) === 'more'); }
        if (w.rule === 'balance') assert.ok(GENERAL_LAUNCHES.includes(e.launch) && w.launch === e.launch);
        if (w.rule === 'ranked' && w.lowered) { assert.ok(topics.includes(w.topic) && levelOf(prefs, w.topic) === 'less'); assert.notEqual(level, 'more'); }
        if (w.rule === 'ranked' && !w.lowered) assert.ok(!topics.some(t => levelOf(prefs, t) === 'less') || level === 'more');
        assert.ok(!/confirm|verified|independent/i.test(w.text), 'a publisher count is never presented as confirmation');
        assert.equal(Object.keys(w).filter(k => !['rule', 'text', 'articles', 'publishers', 'topic', 'topicName', 'launch', 'launchName', 'lowered'].includes(k)).length, 0, 'only rule data is kept');
      }
    }
  }
  assert.ok(['top', 'topic', 'balance', 'ranked'].every(k => kinds.has(k)), `every rule was exercised (${[...kinds]})`);
  assert.throws(() => whyText({ rule: 'invented' }), RangeError);
});

// ---- permissions, on the real Personal snapshot with fictional feeds ----
const NOW = Date.UTC(2026, 11, 5, 12, 0, 0);
const pack = () => JSON.parse(readFileSync(PREVIEW_PACK, 'utf8')), feeds = () => JSON.parse(readFileSync(PREVIEW_FEEDS, 'utf8'));
const newCtx = () => initPreviewHome(join(mkdtempSync(join(tmpdir(), 'obs-p4-')), 'home'), { harness: true });
function editConfig(ctx, fn) { const cur = JSON.parse(readFileSync(join(ctx.home, rel.config), 'utf8')); fn(cur, id => cur.sources.find(x => x.id === id)); atomicWrite(ctx, rel.config, cur); }
const withdraw = (ctx, id, purpose) => editConfig(ctx, (c, get) => { const t = get(id); t.permissions[purpose] = { ...t.permissions[purpose], withdrawnAt: '2026-12-05' }; });
async function snapshotWith(ctx, topics) {
  await refresh(ctx, { transport: previewTransport(pack(), feeds(), NOW), now: NOW });
  const u = loadUser(ctx); u.preferences = { topics }; atomicWrite(ctx, rel.user, u);
  return (await personalSnapshot(ctx, { now: NOW })).snap;
}
const edition = snap => snap.editions[0] || { items: [] };
const nuclearIds = snap => snap.groups.filter(g => g.tags.includes('nuclear-energy')).map(g => g.id);

test('P4-8 the personal briefing uses a source\'s text only where categorise, group and analyse are effective now', async () => {
  const ctx = newCtx(), prefs = { 'nuclear-energy': 'more', 'science-space': 'more' };
  const snap = await snapshotWith(ctx, prefs), ed = edition(snap);
  assert.equal(snap.editions.length, 1); assert.equal(ed.personal, true); assert.ok(ed.items.length >= 1);
  const nuc = nuclearIds(snap); assert.ok(nuc.length >= 1, 'with the purposes in place the nuclear story is tagged');
  assert.ok(ed.items.some(e => nuc.includes(e.group)), 'and it is in the briefing');
  assert.ok(ed.items.some(e => e.why.rule === 'top'));
  // Withdraw categorise from the two sources that carry it: nothing is inferred from their wording any more.
  for (const id of ['sample-grouping-ok', 'sample-grouping-two']) withdraw(ctx, id, 'categorise');
  const after = await personalSnapshot(ctx, { now: NOW }).then(r => r.snap);
  const byItem = new Map(after.items.map(i => [i.id, i]));
  for (const i of after.items.filter(i => ['sample-grouping-ok', 'sample-grouping-two'].includes(i.src))) assert.deepEqual(i.tags, [], 'no topic tag is inferred without the categorise purpose');
  assert.equal(nuclearIds(after).length, 0, 'the nuclear story is no longer tagged');
  assert.ok(!edition(after).items.some(e => e.why.rule === 'topic' && e.why.topic === 'nuclear-energy'), 'and no placement rests on it');
  for (const g of after.groups) if (['sample-grouping-ok', 'sample-grouping-two'].includes(byItem.get(g.lead).src)) assert.equal(g.section, 'world', 'nor on a section inferred from its headline: they take their reviewed source-level section (World) and nothing more specific');
  // Withdraw group as well: those stories stand alone, so there is no two-publisher top story from them.
  for (const id of ['sample-grouping-ok', 'sample-grouping-two']) withdraw(ctx, id, 'group');
  const alone = await personalSnapshot(ctx, { now: NOW }).then(r => r.snap);
  assert.ok(!edition(alone).items.some(e => e.why.rule === 'top' && ['sample-grouping-ok', 'sample-grouping-two'].includes(byItem.get(alone.groups.find(g => g.id === e.group).lead)?.src)), 'withdrawn grouping removes the combined story from the top stories');
});

test('P4-9 a source without categorisation takes part by its reviewed source-level section, never by inferred topics', async () => {
  const ctx = newCtx(), snap = await snapshotWith(ctx, { 'science-space': 'more' });
  const src = new Map(snap.sources.map(s => [s.id, s])), items = new Map(snap.items.map(i => [i.id, i]));
  for (const g of snap.groups) {
    const lead = items.get(g.lead);
    if (['sample-excerpt-friendly', 'sample-aero-desk', 'sample-local-keeper'].includes(lead.src)) assert.deepEqual(g.tags, [], `${lead.src}: no inferred topic tags`);
  }
  assert.ok(src.size > 0);
});

// ---- the server: the page, the API and the rebuild ----
function req(s, { method = 'GET', path = '/', headers = {}, body } = {}) {
  return new Promise((res, rej) => {
    const r = http.request({ host: '127.0.0.1', port: s.port, method, path, headers: { host: `127.0.0.1:${s.port}`, ...headers } }, m => { const c = []; m.on('data', d => c.push(d)); m.on('end', () => res({ status: m.statusCode, text: Buffer.concat(c).toString('utf8') })); });
    r.on('error', rej); if (body !== undefined) r.write(body); r.end();
  });
}
const NAV = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', 'sec-fetch-user': '?1', 'sec-fetch-site': 'none' };
const post = (s, path, obj) => req(s, { method: 'POST', path, headers: { 'content-type': 'application/json', 'x-obs-token': s.token }, body: JSON.stringify(obj || {}) });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, what) { for (let i = 0; i < 200; i++) { if (await fn()) return; await sleep(25); } throw new Error(`timed out waiting for ${what}`); }
function recordingRunner() {
  const r = async (step, cwd) => {
    if (step === 'install') { mkdirSync(join(cwd, 'node_modules'), { recursive: true }); return; }
    if (step === 'astro') { r.snap = JSON.parse(readFileSync(join(cwd, 'src/data/snapshot.json'), 'utf8')); const dist = join(cwd, 'dist'); mkdirSync(dist, { recursive: true }); writeFileSync(join(dist, 'index.html'), '<!doctype html><html><head><title>Home</title></head><body><main>x</main></body></html>'); writeFileSync(join(dist, '404.html'), '<!doctype html><html><head><title>Not found</title></head><body><main><h1>Not found</h1></main></body></html>'); }
    if (step === 'pagefind') { const d = join(cwd, 'dist/pagefind'); mkdirSync(d, { recursive: true }); writeFileSync(join(d, 'pagefind.js'), 'x'); }
  };
  return r;
}

test('P4-10 the topics page and API: levels are validated, only ids and levels are kept, and a change rebuilds the briefing', async () => {
  const ctx = newCtx(), runner = recordingRunner();
  const s = await startServer(ctx, { transport: previewTransport(pack(), feeds(), NOW), now: () => NOW, runner, autoStart: false });
  try {
    await post(s, '/api/refresh', {});
    await until(() => currentGeneration(ctx).id, 'the first generation');
    const page = await req(s, { path: '/preferences/', headers: NAV });
    assert.equal(page.status, 200); assert.match(page.text, /Your topics/); for (const t of TOPICS) assert.ok(page.text.includes(t.name.replace(/&/g, '&amp;')), `lists ${t.name}`);
    assert.match(page.text, /up to three top stories and a minimum share of general news \(UK, World and Business\), as far as eligible stories exist/);
    assert.match(page.text, /the briefing says so rather than filling the gap/);
    assert.ok(!/\balways\b/i.test(page.text.replace(/<[^>]+>/g, ' ')), 'the topics page never says coverage is "always" kept');
    assert.ok(!/confirm|verified|corroborat/i.test(page.text.replace(/<[^>]+>/g, ' ').replace(/<!--.*?-->/g, '')), 'no corroboration wording on the topics page');
    assert.equal((page.text.match(/data-level="more"/g) || []).length, 7); assert.match(page.text, /data-no-marks/);
    // refused: a bad topic, a bad level, free text, no token
    for (const b of [{ topic: 'rockets', level: 'more' }, { topic: 'uk', level: 'lots' }, { topic: 'uk' }, {}, { topic: 'uk', level: 'more', note: 'x' }]) { const r = await post(s, '/api/preferences', b); if (b.note) assert.equal(r.status, 200); else assert.equal(r.status, 400, JSON.stringify(b)); }
    assert.equal((await req(s, { method: 'POST', path: '/api/preferences', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ topic: 'uk', level: 'more' }) })).status >= 400, true, 'a request without the launch token is refused');
    assert.deepEqual(loadUser(ctx).preferences, { topics: { uk: 'more' } }, 'free text is never stored');
    const before = currentGeneration(ctx).id, digest0 = currentGeneration(ctx).caps;
    assert.equal((await post(s, '/api/preferences', { topic: 'nuclear-energy', level: 'more' })).status, 200);
    assert.deepEqual(loadUser(ctx).preferences, { topics: { 'nuclear-energy': 'more', uk: 'more' } });
    assert.equal(Object.keys(JSON.parse(readFileSync(join(ctx.home, rel.user), 'utf8')).preferences).join(), 'topics');
    await req(s, { path: '/', headers: NAV });   // a page request notices the changed decision and starts the rebuild
    await until(() => currentGeneration(ctx).id && currentGeneration(ctx).id !== before && currentGeneration(ctx).caps !== digest0, 'the rebuild after a preference change');
    assert.equal(runner.snap.editions[0].personal, true);
    assert.ok(runner.snap.editions[0].items.every(e => e.why && e.why.text));
    const marked = await req(s, { path: '/preferences/', headers: NAV });
    assert.match(marked.text, /aria-pressed="true" data-level="more"/); assert.match(marked.text, /data-reset-topics/);
    assert.equal((await post(s, '/api/preferences', { reset: true })).status, 200); assert.deepEqual(loadUser(ctx).preferences, { topics: {} });
  } finally { await s.stop?.(); await s.close?.(); }
});

test('P4-11 the decision digest changes only when topic levels are set, so a home without preferences keeps the digest it had', () => {
  const ctx = newCtx(), cfg = loadConfig(ctx), user = loadUser(ctx), asOf = '2026-12-05';
  const a = decisionDigest(cfg, user, asOf);
  assert.equal(decisionDigest(cfg, { ...user, preferences: { topics: {} } }, asOf), a);
  const b = decisionDigest(cfg, { ...user, preferences: { topics: { uk: 'more' } } }, asOf), c = decisionDigest(cfg, { ...user, preferences: { topics: { uk: 'less' } } }, asOf);
  assert.notEqual(a, b); assert.notEqual(b, c);
});

// ---- installability: a manifest, icons and iPhone meta tags, and nothing that caches content on the device ----
test('P4-12 installable web app preparation: manifest, icons, meta tags and safe areas, with no service worker or offline cache', async () => {
  const { readdirSync, statSync } = await import('node:fs');
  const root = fileURLToPath(new URL('../site/', import.meta.url)), pub = join(root, 'public');
  const m = JSON.parse(readFileSync(join(pub, 'manifest.webmanifest'), 'utf8'));
  assert.equal(m.display, 'standalone'); assert.equal(m.start_url, '/'); assert.equal(m.scope, '/'); assert.ok(m.name && m.short_name);
  for (const i of m.icons) { const png = readFileSync(join(pub, i.src.replace(/^\//, ''))); assert.equal(png.subarray(1, 4).toString(), 'PNG'); assert.equal(png.readUInt32BE(16), parseInt(i.sizes, 10), `${i.src} is ${i.sizes}`); }
  assert.ok(m.icons.some(i => i.purpose === 'maskable') && m.icons.some(i => i.sizes === '192x192') && m.icons.some(i => i.sizes === '512x512'));
  assert.equal(readFileSync(join(pub, 'icons/apple-touch-icon.png')).readUInt32BE(16), 180);
  const base = readFileSync(join(root, 'src/layouts/Base.astro'), 'utf8');
  for (const tag of ['rel="manifest" href="/manifest.webmanifest"', 'rel="apple-touch-icon"', 'name="apple-mobile-web-app-capable"', 'name="apple-mobile-web-app-title"', 'name="theme-color"', 'viewport-fit=cover']) assert.ok(base.includes(tag), tag);
  assert.match(readFileSync(join(root, 'src/styles/site.css'), 'utf8'), /\.tabbar \{[^}]*env\(safe-area-inset-bottom\)/);
  // no service worker, no registration and no Cache Storage use anywhere in the shared site or the Personal additions
  const walk = d => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? (f === 'node_modules' ? [] : walk(p)) : [p]; });
  for (const f of walk(root)) { assert.ok(!/(^|\/)(sw|service-worker|serviceworker)[^/]*\.js$/i.test(f), `a service worker file: ${f}`); if (/\.(astro|js|mjs|ts)$/.test(f) && !f.includes('package-lock')) assert.ok(!/navigator\s*\.\s*serviceWorker|\bcaches\s*\.\s*(open|put|add)\b/.test(readFileSync(f, 'utf8')), `service worker or Cache Storage use in ${f}`); }
  const patches = await import('../src/personal/app/patches.mjs');
  assert.ok(!/serviceWorker|caches\.(open|put|add)/.test(patches.PERSONAL_JS), 'the Personal script registers no service worker and uses no Cache Storage');
  assert.ok(patches.PATCHES.some(p => p[0] === 'public/manifest.webmanifest' && /Observable Personal/.test(p[2])), 'the Personal app is named Observable Personal');
});
