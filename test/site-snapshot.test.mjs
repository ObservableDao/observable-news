// M1 site data: the snapshot the Astro site renders, built from the synthetic
// fixture world through the real pipeline. Rights, labelling, determinism,
// ranking and Daily Briefing rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fixtureSnapshot } from '../scripts/build-site-data.mjs';
import { validateSnapshot } from '../src/site/validate.mjs';
import { editionWindow, QUOTAS, CAP, MAX_LEADS_PER_PUBLISHER } from '../src/site/edition.mjs';
import { londonToUtc, londonHM } from '../src/site/time.mjs';
import { loadTaxonomy, sectionFor, tagsFor, phraseIn } from '../src/site/taxonomy.mjs';
import { usableLibrary } from '../src/site/library.mjs';
import * as W from '../fixtures/site/world.mjs';

const snap = await fixtureSnapshot();
const items = new Map(snap.items.map(i => [i.id, i]));
const src = new Map(W.register.sources.map(s => [s.id, s]));
const T = loadTaxonomy(JSON.parse(readFileSync(new URL('../config/taxonomy.json', import.meta.url))));

test('M1 the fixture snapshot passes validation and is deterministic', async () => {
  assert.deepEqual(validateSnapshot(snap), []);
  const again = await fixtureSnapshot();
  assert.equal(JSON.stringify(again), JSON.stringify(snap));
});

test('M2 rights: no item without a headline right, no canary text anywhere, excerpts and images only where licensed', () => {
  assert.ok(!JSON.stringify(snap).includes(W.CANARY), 'canary text leaked into the snapshot');
  assert.ok(snap.counts.hidden.noHeadlineRight >= 4);
  for (const it of snap.items) {
    const s = src.get(it.src);
    assert.equal(s.rights.headline.status, 'confirmed', it.src);
    if (it.excerpt) assert.equal(s.rights.excerpt.status, 'confirmed', `excerpt from ${it.src}`);
    if (it.img) assert.equal(s.rights.images.status, 'confirmed', `image from ${it.src}`);
  }
  assert.ok(!snap.sources.some(s => s.id === 'restricted-review'), 'source without headline rights listed');
  assert.ok(snap.items.some(i => i.excerpt) && snap.items.some(i => !i.excerpt) && snap.items.some(i => i.img));
});

test('M3 labelling: every synthetic headline says "Sample:" and every link uses the reserved .example domain', () => {
  for (const it of snap.items) { assert.match(it.title, /^Sample: /); assert.match(new URL(it.url).hostname, /\.example$/); }
  assert.ok(snap.synthetic && snap.notice);
});

test('M4 the validator rejects rights and labelling breaches', () => {
  const bad = f => { const s = structuredClone(snap); f(s); return validateSnapshot(s); };
  const noExcerpt = snap.items.find(i => !src.get(i.src).rights.excerpt.status.startsWith('conf'));
  assert.ok(bad(s => { s.items.find(i => i.id === noExcerpt.id).excerpt = 'x'; }).some(e => /excerpt without an excerpt right/.test(e)));
  assert.ok(bad(s => { s.items[0].src = 'restricted-review'; }).some(e => /no confirmed headline right/.test(e)));
  assert.ok(bad(s => { s.synthetic = false; s.notice = null; }).some(e => /generated sample image in a real snapshot|fixture link in a real snapshot/.test(e)));
  assert.ok(bad(s => { s.items[0].title = 'Unlabelled headline'; }).some(e => /without the "Sample:" label/.test(e)));
  assert.ok(bad(s => { s.items[0].url = 'https://evil.example/x'; }).some(e => /is not .*'s/.test(e)));
  assert.ok(bad(s => { const it = s.items.find(i => i.img); it.img.licence = { kind: 'generated' }; }).some(e => /incomplete image licence/.test(e)));
  assert.ok(bad(s => { s.groups.find(g => g.page).owners = 1; }).some(e => /fewer than two owners/.test(e)));
});

test('M5 every multi-publisher fixture story forms exactly one group, and pages need two owners', () => {
  const byUrl = new Map(snap.items.map(i => [i.url, i]));
  for (const st of W.stories) {
    const gids = new Set(W.feedItems().filter(f => f.story === st.key).map(f => byUrl.get(f.link)).filter(Boolean).map(i => i.gid));
    assert.ok(gids.size <= 1, `${st.key} split into ${gids.size} groups`);
  }
  for (const g of snap.groups) assert.equal(g.page, g.owners >= 2, g.id);
  const shared = snap.groups.find(g => g.items.map(id => items.get(id).src).sort().join() === ['placeholder-post', 'specimen-times'].sort().join());
  if (shared) assert.equal(shared.owners, 1, 'two titles of one owner count once');
});

test('M6 homepage: the lead is never single-source; Top stories hold at most two per section in the first nine', () => {
  const g = snap.groups.find(x => x.id === snap.home.lead);
  assert.ok(g.owners >= 2);
  const first9 = snap.home.top.slice(0, 9).map(id => snap.groups.find(x => x.id === id).section);
  for (const s of new Set(first9)) assert.ok(first9.filter(x => x === s).length <= 2, s);
});

test('M7 Daily Briefing: window, quotas, cap, publisher cap and independent share', () => {
  assert.ok(snap.editions.length >= 3);
  for (const ed of snap.editions) {
    const { from, to } = editionWindow(ed.date);
    assert.equal(londonHM(from), '06:00'); assert.equal(londonHM(to), '05:45');
    assert.ok(ed.items.length <= CAP);
    const per = {}, lead = {};
    for (const e of ed.items) {
      const t = Date.parse(items.get(e.lead).at);
      assert.ok(t >= from && t <= to, `${ed.date}: lead outside the window`);
      per[e.launch] = (per[e.launch] || 0) + 1; lead[items.get(e.lead).src] = (lead[items.get(e.lead).src] || 0) + 1;
    }
    for (const [k, n] of Object.entries(per)) assert.ok(n <= QUOTAS[k], `${ed.date}: ${k} over quota`);
    for (const n of Object.values(lead)) assert.ok(n <= MAX_LEADS_PER_PUBLISHER);
    const indep = ed.items.filter(e => src.get(items.get(e.lead).src).sourceType === 'independent-news').length;
    assert.ok(indep >= Math.ceil(ed.items.length / 3), `${ed.date}: independent share`);
    assert.equal(ed.status, ed.items.length >= 6 ? 'published' : 'short');
  }
});

test('M8 London time: edition windows follow British Summer Time', () => {
  assert.equal(new Date(londonToUtc(2026, 7, 1, 6, 0)).toISOString(), '2026-07-01T05:00:00.000Z');   // BST
  assert.equal(new Date(londonToUtc(2026, 12, 1, 6, 0)).toISOString(), '2026-12-01T06:00:00.000Z');  // GMT
  const w = editionWindow('2026-03-30');                                                             // clocks went forward on 29 March
  assert.equal(new Date(w.from).toISOString(), '2026-03-29T05:00:00.000Z');
  assert.equal(new Date(w.to).toISOString(), '2026-03-30T04:45:00.000Z');
});

test('M9 tagging: categories first, whole-phrase title rules, never a partial word', () => {
  const s = W.register.sources[0];
  assert.equal(sectionFor({ cats: ['Space'], title: 'x' }, s, T).section, 'space');
  assert.equal(sectionFor({ cats: [], title: 'Sample: Navy confirms trials' }, s, T).section, 'defence');
  assert.equal(phraseIn('Aid convoy reaches the region', 'ai'), false);
  assert.deepEqual(tagsFor('Solar storms could disrupt the launch window', T).sort(), ['launches', 'space-weather']);
});

test('M10 library: only reviewed items inside their review dates are used; editorial attaches to the right group', () => {
  const lib = JSON.parse(readFileSync(new URL('../fixtures/site/library.json', import.meta.url)));
  const expired = structuredClone(lib); expired.items[0].nextReviewAt = '2026-01-01';
  assert.ok(!usableLibrary(expired, Date.parse(W.NOW)).some(x => x.id === expired.items[0].id));
  const unreviewed = structuredClone(lib); delete unreviewed.items[1].reviewedAt;
  assert.ok(!usableLibrary(unreviewed, Date.parse(W.NOW)).some(x => x.id === unreviewed.items[1].id));
  const bp = snap.groups.find(g => g.biggerPicture);
  assert.equal(bp.id, snap.home.lead, 'The Bigger Picture attaches to the lead story group');
  assert.equal(snap.items.filter(i => i.evidence).length, 2);
});

test('M11 History & Impact subjects come from the taxonomy: every reviewed piece in exactly one subject, empty subjects stay empty', () => {
  const ids = snap.historySubjects.map(h => h.id);
  assert.deepEqual(ids, ['space', 'ai', 'politics-government', 'economy-business', 'science-technology', 'defence-aerospace', 'world-affairs']);
  const hist = snap.library.filter(x => x.kind === 'history');
  assert.equal(snap.historySubjects.flatMap(h => h.pieces).length, hist.length);
  for (const x of hist) {
    const sub = snap.historySubjects.find(h => h.pieces.includes(x.id));
    assert.ok(sub && sub.sections.includes(x.section), `${x.id} sits in the subject holding its section`);
  }
  for (const h of snap.historySubjects.filter(h => !h.pieces.length)) assert.equal(h.featured, null, `${h.id} has no invented featured piece`);
  assert.equal(snap.historySubjects.find(h => h.id === 'space').featured, 'hist-carrington', 'an editor-marked piece is featured');
  const tax = JSON.parse(readFileSync(new URL('../config/taxonomy.json', import.meta.url)));
  tax.historySubjects.list[1].sections.push('space');
  assert.throws(() => loadTaxonomy(tax), /in two history subjects/);
});

test('M12 the validator rejects unreferenced, unreviewed or invented history content', () => {
  const bad = f => { const s = structuredClone(snap); f(s); return validateSnapshot(s); };
  assert.ok(bad(s => { s.library.find(x => x.kind === 'history').references = []; }).some(e => /no references/.test(e)));
  assert.ok(bad(s => { s.historySubjects.find(h => h.id === 'defence-aerospace').pieces.push('hist-invented'); }).some(e => /unknown piece hist-invented/.test(e)));
  assert.ok(bad(s => { s.historySubjects.find(h => h.id === 'defence-aerospace').featured = 'hist-launches'; }).some(e => /featured/.test(e)));
  assert.ok(bad(s => { s.library.find(x => x.kind === 'history').timeline.push({ year: 'soon', text: '' }); }).some(e => /malformed timeline/.test(e)));
});

test('M13 a piece past its re-review date leaves its subject instead of being shown', async () => {
  const lib = JSON.parse(readFileSync(new URL('../fixtures/site/library.json', import.meta.url)));
  const x = lib.items.find(i => i.id === 'hist-bretton-woods'); x.nextReviewAt = '2026-01-01';
  const kept = usableLibrary(lib, Date.parse(W.NOW));
  assert.ok(!kept.some(i => i.id === 'hist-bretton-woods'));
});
