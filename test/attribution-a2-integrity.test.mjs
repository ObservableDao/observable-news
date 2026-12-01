// M2A step A2, review corrections (1 Dec 2026): the "New reports" rule, the D3 publisher-count check, and the benchmark.
// Fictional content only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fixtureSnapshot } from '../scripts/build-site-data.mjs';
import { validateSnapshot } from '../src/site/validate.mjs';
import { describeGroup } from '../src/site/rank.mjs';
import { LATER_REPORT_GAP_MIN, NEW_REPORTS_DEFINITION, hasLaterReports, checkStoryCount } from '../src/site/wording.mjs';

const snap = await fixtureSnapshot();
const T0 = Date.parse('2026-03-01T09:00:00Z');
const at = min => new Date(T0 + min * 60_000).toISOString();
const rep = (id, min) => ({ id, at: at(min) });

test('C1 "New reports" means an article at least 30 minutes after the first, by publication time, and nothing more', () => {
  assert.equal(LATER_REPORT_GAP_MIN, 30);
  assert.equal(hasLaterReports([rep('a', 0)]), false, 'one report is never updated');
  assert.equal(hasLaterReports([rep('a', 0), rep('b', 0)]), false, 'simultaneous reports');
  assert.equal(hasLaterReports([rep('a', 0), rep('b', 29)]), false, 'inside the gap');
  assert.equal(hasLaterReports([rep('a', 0), rep('b', 30)]), true, 'exactly the gap');
  assert.equal(hasLaterReports([rep('a', 0), rep('b', 10), rep('c', 45)]), true);
  assert.equal(hasLaterReports([rep('c', 45), rep('a', 0)]), true, 'order of the array does not matter');
  assert.throws(() => hasLaterReports([rep('a', 0), { id: 'b', at: 'not a time' }]), RangeError);
});

test('C2 it is about time order only: a later article from the SAME publisher counts, and no publisher or story page is added', () => {
  const srcs = new Map([['s1', { id: 's1', ownerGroup: 'one-owner', name: 'One', sourceType: 'news', independent: true }]]);
  const g = describeGroup('gx', [{ id: 'a', src: 's1', at: at(0) }, { id: 'b', src: 's1', at: at(90) }], srcs);
  assert.equal(g.updated, true);
  assert.equal(g.publishers, 1);
  assert.match(g.coverage, /^2 articles from /);
});

test('C3 every fixture group follows the rule, both ways, and the fixture has examples of each', () => {
  const byId = new Map(snap.items.map(i => [i.id, i]));
  let yes = 0, no = 0;
  for (const g of snap.groups) {
    const its = g.items.map(id => byId.get(id));
    assert.equal(g.updated, hasLaterReports(its), g.id);
    g.updated ? yes++ : no++;
  }
  assert.ok(yes > 0 && no > 0, `fixture needs both states (${yes} updated, ${no} not)`);
});

test('C4 the validator rejects a flag that disagrees with the rule in either direction', () => {
  const copy = JSON.parse(JSON.stringify(snap));
  const byId = new Map(copy.items.map(i => [i.id, i]));
  const up = copy.groups.find(g => g.updated), down = copy.groups.find(g => !g.updated && g.articles > 1);
  assert.ok(up && down);
  up.updated = false;
  assert.ok(validateSnapshot(copy).some(e => e.includes(up.id) && /later-report rule/.test(e)), 'flag missing when a later report exists');
  up.updated = true;
  // Move one report of a not-updated story so that it lies 31 minutes after the first, without changing the flag.
  const its = down.items.map(id => byId.get(id));
  const last = its[its.length - 1];
  last.at = new Date(Date.parse(its[0].at) + 31 * 60_000).toISOString();
  assert.ok(validateSnapshot(copy).some(e => e.includes(down.id)), 'a stale not-updated flag is caught');
});

test('C5 the label wording says what it means: not a revision, a check, or another publisher', () => {
  assert.match(NEW_REPORTS_DEFINITION, /since it first appeared/);
  assert.match(NEW_REPORTS_DEFINITION, /at least 30 minutes/);
  assert.match(NEW_REPORTS_DEFINITION, /does not mean a headline changed, that anything was checked, or that another publisher joined/);
  const aside = readFileSync(new URL('../site/src/components/FeedAside.astro', import.meta.url), 'utf8');
  assert.ok(aside.includes(NEW_REPORTS_DEFINITION), 'the reading key carries the definition verbatim');
  const about = readFileSync(new URL('../site/src/pages/about/sources/index.astro', import.meta.url), 'utf8');
  assert.match(about, /does not mean a headline changed, that anything was checked, or that another publisher joined/);
});

const story = (label, heads, extra = '') => `<main>${extra}<header><span class="kk">${label}</span></header><table>${'<tr class="ogh"><th><span data-pub>Pub</span></th></tr><tr><td>row</td></tr>'.repeat(heads)}</table></main>`;
const lab = n => `<span data-story-count>Reports from ${n} publishers</span>`;

test('D3a a correct story header label with matching owner headings passes', () => {
  assert.deepEqual(checkStoryCount(story(lab(3), 3)), []);
});

test('D3b a MISSING label fails: absence never passes, even when the phrase appears elsewhere on the page', () => {
  assert.match(checkStoryCount(story('Grouped automatically', 2))[0], /found 0/);
  assert.match(checkStoryCount(story('Grouped automatically', 2, '<p>Reports from 2 publishers</p>'))[0], /found 0/, 'a matching phrase outside the header does not count');
});

test('D3c a publisher headline or quotation containing the phrase can neither supply nor spoof the label', () => {
  const spoof = `<h1 data-pub>Reports from 2 publishers</h1>`;
  assert.match(checkStoryCount(story('x', 2, spoof))[0], /found 0/);
  assert.match(checkStoryCount(story('x', 2, `<blockquote data-pub>${lab(2)}</blockquote>`))[0], /found 0/);
  // A legitimate headline containing the phrase does not disturb a real label.
  assert.deepEqual(checkStoryCount(story(lab(2), 2, spoof)), []);
});

test('D3d a wrong number, a duplicate label, a malformed label and too few owner headings all fail', () => {
  assert.match(checkStoryCount(story(lab(3), 2)).join(), /says 3 publishers but the table has 2/);
  assert.match(checkStoryCount(story(lab(2) + lab(2), 2)).join(), /found 2/);
  assert.match(checkStoryCount(story('<span data-story-count>3 articles from one publisher</span>', 2)).join(), /not "Reports from N publishers"/);
  assert.match(checkStoryCount(story(lab(1), 1)).join(), /at least two publisher headings/);
  assert.match(checkStoryCount('<p data-pub>never closed')[0], /unbalanced/, 'malformed publisher markup fails closed');
});

test('D3e the story page template renders the marked label from the coverage label, once', () => {
  const page = readFileSync(new URL('../site/src/pages/story/[id].astro', import.meta.url), 'utf8');
  assert.equal((page.match(/data-story-count/g) || []).length, 1);
  assert.ok(page.includes('<span data-story-count>{coverageInline(g)}</span>'));
  const dist = readFileSync(new URL('../site/scripts/check-dist.mjs', import.meta.url), 'utf8');
  assert.ok(dist.includes('checkStoryCount(s)'), 'check-dist uses the shared D3 function');
});

test('E1 the A/B benchmark enforces a relative budget, interleaves, and times the integrity check separately', () => {
  const b = readFileSync(new URL('../site/scripts/bench-compare.mjs', import.meta.url), 'utf8');
  assert.match(b, /i % 2 === 0 \? \['base', 'head'\] : \['head', 'base'\]/, 'interleaved');
  assert.match(b, /check-dist\.mjs/);
  assert.match(b, /ratio\('total', 'p50'\) > limit/);
  assert.match(b, /ratio\('total', 'p95'\) > limit/);
  assert.match(b, /process\.exit\(result\.pass \? 0 : 1\)/);
  assert.match(b, /--budget', 10/, 'default budget stays 10 per cent');
  const wf = readFileSync(new URL('../.github/workflows/site.yml', import.meta.url), 'utf8');
  assert.match(wf, /bench-compare\.mjs --base/);
});
