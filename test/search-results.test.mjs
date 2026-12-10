// What a search result shows: the kind of page, its section in the section's own colour, the headline once, and a snippet that does not
// repeat the headline. The browser script is run as it ships (in a sandbox with no page), and the built-site checks are run on small examples.
// Fictional text only. The real Pagefind index and the built pages are checked in CI by site/scripts/check-dist.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { checkSearchPage, checkSearchFragments, KINDS, INTERFACE_PHRASES } from '../site/scripts/search-checks.mjs';
import { fileURLToPath } from 'node:url';

const SRC = readFileSync(new URL('../site/public/js/search.js', import.meta.url), 'utf8');
const sandbox = { module: { exports: {} }, document: { querySelector: () => null, getElementById: () => null } };
sandbox.globalThis = sandbox; vm.runInNewContext(SRC, sandbox, { filename: 'search.js' });
const { tidy, kicker, row, by } = sandbox.module.exports;
const SECTIONS = { uk: ['UK', 'ku'], economy: ['Economy', 'ke'], defence: ['Defence', 'kd'] };

test('S1 the snippet no longer repeats the headline, whether it is at the start, in the middle or quoted', () => {
  const t = 'Fictional Treasury publishes a quarterly borrowing figure';
  assert.equal(tidy(`${t}. The fictional Treasury says borrowing was <mark>lower</mark> than forecast.`, t), 'The fictional Treasury says borrowing was <mark>lower</mark> than forecast.');
  assert.equal(tidy(`… borrowing was lower than forecast. “${t}” The invented office said so.`, t), '… borrowing was lower than forecast. The invented office said so.');
  assert.equal(tidy(`Fictional <mark>Treasury</mark> publishes a quarterly borrowing figure. Ministers will respond later in the week.`, t), 'Ministers will respond later in the week.', 'a match inside the repeated headline is removed with it');
  assert.equal(tidy(`${t}. ${t}.`, t), '', 'nothing is left when the snippet was only the headline');
  assert.equal(tidy('a <mark>b</mark>', t), '', 'two words are not a snippet');
});

test('S2 marks stay balanced and nothing but <mark> survives; the headline test is case-insensitive and literal (no pattern characters)', () => {
  assert.equal(tidy('Ministers said <mark>borrowing</mark> (and debt) were [discussed] at length today.', 'Is (this) a [title]?'), 'Ministers said <mark>borrowing</mark> (and debt) were [discussed] at length today.');
  assert.equal(tidy('ALPHA BETA GAMMA. More words follow in this snippet, for <mark>reading</mark>.', 'alpha beta gamma'), 'More words follow in this snippet, for <mark>reading</mark>.');
  assert.equal(tidy('<b>x</b> one two three <mark>four', 'unrelated headline'), '<b>x</b> one two three <mark>four</mark>', 'an unclosed mark is closed; other markup stays text, which the row escapes');
  assert.equal(tidy('Headline words here. stray </mark> end of the snippet for you', 'Headline words here'), 'stray end of the snippet for you');
});

test('S3 a result says what it is: the section in its own colour, then the kind; a page that declares neither shows neither', () => {
  assert.equal(kicker({ kind: ['story'], section: ['uk'] }, SECTIONS), '<span class="k-ku">UK</span> · Story');
  assert.equal(kicker({ kind: ['section'], section: ['economy'] }, SECTIONS), '<span class="k-ke">Economy</span> · Section');
  assert.equal(kicker({ kind: ['library'], section: ['defence'] }, SECTIONS), '<span class="k-kd">Defence</span> · Library');
  assert.equal(kicker({ kind: ['history'] }, SECTIONS), 'History &amp; Impact');
  assert.equal(kicker({ kind: ['briefing'] }, SECTIONS), 'Briefing');
  assert.equal(kicker({ kind: ['story'], section: ['nowhere'] }, SECTIONS), 'Story', 'an unknown section id is left out, not guessed');
  assert.equal(kicker({}, SECTIONS), ''); assert.equal(kicker(null, SECTIONS), '');
  assert.equal(kicker({ kind: ['story'], section: ['uk'] }, { uk: ['UK', '" onclick="x'] }), 'UK · Story', 'a colour token that is not a plain class name is not placed in markup');
  assert.deepEqual(Object.keys(sandbox.module.exports.KINDS).sort(), [...KINDS].sort(), 'the labels cover exactly the kinds the build checks');
});

test('S4 a result row keeps the headline once, links only to this site, escapes everything, and omits an empty snippet', () => {
  const d = { url: '/story/g1/', meta: { title: 'Fictional <Treasury> & co' }, filters: { kind: ['story'], section: ['uk'] }, excerpt: 'Fictional <Treasury> & co. Borrowing was <mark>lower</mark> than the invented forecast said.' };
  const html = row(d, SECTIONS);
  assert.equal(html, '<li><span class="kk-s c-ink3"><span class="k-ku">UK</span> · Story</span><a class="hl hC" href="/story/g1/">Fictional &lt;Treasury&gt; &amp; co</a><p class="body-s">Borrowing was <mark>lower</mark> than the invented forecast said.</p></li>');
  assert.ok(row({ ...d, excerpt: 'Fictional <Treasury> & co.' }, SECTIONS).indexOf('<p') < 0, 'no snippet paragraph when nothing is left');
  assert.match(row({ ...d, url: 'https://elsewhere.example/x' }, SECTIONS), /href="#"/, 'an address that is not on this site is not linked');
  assert.ok(!/<script/i.test(row({ ...d, excerpt: '<script>alert(1)</script> one two three four', meta: { title: 'T' } }, SECTIONS)));
});

test('S5 the page check: an indexed page declares exactly one known kind and at most one section; pages that are not indexed are not asked', () => {
  const ok = k => `<main id="main" data-pagefind-body><span hidden data-pagefind-filter="kind:${k}"></span><span hidden data-pagefind-filter="section:uk"></span></main>`;
  for (const k of KINDS) assert.deepEqual(checkSearchPage(ok(k)), []);
  assert.deepEqual(checkSearchPage('<main id="main">no index</main>'), []);
  assert.match(checkSearchPage('<main data-pagefind-body></main>')[0], /0 search kinds/);
  assert.match(checkSearchPage('<main data-pagefind-body><i data-pagefind-filter="kind:story"></i><i data-pagefind-filter="kind:library"></i></main>')[0], /2 search kinds/);
  assert.match(checkSearchPage('<main data-pagefind-body><i data-pagefind-filter="kind:poem"></i></main>')[0], /unknown search kind/);
  assert.match(checkSearchPage('<main data-pagefind-body><i data-pagefind-filter="kind:story"></i><i data-pagefind-filter="section:UK Now"></i></main>')[0], /malformed section/);
  assert.match(checkSearchPage('<main data-pagefind-body><i data-pagefind-filter="kind:story"></i><i data-pagefind-filter="section:uk"></i><i data-pagefind-filter="section:economy"></i></main>')[0], /more than one section/);
});

test('S6 the index check: every fragment has a kind and a title, none holds interface wording, and an unreadable index is reported', () => {
  const frag = (o = {}) => JSON.stringify({ url: '/story/g1/', content: 'Borrowing was lower than the invented forecast said.', filters: { kind: ['story'], section: ['uk'], publisher: ['sample-a'], secbasis: ['story'] }, meta: { title: 'Fictional Treasury figure' }, ...o });
  assert.deepEqual(checkSearchFragments([frag()]), []);
  assert.match(checkSearchFragments([frag({ filters: {} })])[0], /without a kind/);
  assert.match(checkSearchFragments([frag({ filters: { kind: ['poem'] } })])[0], /unknown kind/);
  assert.match(checkSearchFragments([frag({ meta: {} })])[0], /without a title/);
  for (const p of INTERFACE_PHRASES) assert.match(checkSearchFragments([frag({ content: `The words ${p} appear here.` })])[0], /interface wording/);
  assert.match(checkSearchFragments([frag({ filters: { kind: ['story'] } })])[0], /without a publisher filter/);
  assert.match(checkSearchFragments([frag({ filters: { kind: ['story'], publisher: ['sample-a'], secbasis: ['maybe'] } })])[0], /unknown section basis/);
  assert.deepEqual(checkSearchFragments([frag({ url: '/uk/', filters: { kind: ['section'], section: ['uk'] } })]), [], 'a section page has no publisher');
  assert.match(checkSearchFragments(['', 'not json'])[0], /no search fragments could be read/);
});

test('S7 every indexed page template declares its kind, no Save button invents a "News" category, and the Pagefind ignore stays on the controls', () => {
  const root = fileURLToPath(new URL('../site/src/', import.meta.url)), files = [];
  (function walk(d) { for (const e of readdirSync(d)) { const p = join(d, e); if (statSync(p).isDirectory()) walk(p); else if (/\.astro$/.test(e)) files.push(p); } })(root);
  const indexed = files.filter(f => /data-pagefind-body/.test(readFileSync(f, 'utf8')));
  assert.ok(indexed.length >= 5, `found the indexed templates (${indexed.length})`);
  for (const f of indexed) assert.match(readFileSync(f, 'utf8'), /data-pagefind-filter=(?:"kind:[a-z]+"|\{`kind:)/, `${f.slice(root.length)} declares its kind`);
  const save = readFileSync(join(root, 'components/SaveButton.astro'), 'utf8');
  assert.ok(!/sectionName/.test(save) && /data-tok=\{tok\}/.test(save) && (save.match(/data-pagefind-ignore/g) || []).length === 1, 'Save keeps the section name and colour, or nothing; the button with a text label stays out of the index');
  assert.match(readFileSync(join(root, 'components/Kicker.astro'), 'utf8'), /data-pagefind-ignore=\{quiet/);
  // Labels are kept out of the index only where a page is indexed, so the pages that are not (the full-volume latest list) carry no extra markup.
  assert.match(readFileSync(join(root, 'pages/[section].astro'), 'utf8'), /<Feed [^>]*\bquiet\b/, 'the section page asks its feed to stay quiet');
  assert.ok(!/quiet/.test(readFileSync(join(root, 'pages/latest/index.astro'), 'utf8')), 'the latest list, which is not indexed, adds nothing');
});

const PUBS = { 'sample-a': 'Sample Paper A', 'sample-b': 'Sample Paper B', 'sample-x': '<b>Sample "X"</b>' };

test('S8 a result names its publishers whether or not it has a snippet; several are listed once each; unknown ids are left out; everything is escaped', () => {
  assert.equal(by({ publisher: ['sample-a'] }, PUBS), 'Source: Sample Paper A');
  assert.equal(by({ publisher: ['sample-a', 'sample-b', 'sample-a'] }, PUBS), 'Sources: Sample Paper A, Sample Paper B');
  assert.equal(by({ publisher: ['not-a-source', 'constructor', '__proto__'] }, PUBS), '', 'an id the page does not list names nothing, and prototype names are not ids');
  assert.equal(by({}, PUBS), ''); assert.equal(by(null, PUBS), ''); assert.equal(by({ publisher: ['sample-a'] }, null), '');
  const noSnippet = row({ url: '/story/s1/', meta: { title: 'Invented headline' }, filters: { kind: ['story'], publisher: ['sample-a'] }, excerpt: '' }, SECTIONS, PUBS);
  assert.ok(noSnippet.includes('<p class="meta-s" data-by>Source: Sample Paper A</p>') && !noSnippet.includes('body-s'), 'no useful snippet: the publisher is still shown');
  const withSnippet = row({ url: '/story/s1/', meta: { title: 'Invented headline' }, filters: { kind: ['story'], publisher: ['sample-a', 'sample-b'] }, excerpt: 'Something <mark>else</mark> entirely, in more than two words.' }, SECTIONS, PUBS);
  assert.ok(withSnippet.includes('Sources: Sample Paper A, Sample Paper B') && withSnippet.includes('body-s'), 'a snippet does not replace the attribution');
  const named = row({ url: '/story/s1/', meta: { title: 'Invented headline' }, filters: { kind: ['story'], publisher: ['sample-a'] }, excerpt: 'Sample Paper A reports <mark>something</mark> in several words.' }, SECTIONS, PUBS);
  assert.ok(named.includes('data-by>Source: Sample Paper A</p>'), 'shown even when the snippet happens to contain the publisher\'s name: attribution never depends on the snippet');
  const odd = row({ url: '/story/s1/', meta: { title: 't' }, filters: { publisher: ['sample-x'] } }, SECTIONS, PUBS);
  assert.ok(odd.includes('&lt;b&gt;Sample &quot;X&quot;&lt;/b&gt;') && !odd.includes('<b>Sample'), 'a name is escaped');
  const section = row({ url: '/defence/', meta: { title: 'Defence' }, filters: { kind: ['section'], section: ['defence'] } }, SECTIONS, PUBS);
  assert.ok(!section.includes('data-by'), 'a section page has no publisher line');
});

test('S9 a section that is only the source\'s own subject says so; a story the build classified itself does not', () => {
  assert.equal(kicker({ kind: ['story'], section: ['defence'], secbasis: ['story'] }, SECTIONS), '<span class="k-kd">Defence</span> · Story');
  assert.equal(kicker({ kind: ['story'], section: ['defence'], secbasis: ['source'] }, SECTIONS), '<span class="k-kd">Defence source</span> · Story');
  assert.equal(kicker({ kind: ['story'], section: ['defence'] }, SECTIONS), '<span class="k-kd">Defence</span> · Story', 'a page without the filter is unchanged');
  assert.equal(kicker({ kind: ['story'], section: ['defence'], secbasis: ['<b>'] }, SECTIONS), '<span class="k-kd">Defence</span> · Story', 'only the word "source" changes anything');
  assert.equal(kicker({ kind: ['story'], secbasis: ['source'] }, SECTIONS), 'Story', 'no section: nothing to qualify');
});

test('S10 the search page passes the publisher names to the script and the story page declares who published it and how its section was decided', () => {
  const page = readFileSync(new URL('../site/src/pages/search/index.astro', import.meta.url), 'utf8'), story = readFileSync(new URL('../site/src/pages/story/[id].astro', import.meta.url), 'utf8');
  assert.match(page, /data-publishers=/); assert.match(page, /fromEntries\(\[\.\.\.sources\]\.map\(\(\[id, s\]\) => \[id, s\.name\]\)\)/, 'a map of source id to name');
  assert.match(story, /publisher:\$\{/); assert.match(story, /secbasis:\$\{|secbasis:/);
});
