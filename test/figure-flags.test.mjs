// A5: internal editorial-assistance flags for figures that appear to differ between reports of one story. Fictional, adversarial
// text only. The flags are a prompt to look, never a finding; the output holds no publisher text; nothing public can see it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { extractFigures, intervalOf, flagFigureDifferences, MAX_GAP_MS } from '../internal/figures/figures.mjs';
import * as P from '../src/ingest/item-policy.mjs';
import * as R from '../src/ingest/revisions.mjs';
import { buildSiteSnapshot } from '../src/site/snapshot.mjs';
import * as W from '../fixtures/site/world.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const json = p => JSON.parse(readFileSync(join(root, p), 'utf8'));
const NOW = Date.parse('2026-11-25T14:36:00Z');
const clone = x => JSON.parse(JSON.stringify(x));
const SRC = ['alpha', 'beta', 'gamma'].map(id => ({ ...W.makeSource(id, id, { type: 'independent-news', label: 'Fictional', sections: ['uk'], excerpt: true }), linkHosts: [] }));
const REG = { ...W.register, sources: SRC };
const rec = (id, sourceId, title, o = {}) => ({ id, sourceId, url: `https://${sourceId}.example/${id}`, publishedAt: new Date(NOW - (o.ago ?? 60) * 60_000).toISOString(), groupId: o.group || 'g1', ownerGroup: sourceId, title, ...(o.excerpt ? { excerpt: o.excerpt } : {}), sh: 'abc' });
const stateOf = (...recs) => ({ product: 'public', version: 1, nextGroupId: 9, items: Object.fromEntries(recs.map(r => [r.id, r])), groups: {}, sources: {}, quarantine: {} });
const flag = (register, state, o = {}) => flagFigureDifferences({ register, state, itemPolicy: P.NO_ITEM_POLICY, now: NOW, ...o });
const pair = (a, b, o = {}) => flag(REG, stateOf(rec('x1', 'alpha', a, o.a), rec('x2', 'beta', b, o.b)));
const flagged = r => r.flags.length === 1;
const f1 = text => { const l = extractFigures(text); assert.equal(l.length, 1, `${text} -> ${JSON.stringify(l.map(x => [x.kind, x.unit, x.value]))}`); return l[0]; };

test('FIG-1 figures are told apart: percent, percentage points, currencies, counts, levels and changes', () => {
  assert.deepEqual([f1('Inflation rose to 3.2% in October')].map(f => [f.kind, f.unit, f.role, f.value]), [['percent', 'percent', 'level', 3.2]]);
  assert.deepEqual([f1('Inflation rose by 0.3% in October')].map(f => [f.kind, f.role]), [['percent', 'change']]);
  assert.equal(f1('Prices up 2 per cent').role, 'change');
  const both = extractFigures('Rates up 0.5 percentage points to 4.75%');
  assert.deepEqual(both.map(f => [f.kind, f.role, f.value]), [['percentage-point', 'change', 0.5], ['percent', 'level', 4.75]]);
  assert.deepEqual([f1('Government to spend £2.5 billion on schools')].map(f => [f.kind, f.unit, f.value]), [['currency', 'GBP', 2.5e9]]);
  assert.equal(f1('A fine of US$12 million').unit, 'USD');
  assert.deepEqual([f1('A fine of $12 million')].map(f => [f.unit, f.unreliable]), [['DOLLAR?', 'ambiguous-currency']], 'a bare dollar sign names no currency');
  assert.equal(f1('A fine of 12 thousand euros').unit, 'EUR');
  assert.deepEqual([f1('About 300 homes were damaged')].map(f => [f.kind, f.unit, f.qualifier]), [['count', 'home', 'approx']]);
  assert.equal(f1('More than 100 people died').qualifier, 'lower');
  assert.equal(f1('Fewer than 20 flights ran').qualifier, 'upper');
});

test('FIG-2 dates, times, years, ordinals, bare numbers and durations are never figures', () => {
  for (const t of ['The vote is on 12 March', 'Doors open at 14:30', 'Doors open at 9am', 'Published in 2025', 'Her 3rd album', 'A 5G mast', 'Sentenced to 5 years', 'It lasted 40 minutes', 'Number 10 said nothing', 'March 12 was a Tuesday'])
    assert.deepEqual(extractFigures(t), [], t);
});

test('FIG-3 ranges and bounds are one figure with an interval', () => {
  const r = f1('Between 10 and 12 per cent of workers');
  assert.deepEqual([r.range, r.value, r.high], [true, 10, 12]);
  const m = f1('Cost of £5-7 million'); assert.deepEqual([m.unit, m.value, m.high], ['GBP', 5e6, 7e6]);
  assert.deepEqual([f1('12 to 15 thousand US dollars')].map(f => [f.unit, f.value, f.high]), [['USD', 12000, 15000]]);
  assert.equal(f1('12 to 15 thousand dollars').unreliable, 'ambiguous-currency');
  const iv = x => intervalOf(f1(x));
  assert.ok(iv('About 100 people came').lo < 100 && iv('About 100 people came').hi > 100);
  assert.deepEqual([iv('More than 100 people died').lo, iv('More than 100 people died').hi], [100, Infinity]);
  assert.ok(iv('Inflation 3.2%').hi < iv('Inflation 3.3%').lo, 'a rounded figure covers its rounding, half-open: 3.2 and 3.3 are different published values');
});

test('FIG-4 two reports of the same measure with figures that cannot both be the published value are flagged, as a prompt only', () => {
  const r = pair('Unemployment rate 4.1% across the UK labour market', 'UK labour market unemployment rate 4.3% according to figures'.replace(' according to figures', ''));
  assert.ok(flagged(r), JSON.stringify(r.abstained));
  const f = r.flags[0];
  assert.equal(f.kind, 'figures-differ'); assert.equal(f.unit, 'percent:percent'); assert.equal(f.role, 'level');
  assert.deepEqual(f.items.map(i => i.id), ['x1', 'x2']);
  assert.match(f.note, /does not say which figure is right/);
  for (const bad of ['correct', 'wrong', 'error', 'untrue', 'misreport', 'inaccurate']) assert.doesNotMatch(JSON.stringify(r), new RegExp(bad, 'i'));
});

test('FIG-5 different numbers alone prove nothing: unlike measures, periods, units and populations abstain', () => {
  const cases = [
    ['different description', 'Unemployment rate 4.1% across the UK labour market', 'Mortgage approvals 4.3% lower than before', 'different-description'],
    ['different period', 'Unemployment rate 4.1% in October for the UK labour market', 'UK labour market unemployment rate 4.3% in September', 'different-period'],
    ['period on one side', 'Unemployment rate 4.1% across the UK labour market', 'UK labour market unemployment rate 4.3% in September', 'period-unstated-on-one-side'],
    ['percent vs percentage points', 'Unemployment rate rose 0.2 percentage points in the UK labour market', 'UK labour market unemployment rate 4.2% official', 'different-unit'],
    ['change vs level', 'UK labour market unemployment rate rose by 0.2% officially', 'UK labour market unemployment rate 4.2% officially', 'different-role'],
    ['different currency', 'Council approves £3 million for the new library building', 'Council approves $4 million for the new library building', 'different-unit'],
    ['men vs women', 'Unemployment rate 4.1% for men across the UK labour market', 'Unemployment rate 4.3% for women across the UK labour market', 'contrasting-qualifier'],
    ['england vs wales', 'Hospital waiting list 120000 patients in England this autumn', 'Hospital waiting list 90000 patients in Wales this autumn', 'contrasting-qualifier'],
    ['forecast', 'Economists forecast unemployment rate 4.1% across the UK labour market', 'UK labour market unemployment rate 4.3% official', 'claim-or-forecast'],
    ['claim', 'Union says 400 jobs lost at the Fictional Steelworks plant', 'Fictional Steelworks plant loses 300 jobs', 'claim-or-forecast'],
  ];
  for (const [name, a, b, why] of cases) { const r = pair(a, b); assert.equal(r.flags.length, 0, name); assert.ok(r.abstained[why] >= 1, `${name}: ${JSON.stringify(r.abstained)}`); }
});

test('FIG-6 approximations, ranges, bounds and rounding that are consistent are not flagged; ones that cannot be are', () => {
  const same = ['Fictional Steelworks plant loses', 'jobs at the Fictional Steelworks plant'];
  const mk = (x, y) => pair(`${same[0]} ${x} jobs`, `${y} ${same[1]}`);
  assert.equal(mk('about 300', '290').flags.length, 0, 'about 300 covers 290');
  assert.equal(mk('about 300', '400').flags.length, 1, 'about 300 does not cover 400');
  assert.equal(mk('between 280 and 320', '300').flags.length, 0);
  assert.equal(mk('between 280 and 320', '400').flags.length, 1);
  assert.equal(mk('more than 100', '120').flags.length, 0);
  assert.equal(mk('more than 100', '90').flags.length, 1);
  assert.equal(mk('300', '300').flags.length, 0);
  assert.equal(mk('1.2 million', '1,200,000').flags.length, 0, 'the same value written two ways');
  assert.equal(mk('1.2 million', '1,400,000').flags.length, 1);
});

test('FIG-7 later updates, one source, and more than one candidate figure are not compared', () => {
  const a = 'Fictional Steelworks plant loses 300 jobs', b = 'Fictional Steelworks plant loses 400 jobs';
  assert.equal(pair(a, b).flags.length, 1, 'control');
  const far = pair(a, b, { b: { ago: 60 + 4 * 60 } });
  assert.equal(far.flags.length, 0); assert.equal(far.abstained['reports-far-apart-update-possible'], 1);
  assert.ok(MAX_GAP_MS === 3 * 3600_000);
  const same = flag(REG, stateOf(rec('x1', 'alpha', a), rec('x2', 'alpha', b)));
  assert.equal(same.flags.length, 0); assert.equal(same.abstained['same-source'], 1);
  const many = pair('Fictional Steelworks plant loses 300 jobs and 40 jobs elsewhere', b);
  assert.equal(many.flags.length, 0); assert.equal(many.abstained['more-than-one-figure-of-the-kind'], 1);
  const otherGroup = flag(REG, stateOf(rec('x1', 'alpha', a, { group: 'g1' }), rec('x2', 'beta', b, { group: 'g2' })));
  assert.equal(otherGroup.flags.length, 0, 'only reports grouped as one story are compared');
});

test('FIG-8 only items whose effective analyse right is confirmed are read, and only the text already retained', () => {
  const a = 'Fictional Steelworks plant loses 300 jobs', b = 'Fictional Steelworks plant loses 400 jobs';
  const without = (id, patch) => ({ ...SRC.find(s => s.id === id), rights: { ...SRC.find(s => s.id === id).rights, ...patch } });
  const NO = { status: 'pending', basis: 'none', clause: 'x' };
  const r = flag({ ...REG, sources: [SRC[0], without('beta', { analyse: NO, group: NO })] }, stateOf(rec('x1', 'alpha', a), rec('x2', 'beta', b)));
  assert.equal(r.flags.length, 0); assert.equal(r.read, 1); assert.equal(r.notRead, 1, 'a grouping-only item is not read for analysis');
  const noFetch = flag({ ...REG, sources: [SRC[0], without('beta', { fetch: NO })] }, stateOf(rec('x1', 'alpha', a), rec('x2', 'beta', b)));
  assert.equal(noFetch.notRead, 1);
  const unknown = flag({ ...REG, sources: [SRC[0]] }, stateOf(rec('x1', 'alpha', a), rec('x2', 'beta', b)));
  assert.equal(unknown.notRead, 1, 'an item whose source is not in the register is not read');
  // The excerpt is read only under an excerpt right; a stale one on a source without it is ignored.
  const noExcerpt = { ...REG, sources: [SRC[0], without('beta', { excerpt: NO })] };
  const text = flag(noExcerpt, stateOf(rec('x1', 'alpha', 'Fictional Steelworks plant news', { excerpt: 'It loses 300 jobs.' }), rec('x2', 'beta', 'Fictional Steelworks plant news', { excerpt: 'It loses 400 jobs.' })));
  assert.equal(text.flags.length, 0, 'the beta excerpt is not read');
  const both = flag(REG, stateOf(rec('x1', 'alpha', 'Fictional Steelworks plant news', { excerpt: 'It loses 300 jobs.' }), rec('x2', 'beta', 'Fictional Steelworks plant news', { excerpt: 'It loses 400 jobs.' })));
  assert.equal(both.flags.length, 1, 'with the excerpt right, the retained excerpt is read');
  // A held right (the effective register) is never read.
  const held = { ...REG, sources: [SRC[0], without('beta', { analyse: NO })] };
  assert.equal(flag(held, stateOf(rec('x1', 'alpha', a), rec('x2', 'beta', b))).flags.length, 0);
});

test('FIG-9 an item policy source is read only through a profile that allows analysis', () => {
  const allow = (id, rights) => ({ id, match: [id], action: 'allow', rights, evidence: { ref: 'fixture', reviewedAt: '2026-11-20' } });
  const FULL = { fetch: 'confirmed', analyse: 'confirmed', group: 'confirmed', headline: 'confirmed' };
  const policy = P.loadItemPolicy({ version: 1, sources: { beta: { requires: 'profile', organisation: { from: 'author', status: 'resolved', evidence: 'fictional' }, profiles: [allow('full', FULL), allow('noanalyse', { ...FULL, analyse: 'pending' })] } } });
  const a = 'Fictional Steelworks plant loses 300 jobs', b = 'Fictional Steelworks plant loses 400 jobs';
  const at = org => stateOf(rec('x1', 'alpha', a), { ...rec('x2', 'beta', b), org: [org], orgFrom: 'author' });
  const go = org => flagFigureDifferences({ register: REG, state: at(org), itemPolicy: policy, now: NOW });
  assert.equal(go('full').flags.length, 1, 'a profile that allows analysis');
  const narrowed = go('noanalyse'); assert.equal(narrowed.flags.length, 0); assert.equal(narrowed.notRead, 1, 'a profile without analyse: not read');
  const unknown = go('nobody'); assert.equal(unknown.flags.length, 0); assert.equal(unknown.notRead, 1, 'an organisation no profile names: not read');
  const none = flagFigureDifferences({ register: REG, state: stateOf(rec('x1', 'alpha', a), rec('x2', 'beta', b)), itemPolicy: policy, now: NOW });
  assert.equal(none.notRead, 1, 'an item with no recorded organisation: not read');
});

test('FIG-10 the output holds no publisher text and nothing beyond ids, numbers, kinds and reason codes', () => {
  const r = pair('Unemployment rate 4.1% across the UK labour market', 'UK labour market unemployment rate 4.3% official');
  assert.equal(r.flags.length, 1);
  const s = JSON.stringify(r);
  for (const w of ['unemployment', 'labour', 'market', 'official', 'across']) assert.doesNotMatch(s.toLowerCase(), new RegExp(w), w);
  assert.deepEqual(Object.keys(r).sort(), ['abstained', 'flags', 'generatedAt', 'internal', 'notRead', 'notReadBy', 'read', 'staleAfter', 'version']);
  assert.deepEqual(Object.keys(r.flags[0]).sort(), ['group', 'items', 'kind', 'note', 'role', 'unit']);
  assert.deepEqual(Object.keys(r.flags[0].items[0]).sort(), ['high', 'highUnbounded', 'id', 'low', 'lowUnbounded', 'qualifier', 'source']);
  assert.equal(r.internal, true);
});

test('FIG-11 it is pure and deterministic: no mutation, and the order of items does not matter', () => {
  const recs = [rec('x1', 'alpha', 'Fictional Steelworks plant loses 300 jobs'), rec('x2', 'beta', 'Fictional Steelworks plant loses 400 jobs'), rec('x3', 'gamma', 'Fictional Steelworks plant loses 500 jobs')];
  const st = stateOf(...recs), copy = clone(st), regCopy = clone(REG);
  const a = flag(REG, st), b = flag(REG, stateOf(...[...recs].reverse()));
  assert.deepEqual(a, b);
  assert.equal(a.flags.length, 3);
  assert.deepEqual(st, copy); assert.deepEqual(REG, regCopy);
});

// ---------- nothing public can see it ----------
const PRODUCTION = ['src', 'scripts', 'site/src', 'site/public', 'site/scripts', 'config', 'bench', '.github', 'proposed-workflows', 'fixtures'];
const walk = dir => (!existsSync(dir) ? [] : readdirSync(dir).flatMap(n => (['node_modules', '.astro', 'dist'].includes(n) ? [] : (p => (statSync(p).isDirectory() ? walk(p) : [p]))(join(dir, n)))));
const prodFiles = () => PRODUCTION.flatMap(d => walk(join(root, d))).filter(f => /\.(mjs|js|ts|astro|json|ya?ml|html|css)$/.test(f));

test('FIG-12 no public path, workflow or script names the internal tool or its vocabulary', () => {
  const banned = /internal\/figures|figure-flags|flagFigureDifferences|figures-differ|internal-out|extractFigures/;
  const hits = prodFiles().filter(f => banned.test(readFileSync(f, 'utf8'))).map(f => relative(root, f));
  assert.deepEqual(hits, []);
  assert.ok(prodFiles().length > 50);
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.ok(!JSON.stringify(pkg.scripts).includes('internal/'), 'no npm script runs it');
});

test('FIG-13 the internal tool does not touch grouping, and imports nothing that publishes', () => {
  const src = readFileSync(join(root, 'internal/figures/figures.mjs'), 'utf8');
  const imports = [...src.matchAll(/from '([^']+)'/g)].map(m => m[1]);
  assert.deepEqual(imports.sort(), ['../../src/ingest/item-policy.mjs']);
  assert.doesNotMatch(src, /Grouper|group\.mjs|writeFile|fetch\(|process\.env/);
});

test('FIG-14 a snapshot built from state holding flaggable groups is identical with or without the tool and shows no flag', () => {
  const taxonomy = json('config/taxonomy.json'), library = json('fixtures/site/library.json');
  const st = stateOf(rec('x1', 'alpha', 'Fictional Steelworks plant loses 300 jobs'), rec('x2', 'beta', 'Fictional Steelworks plant loses 400 jobs'));
  const build = () => buildSiteSnapshot({ register: REG, state: clone(st), taxonomy, library, now: NOW, synthetic: false, itemPolicy: P.NO_ITEM_POLICY, signals: R.NO_SIGNAL_MAPPINGS });
  const before = build();
  const r = flag(REG, clone(st)); assert.equal(r.flags.length, 1);
  const after = build();
  assert.deepEqual(after, before);
  const text = JSON.stringify(after);
  assert.doesNotMatch(text, /figures-differ|flags|abstain|editor to compare|low"|"high"/);
  assert.equal(after.items.length, 2);
});

test('FIG-15 the command line prints counts only, writes only under internal-out/, and refuses a published or outside path', () => {
  const dir = mkdtempSync(join(tmpdir(), 'figs-'));
  const state = join(dir, 'state.json'); writeFileSync(state, JSON.stringify(stateOf(rec('x1', 'alpha', 'Fictional Steelworks plant loses 300 jobs'))));
  const run = out => spawnSync(process.execPath, [join(root, 'internal/figures/cli.mjs'), '--state', state, '--out', out, '--register', join(root, 'config/sources.json')], { cwd: root, encoding: 'utf8' });
  const made = !existsSync(join(root, 'internal-out')), name = `internal-out/fig15-${process.pid}.json`;
  try {
    const ok = run(name);
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /^items read \d+, not read \d+, flags \d+, abstained \d+\n$/);
    assert.ok(existsSync(join(root, name)));
  } finally { rmSync(join(root, name), { force: true }); if (made) rmSync(join(root, 'internal-out'), { recursive: true, force: true }); }
  for (const bad of [join(dir, 'flags.json'), 'site/public/x.json', 'src/x.json', 'docs/x.json', 'dist/x.json', 'config/x.json']) { const r = run(bad); assert.equal(r.status, 2, bad); assert.ok(!existsSync(join(root, bad)) && !existsSync(bad), bad); }
});
