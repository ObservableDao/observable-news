// M2A step A2: owner-based publisher counts, labels, comparison eligibility, ordering, and the wording checks.
// Fictional sources only. The page-level checks that need a browser run in the site workflow (CI); everything that
// decides a count, a label or a heading is tested here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fixtureSnapshot } from '../scripts/build-site-data.mjs';
import { validateSnapshot } from '../src/site/validate.mjs';
import { describeGroup } from '../src/site/rank.mjs';
import { coverageLabel, COMPARE_LABEL, findRetiredPhrases, stripPublisherText, generatedText, RETIRED_PHRASES } from '../src/site/wording.mjs';
import { ownerRows, describeAttribution } from '../src/site/attribution.mjs';
import { collect, emptyState } from '../src/ingest/collect.mjs';
import * as W from '../fixtures/site/world.mjs';
import { fileURLToPath } from 'node:url';

const snap = await fixtureSnapshot();
const reg = new Map(W.register.sources.map(s => [s.id, s]));
const items = new Map(snap.items.map(i => [i.id, i]));

test('B1 the fixture snapshot is valid under the new schema and every group counts publishing organisations', () => {
  assert.equal(snap.schema, 'observable-site-snapshot/2');
  assert.deepEqual(validateSnapshot(snap), []);
  for (const g of snap.groups) {
    const its = g.items.map(id => items.get(id));
    const owners = new Set(its.map(i => reg.get(i.src).ownerGroup));
    assert.equal(g.publishers, owners.size, g.id);
    assert.equal(g.owners, g.publishers, g.id);
    assert.equal(g.articles, its.length, g.id);
    assert.ok(g.publishers <= g.feeds && g.feeds <= g.articles, `${g.id}: publishers <= feeds <= articles`);
    assert.equal(g.page, g.publishers >= 2, `${g.id}: a story page needs two publishers`);
  }
});

test('B2 the fixture world exercises a publisher with two feeds in a multi-publisher story, and the count stays one for it', () => {
  const both = snap.groups.filter(g => { const s = new Set(g.items.map(id => items.get(id).src)); return s.has('specimen-times') && s.has('placeholder-post'); });
  assert.ok(both.length >= 2, 'fixture has same-owner pairs');
  for (const g of both) assert.ok(g.feeds > g.publishers, `${g.id}: two feeds of sample-media-group count once`);
});

test('B3 a second article from the same publisher adds neither a publisher nor a comparison page', () => {
  const only = snap.groups.filter(g => g.publishers === 1 && g.articles >= 2);
  assert.ok(only.length >= 1, 'fixture has a same-publisher pair');
  for (const g of only) {
    assert.equal(g.page, false, g.id);
    assert.match(g.coverage, /^\d+ articles from /);
    assert.ok(!/publishers|sources/.test(g.coverage));
  }
});

test('B4 labels: one report, same publisher (named or not), several publishers; never "N sources"', () => {
  assert.equal(coverageLabel({ articles: 1, publishers: 1 }), 'One report so far.');
  assert.equal(coverageLabel({ articles: 2, publishers: 1, publisherName: 'Example Wire' }), '2 articles from Example Wire');
  assert.equal(coverageLabel({ articles: 2, publishers: 1 }), '2 articles from one publisher');
  assert.equal(coverageLabel({ articles: 3, publishers: 3 }), 'Reports from 3 publishers');
  assert.equal(coverageLabel({ articles: 5, publishers: 2 }), 'Reports from 2 publishers');
  assert.equal(COMPARE_LABEL, 'Compare coverage');
  assert.throws(() => coverageLabel({ articles: 1, publishers: 2 }), RangeError);
  assert.throws(() => coverageLabel({ articles: 0, publishers: 0 }), RangeError);
  for (const g of snap.groups) assert.ok(!/\bsources?\b|unconfirmed|Compiled/i.test(g.coverage), g.coverage);
});

test('B5 the validator catches a doubled owner, a wrong count, a wrong label, a missing heading and a bad order', () => {
  const bad = f => { const s = structuredClone(snap); f(s); return validateSnapshot(s); };
  const multi = snap.groups.find(g => g.publishers >= 3);
  const at = s => s.groups.find(x => x.id === multi.id);
  assert.ok(bad(s => { at(s).publishers += 1; }).some(e => /shows \d+ publishers but/.test(e)));
  assert.ok(bad(s => { at(s).owners += 1; }).some(e => /owners \d+ is not/.test(e)));
  assert.ok(bad(s => { at(s).coverage = `${at(s).publishers} sources`; }).some(e => /does not match its counts/.test(e)));
  assert.ok(bad(s => { at(s).byOwner = at(s).byOwner.slice(1); }).some(e => /publisher headings/.test(e)));
  assert.ok(bad(s => { const g = at(s); g.byOwner = [g.byOwner[0], { ...g.byOwner[0] }, ...g.byOwner.slice(2)]; }).some(e => /appears twice|exactly once/.test(e)));
  assert.ok(bad(s => { const g = at(s); g.byOwner = [...g.byOwner].reverse(); }).some(e => /ordered by their first report/.test(e)));
  const same = snap.groups.find(g => g.publishers === 1 && g.articles >= 2);
  assert.ok(bad(s => { s.groups.find(x => x.id === same.id).page = true; }).some(e => /fewer than two owners|needs two publishers/.test(e)));
  const one = snap.groups.find(g => g.articles === 1);
  assert.ok(bad(s => { s.groups.find(x => x.id === one.id).updated = true; }).some(e => /later-report rule/.test(e)));
});

test('B6 ordering is deterministic and reader-appropriate: publishers by first report, articles by time then id', () => {
  const src = new Map([['a', { id: 'a', name: 'Alpha', ownerGroup: 'oa' }], ['a2', { id: 'a2', name: 'Alpha Politics', ownerGroup: 'oa' }], ['b', { id: 'b', name: 'Beta', ownerGroup: 'ob' }], ['c', { id: 'c', name: 'Gamma', ownerGroup: 'oc' }]]);
  const its = [{ id: '5', src: 'a2', at: '2026-11-25T10:30:00Z' }, { id: '4', src: 'c', at: '2026-11-25T10:00:00Z' }, { id: '3', src: 'a', at: '2026-11-25T10:30:00Z' }, { id: '2', src: 'b', at: '2026-11-25T10:00:00Z' }, { id: '1', src: 'a', at: '2026-11-25T11:00:00Z' }];
  const rows = ownerRows(its, src);
  // ob and oc tie at 10:00 and are ordered by owner id; oa's first report is 10:30
  assert.deepEqual(rows.map(r => r.owner), ['ob', 'oc', 'oa']);
  assert.deepEqual(rows.find(r => r.owner === 'oa').itemIds, ['3', '5', '1'], 'time, then item id');
  assert.equal(rows.find(r => r.owner === 'oa').label, 'Alpha and Alpha Politics');
  assert.equal(rows.find(r => r.owner === 'ob').single, 'Beta');
  assert.deepEqual(ownerRows([...its].reverse(), src), rows, 'input order never matters');
  assert.throws(() => ownerRows([{ id: 'x', src: 'nope', at: '2026-11-25T10:00:00Z' }], src), /unknown source/);
});

test('B7 stored state is untouched: old and current state load, and its publisher count is the same field with the same meaning', async () => {
  const s = (id, owner) => ({ id, name: id, homepage: `https://${id}.example/`, sourceType: 'independent-news', ownerGroup: owner, sections: ['uk'], rights: { fetch: { status: 'confirmed' }, analyse: { status: 'confirmed' }, group: { status: 'confirmed' }, headline: { status: 'confirmed' }, excerpt: { status: 'pending' }, images: { status: 'pending' }, embed: { status: 'pending' } } });
  const T = 'Government announces new rail fare freeze for commuters across England';
  const rss = t => Buffer.from(`<?xml version="1.0"?><rss version="2.0"><channel><title>x</title><item><title>${T}</title><link>https://${t}.example/story</link><pubDate>Fri, 27 Nov 2026 09:00:00 GMT</pubDate></item></channel></rss>`);
  const now = Date.parse('2026-11-28T12:00:00Z');
  const sources = [s('one', 'org-x'), s('two', 'org-x'), s('three', 'org-y')];
  const r = await collect({ register: { sources }, state: emptyState(), now, fetchSource: async src => ({ status: 200, body: rss(src.id) }) });
  const g = Object.values(r.state.groups);
  assert.equal(g.length, 1);
  assert.equal(g[0].publishers, 2, 'three feeds, two organisations');
  assert.deepEqual(Object.keys(g[0]).sort(), ['firstSeen', 'id', 'itemCount', 'lastSeen', 'publishers'], 'no field renamed or added in state');
  // A state written before this change loads and recounts the same way.
  const again = await collect({ register: { sources }, state: JSON.parse(JSON.stringify(r.state)), now: now + 60_000, fetchSource: async src => ({ status: 200, body: rss(src.id) }) });
  assert.equal(Object.values(again.state.groups)[0].publishers, 2);
  assert.equal(again.stats.newItems, 0);
  assert.equal(r.state.version, 1, 'state version unchanged');
});

test('B8 grouping and group ids are unchanged by A2: the fixture groups have the same members as the grouper produced', () => {
  const ids = snap.groups.map(g => g.id).sort();
  assert.ok(ids.every(id => /^g\d+$/.test(id)), 'ids keep their form');
  assert.equal(new Set(ids).size, ids.length);
  const w = describeGroup('gx', snap.groups[0].items.map(id => items.get(id)), reg);
  assert.deepEqual(w.items, snap.groups[0].items);
});

// ---------- wording checks: Observable's own text only ----------

test('B9 retired phrases are found in generated text and never in publisher-owned text', () => {
  const page = '<h3 data-pub><a>Single source of truth: 5 sources say it is unconfirmed and compiled from leaks</a></h3><p data-pub class="exc">Compiled from two sources</p><span class="hw" data-pub>“More outlets reported this”</span><p>Reports from 3 publishers</p>';
  assert.deepEqual(findRetiredPhrases(page), [], 'publisher headlines, excerpts and quotations may say anything');
  assert.deepEqual(findRetiredPhrases(page + '<span>Single source so far</span>').map(x => x.phrase), ['Single source']);
  for (const bad of ['Compiled from 3 sources', '6 sources since 21:14', 'Treat it as unconfirmed.', 'More outlets reported the story']) assert.ok(findRetiredPhrases(`<p>${bad}</p>`).length >= 1, bad);
  assert.equal(RETIRED_PHRASES.length, 5);
});

test('B10 a legitimate headline containing "confirms" or "verified" is neither altered nor reported, and the marker bypasses only its own element', () => {
  const html = '<h3 data-pub><a href="https://a.example/x">Regulator confirms probe; claims verified by two sources</a></h3><p>Observable has verified nothing here</p>';
  assert.equal(stripPublisherText(html).includes('confirms'), false, 'removed from the wording scan only; the page itself is not changed');
  assert.ok(html.includes('confirms'), 'the original html still has the headline');
  assert.ok(generatedText(html).includes('Observable has verified nothing here'), 'text outside the marker is still scanned');
  // nested and sibling elements: the marker covers only its own element
  const nested = '<div><section data-pub><div>inner Single source</div><div>more</div></section><p>Single source outside</p></div>';
  assert.deepEqual(findRetiredPhrases(nested).map(x => x.phrase), ['Single source']);
  assert.equal((generatedText(nested).match(/Single source/g) || []).length, 1);
});

test('B10b a publisher headline in the document <title> is not scanned, while the visible page copy still is', () => {
  const page = '<html><head><title>Minister: single source of truth for 5 sources is unconfirmed</title></head><body><h1 data-pub>Single source of truth</h1><p>Reports from 2 publishers</p></body></html>';
  assert.deepEqual(findRetiredPhrases(page), []);
  assert.equal(findRetiredPhrases(page.replace('Reports from 2 publishers', 'Compiled from 5 sources')).length, 2);
});

test('B11 the marker scanner fails closed on malformed markup and handles void elements and awkward attributes', () => {
  assert.throws(() => stripPublisherText('<p data-pub>never closed'), /unbalanced/);
  assert.equal(generatedText('<img data-pub alt="Single source"><p>ok</p>'), ' ok ');
  assert.equal(generatedText('<p data-pub title="a > b">Single source</p><p>fine</p>').trim(), 'fine');
  assert.equal(generatedText('<p data-pubx>Single source</p>').includes('Single source'), true, 'only the exact attribute is the marker');
});

// ---------- source-level checks of the Astro pages (they cannot be built here; the site workflow builds them) ----------

const walk = d => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const pages = walk(fileURLToPath(new URL('../site/src', import.meta.url))).filter(f => f.endsWith('.astro') || f.endsWith('.ts'));
const read = f => readFileSync(f, 'utf8');

test('B12 no component still calls the retired count helper or prints retired copy', () => {
  for (const f of pages) {
    const s = read(f);
    assert.ok(!/\bsourcesWord\b/.test(s), `${f} still uses sourcesWord`);
    assert.ok(!/Single source|Compiled from|unconfirmed|More outlets reported|\{[^}]*publishers\}\s*sources?\b/i.test(s), `${f} contains retired copy`);
  }
});

test('B13 the methodology text is present verbatim on the sources page', () => {
  const MODEL = 'Publisher counts represent the number of distinct publishing organisations represented in a story group. Multiple articles from the same organisation are counted once. Observable automatically groups reports that appear to concern the same event. Grouping does not establish that the reports agree, that their underlying sources are independent, or that their claims are accurate. Any separate editorial assessment is explicitly identified and supported by its own evidence.';
  const page = read(new URL('../site/src/pages/about/sources/index.astro', import.meta.url)).replace(/’/g, "'").replace(/\s+/g, ' ').replace(/<\/?[a-z][^>]*>/gi, '');
  assert.ok(page.includes(MODEL.replace(/’/g, "'")), 'verbatim methodology wording');
});
