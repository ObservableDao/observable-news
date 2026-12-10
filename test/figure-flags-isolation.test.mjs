// A5 corrections: the figure tool fails closed on permissions, writes only where it is allowed, and abstains on figures it cannot
// read reliably. Fictional, adversarial material only; every command-line run happens in a throwaway copy of the repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, symlinkSync, linkSync, readdirSync, statSync, rmSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { flagFigureDifferences, extractFigures } from '../internal/figures/figures.mjs';
import { loadEffectivePermissions, PermissionsUnavailable } from '../internal/figures/permissions.mjs';
import { assertJsonSafe, OutputRefused } from '../internal/figures/output.mjs';
import * as P from '../src/ingest/item-policy.mjs';
import * as W from '../fixtures/site/world.mjs';
import { symlinkSkip } from './symlink-support.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const NOW = Date.parse('2026-11-25T14:36:00Z');
const SRC = ['alpha', 'beta', 'gamma'].map(id => ({ ...W.makeSource(id, id, { type: 'independent-news', label: 'Fictional', sections: ['uk'], excerpt: true }), linkHosts: [] }));
const REG = { ...W.register, sources: SRC };
const rec = (id, sourceId, title, o = {}) => ({ id, sourceId, url: `https://${sourceId}.example/${id}`, publishedAt: new Date(NOW - (o.ago ?? 60) * 60_000).toISOString(), groupId: o.group || 'g1', title, sh: 'abc', ...(o.extra || {}) });
const stateOf = (...recs) => ({ version: 1, nextGroupId: 9, items: Object.fromEntries(recs.map(r => [r.id, r])), groups: {}, sources: {}, quarantine: {} });
const flag = (register, state, o = {}) => flagFigureDifferences({ register, state, itemPolicy: P.NO_ITEM_POLICY, now: NOW, ...o });
const A = 'Fictional Steelworks plant loses 300 jobs', B = 'Fictional Steelworks plant loses 400 jobs';
const pair = (a, b, oa, ob) => flag(REG, stateOf(rec('x1', 'alpha', a, oa), rec('x2', 'beta', b, ob)));

// A throwaway repository: the tool's own directories, its config and a .gitignore, under git.
function mkRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'figrepo-'));
  for (const d of ['internal', 'src', 'config']) cpSync(join(root, d), join(dir, d), { recursive: true });
  cpSync(join(root, 'package.json'), join(dir, 'package.json'));
  writeFileSync(join(dir, '.gitignore'), 'internal-out/\nout/\n');
  for (const d of ['site/public', 'docs', 'dist', 'out', 'bench-out']) mkdirSync(join(dir, d), { recursive: true });
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: dir }).status, 0);
  return dir;
}
const run = (repo, args, env = {}) => spawnSync(process.execPath, [join(repo, 'internal/figures/cli.mjs'), ...args], { cwd: repo, encoding: 'utf8', env: { ...process.env, ...env } });
const real = { mongabay: 'mongabay', ons: 'ons', gv: 'global-voices' };
const realState = (...extra) => stateOf(rec('m1', real.mongabay, 'Fictional Steelworks plant loses 300 jobs'), rec('o1', real.ons, 'Fictional Steelworks plant loses 400 jobs'), ...extra);
let seq = 0;
const writeState = (repo, st) => { const p = join(repo, `state-${++seq}.json`); writeFileSync(p, typeof st === 'string' ? st : JSON.stringify(st)); return p; };
const files = (dir, skip = ['.git', 'internal-out']) => readdirSync(dir, { withFileTypes: true, recursive: true }).filter(e => e.isFile()).map(e => relative(dir, join(e.parentPath ?? e.path, e.name)).split(sep).join('/')).filter(f => !skip.some(s => f === s || f.startsWith(s + '/') || f.startsWith('.git/'))).sort();
const snapshot = dir => files(dir).map(f => `${f}:${statSync(join(dir, f)).size}`);

test('A5-FIX-1 the permission loader fails closed: each missing, invalid or unappliable input stops it with a reason code', () => {
  const reg = join(root, 'config/sources.json');
  const ok = loadEffectivePermissions({ registerPath: reg });
  assert.ok(ok.register.sources.length > 0 && ok.itemPolicy.sources instanceof Map);
  const gv = ok.register.sources.find(s => s.id === 'global-voices');
  assert.notEqual(gv.rights.fetch.status, 'confirmed', 'the documentary hold is applied: the effective register is what is read');
  const code = deps => { try { loadEffectivePermissions({ registerPath: reg, deps }); } catch (e) { assert.ok(e instanceof PermissionsUnavailable); return e.code; } return 'no error'; };
  assert.equal(code({ readRegister: () => { throw new Error('ENOENT'); } }), 'register-unreadable');
  assert.equal(code({ readRegister: () => ({ version: 1, sources: [{ id: 'x' }] }) }), 'register-invalid');
  assert.equal(code({ holds: () => { throw new Error('missing'); } }), 'holds-unavailable');
  assert.equal(code({ holds: () => ({ version: 1, holds: [{ id: 'h', source: 'nobody', rights: ['fetch'] }] }) }), 'holds-unappliable');
  assert.equal(code({ holds: () => null }), 'holds-unappliable');
  assert.equal(code({ itemPolicy: () => { throw new Error('missing'); } }), 'item-policy-unavailable');
  assert.equal(code({ itemPolicy: () => ({ sources: new Map([['not-in-the-register', {}]]) }) }), 'item-policy-inconsistent-with-register');
  assert.equal(code({ itemPolicy: () => ({}) }), 'item-policy-inconsistent-with-register');
  const err = (() => { try { loadEffectivePermissions({ registerPath: reg, deps: { holds: () => { throw new Error('SECRET-TEXT-FROM-A-FILE'); } } }); } catch (e) { return e; } })();
  assert.doesNotMatch(String(err.message) + String(err.stack).split('\n')[0], /SECRET-TEXT/, 'the reason is a code, never text from a file');
});

test('A5-FIX-2 the command line stops on missing or invalid permission configuration BEFORE the state file is opened, and leaves no stale report', () => {
  const stale = (repo) => { mkdirSync(join(repo, 'internal-out'), { recursive: true }); writeFileSync(join(repo, 'internal-out/figure-flags.json'), '{"old":true}'); };
  const cases = {
    'holds-unavailable': repo => rmSync(join(repo, 'config/holds.json')),
    'holds-unavailable ': repo => writeFileSync(join(repo, 'config/holds.json'), '{ not json'),
    'holds-(?:unavailable|unappliable)': repo => writeFileSync(join(repo, 'config/holds.json'), JSON.stringify({ version: 1, holds: [{ id: 'h', source: 'nobody', rights: ['fetch'], kind: 'documentary', reason: 'x', evidence: ['x'], release: ['x'], recordedAt: '2026-12-02', reviewedBy: 'x' }] })),
    'item-policy-unavailable': repo => rmSync(join(repo, 'config/item-policy.json')),
    'register-unreadable': repo => rmSync(join(repo, 'config/sources.json')),
  };
  for (const [name, break_] of Object.entries(cases)) {
    const repo = mkRepo(); stale(repo); break_(repo);
    // The state path does not exist: if the state were read first the failure would be "state unreadable".
    const r = run(repo, ['--state', join(repo, 'no-such-state.json')]);
    assert.equal(r.status, 1, name);
    assert.match(r.stderr, new RegExp(`permissions unavailable: ${name.trim()}\\b`), `${name}: ${r.stderr}`);
    assert.doesNotMatch(r.stderr, /state unreadable/, name);
    assert.ok(!existsSync(join(repo, 'internal-out/figure-flags.json')), `${name}: an earlier report is removed before the run can fail`);
    rmSync(repo, { recursive: true });
  }
});

test('A5-FIX-3 the command line applies the live holds: a held source is not read, and the others still are', () => {
  const repo = mkRepo();
  const st = writeState(repo, realState(rec('g1', real.gv, 'Fictional Steelworks plant loses 350 jobs')));
  const r = run(repo, ['--state', st, '--now', new Date(NOW).toISOString()]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^items read 2, not read 1, flags 1, abstained 0\n$/);
  const out = JSON.parse(readFileSync(join(repo, 'internal-out/figure-flags.json'), 'utf8'));
  assert.deepEqual(out.notReadBy, { 'fetch-not-permitted': 1 });
  assert.ok(out.flags[0].items.every(i => i.source !== 'global-voices'));
  assert.equal(out.generatedAt, new Date(NOW).toISOString());
  assert.ok(Date.parse(out.staleAfter) - Date.parse(out.generatedAt) === 24 * 3600_000);
  rmSync(repo, { recursive: true });
});

test('A5-FIX-4 the destination is checked as it is on disk: only an ordinary file under the git-ignored internal-out/', () => {
  const repo = mkRepo(), st = writeState(repo, realState()), before = snapshot(repo);
  const go = out => run(repo, ['--state', st, '--out', out, '--now', new Date(NOW).toISOString()]);
  const outside = mkdtempSync(join(tmpdir(), 'figout-'));
  for (const bad of [join(outside, 'x.json'), 'site/public/x.json', 'src/x.json', 'docs/x.json', 'dist/x.json', 'out/x.json', 'bench-out/x.json', 'config/x.json', 'x.json', '.', 'internal-out', 'internal-out/', 'internal-out/../src/x.json', 'internal-out/../../x.json', 'internal-out/x.txt', 'internal-out/.hidden/../../y.json', 'internal-out/x.json/..']) {
    const r = go(bad);
    assert.equal(r.status, 2, `${bad}: ${r.stderr}`);
    assert.match(r.stderr, /refusing to write/, bad);
  }
  assert.deepEqual(snapshot(repo), before, 'nothing in the repository changed');
  assert.deepEqual(readdirSync(outside), [], 'nothing was written outside');
  assert.ok(!existsSync(join(repo, 'internal-out')), 'a refused run does not even create internal-out/');
  const ok = go('internal-out/deep/er/flags.json');
  assert.equal(ok.status, 0, ok.stderr);
  assert.ok(existsSync(join(repo, 'internal-out/deep/er/flags.json')));
  assert.deepEqual(readdirSync(join(repo, 'internal-out/deep/er')), ['flags.json'], 'no temporary file is left');
  rmSync(repo, { recursive: true }); rmSync(outside, { recursive: true });
});

test('A5-FIX-5 junctions, odd file types and hard links on the path are refused', () => {
  const repo = mkRepo(), st = writeState(repo, realState()), outside = mkdtempSync(join(tmpdir(), 'figout-'));
  const go = out => run(repo, ['--state', st, '--out', out]);
  // Directory junctions need no privilege on Windows (elsewhere the type is ignored and a symbolic link is made): they run everywhere.
  // internal-out itself a junction to somewhere else (the file system reports a junction as a link)
  symlinkSync(outside, join(repo, 'internal-out'), 'junction');
  let r = go('internal-out/x.json'); assert.equal(r.status, 2); assert.match(r.stderr, /symbolic-link-on-path/);
  rmSync(join(repo, 'internal-out'));
  // a junction inside internal-out/ to a public directory
  mkdirSync(join(repo, 'internal-out'));
  symlinkSync(join(repo, 'site/public'), join(repo, 'internal-out/pub'), 'junction');
  r = go('internal-out/pub/x.json'); assert.equal(r.status, 2); assert.match(r.stderr, /symbolic-link-on-path/);
  assert.deepEqual(readdirSync(join(repo, 'site/public')), []);
  // the destination a directory, and a path component that is a file
  mkdirSync(join(repo, 'internal-out/adir.json'));
  r = go('internal-out/adir.json'); assert.equal(r.status, 2); assert.match(r.stderr, /not-an-ordinary-file/);
  writeFileSync(join(repo, 'internal-out/afile'), 'x');
  r = go('internal-out/afile/x.json'); assert.equal(r.status, 2); assert.match(r.stderr, /not-a-directory/);
  // a hard link to a file that is also somewhere else
  writeFileSync(join(repo, 'docs/shared.json'), '{}');
  linkSync(join(repo, 'docs/shared.json'), join(repo, 'internal-out/hard.json'));
  r = go('internal-out/hard.json'); assert.equal(r.status, 2); assert.match(r.stderr, /other-links/);
  assert.equal(readFileSync(join(repo, 'docs/shared.json'), 'utf8'), '{}');
  rmSync(repo, { recursive: true }); rmSync(outside, { recursive: true });
});

test('A5-FIX-5s symbolic links on the path are refused: a linked directory, a link to a file elsewhere, a dangling link', { skip: symlinkSkip() }, () => {
  const repo = mkRepo(), st = writeState(repo, realState()), outside = mkdtempSync(join(tmpdir(), 'figout-'));
  const go = out => run(repo, ['--state', st, '--out', out]);
  // internal-out itself a directory symbolic link to somewhere else
  symlinkSync(outside, join(repo, 'internal-out'), 'dir');
  let r = go('internal-out/x.json'); assert.equal(r.status, 2); assert.match(r.stderr, /symbolic-link-on-path/);
  rmSync(join(repo, 'internal-out'));
  // a directory symbolic link inside internal-out/ to a public directory
  mkdirSync(join(repo, 'internal-out'));
  symlinkSync(join(repo, 'site/public'), join(repo, 'internal-out/pub'), 'dir');
  r = go('internal-out/pub/x.json'); assert.equal(r.status, 2); assert.match(r.stderr, /symbolic-link-on-path/);
  assert.deepEqual(readdirSync(join(repo, 'site/public')), []);
  // the destination itself a link to a file elsewhere
  writeFileSync(join(outside, 'target.json'), '{}');
  symlinkSync(join(outside, 'target.json'), join(repo, 'internal-out/link.json'));
  r = go('internal-out/link.json'); assert.equal(r.status, 2); assert.match(r.stderr, /symbolic-link-on-path/);
  assert.equal(readFileSync(join(outside, 'target.json'), 'utf8'), '{}', 'the link target was not touched');
  // a dangling link
  symlinkSync(join(outside, 'gone.json'), join(repo, 'internal-out/dangling.json'));
  r = go('internal-out/dangling.json'); assert.equal(r.status, 2);
  assert.ok(!existsSync(join(outside, 'gone.json')));
  rmSync(repo, { recursive: true }); rmSync(outside, { recursive: true });
});

test('A5-FIX-6 the destination must really be git-ignored, and git must be able to say so', () => {
  const repo = mkRepo(), st = writeState(repo, realState());
  writeFileSync(join(repo, '.gitignore'), 'out/\n');                 // internal-out/ no longer ignored
  let r = run(repo, ['--state', st]); assert.equal(r.status, 2); assert.match(r.stderr, /not-git-ignored/);
  assert.ok(!existsSync(join(repo, 'internal-out')));
  writeFileSync(join(repo, '.gitignore'), 'internal-out/\n');
  r = run(repo, ['--state', st], { PATH: '/nonexistent' }); assert.equal(r.status, 2); assert.match(r.stderr, /cannot-confirm-git-ignored/);
  rmSync(repo, { recursive: true });
});

test('A5-FIX-7 a report is removed before a run and by --withdraw; a partial report is never left', () => {
  const repo = mkRepo(), st = writeState(repo, realState());
  let r = run(repo, ['--state', st, '--now', new Date(NOW).toISOString()]); assert.equal(r.status, 0, r.stderr);
  const file = join(repo, 'internal-out/figure-flags.json'); assert.ok(existsSync(file));
  r = run(repo, ['--withdraw']); assert.equal(r.status, 0); assert.match(r.stdout, /report withdrawn/); assert.ok(!existsSync(file));
  r = run(repo, ['--withdraw']); assert.equal(r.status, 0); assert.match(r.stdout, /no report to withdraw/);
  // an unreadable state removes the earlier report as well: nothing stale outlives a failed run
  run(repo, ['--state', st, '--now', new Date(NOW).toISOString()]); assert.ok(existsSync(file));
  r = run(repo, ['--state', join(repo, 'nope.json')]); assert.equal(r.status, 1); assert.ok(!existsSync(file));
  rmSync(repo, { recursive: true });
});

test('A5-FIX-7s --withdraw does not follow a symbolic link in place of the report', { skip: symlinkSkip() }, () => {
  const repo = mkRepo(), st = writeState(repo, realState());
  const r0 = run(repo, ['--state', st, '--now', new Date(NOW).toISOString()]); assert.equal(r0.status, 0, r0.stderr);
  const file = join(repo, 'internal-out/figure-flags.json'); rmSync(file);
  const outside = mkdtempSync(join(tmpdir(), 'figout-')); writeFileSync(join(outside, 'keep.json'), '{}');
  symlinkSync(join(outside, 'keep.json'), file);
  const r = run(repo, ['--withdraw']); assert.equal(r.status, 2); assert.ok(existsSync(join(outside, 'keep.json')));
  rmSync(repo, { recursive: true }); rmSync(outside, { recursive: true });
});

test('A5-FIX-8 standard output and error carry counts and reason codes only, never text from the state', () => {
  const repo = mkRepo();
  const secret = 'ZEBRA-MARKER-HEADLINE';
  const st = writeState(repo, stateOf(rec('m1', real.mongabay, `${secret} loses 300 jobs`), rec('o1', real.ons, `${secret} loses 400 jobs`)));
  let r = run(repo, ['--state', st, '--now', new Date(NOW).toISOString()]);
  assert.equal(r.status, 0, r.stderr); assert.doesNotMatch(r.stdout + r.stderr, /ZEBRA/);
  const bad = writeState(repo, `{ "items": { "a": { "title": "${secret}" } `);                  // malformed: a parser error can quote it
  r = run(repo, ['--state', bad]); assert.equal(r.status, 1); assert.doesNotMatch(r.stdout + r.stderr, /ZEBRA/); assert.match(r.stderr, /state unreadable/);
  r = run(repo, ['--state', writeState(repo, '[]')]); assert.equal(r.status, 1); assert.match(r.stderr, /state has no items/);
  r = run(repo, ['--state', st, '--now', 'yesterday-ish']); assert.equal(r.status, 2);
  rmSync(repo, { recursive: true });
});

test('A5-FIX-9 an item whose grouping is no longer permitted, or whose headline is not shown, is not read, whatever the stored state says', () => {
  const withRights = (id, patch) => ({ ...SRC.find(s => s.id === id), rights: { ...SRC.find(s => s.id === id).rights, ...patch } });
  const NO = { status: 'pending', basis: 'none', clause: 'x' };
  const control = pair(A, B); assert.equal(control.flags.length, 1);
  const g = flag({ ...REG, sources: [SRC[0], withRights('beta', { group: NO })] }, stateOf(rec('x1', 'alpha', A), rec('x2', 'beta', B)));
  assert.equal(g.flags.length, 0); assert.deepEqual(g.notReadBy, { 'grouping-not-permitted': 1 }, 'stale stored membership: the item stands alone');
  const h = flag({ ...REG, sources: [SRC[0], withRights('beta', { headline: NO })] }, stateOf(rec('x1', 'alpha', A), rec('x2', 'beta', B)));
  assert.equal(h.flags.length, 0); assert.deepEqual(h.notReadBy, { 'headline-not-permitted': 1 });
  const a = flag({ ...REG, sources: [SRC[0], withRights('beta', { analyse: NO })] }, stateOf(rec('x1', 'alpha', A), rec('x2', 'beta', B)));
  assert.deepEqual(a.notReadBy, { 'analysis-not-permitted': 1 });
  const f = flag({ ...REG, sources: [SRC[0], withRights('beta', { fetch: NO })] }, stateOf(rec('x1', 'alpha', A), rec('x2', 'beta', B)));
  assert.deepEqual(f.notReadBy, { 'fetch-not-permitted': 1 });
  const u = flag({ ...REG, sources: [SRC[0]] }, stateOf(rec('x1', 'alpha', A), rec('x2', 'beta', B)));
  assert.deepEqual(u.notReadBy, { 'unknown-source': 1 });
});

test('A5-FIX-10 numeric edge cases abstain: signs, brackets, ambiguous dollars, invalid and future times, later updates, one publisher', () => {
  const abstainedFor = (r, reason) => { assert.equal(r.flags.length, 0, JSON.stringify(r.abstained)); assert.equal(r.abstained[reason], 1, `${reason}: ${JSON.stringify(r.abstained)}`); };
  // signed values: a minus sign changes what the number means
  abstainedFor(pair('Fictional Steelworks output fell by -3% in the quarter', 'Fictional Steelworks output fell by -5% in the quarter'), 'unreliable-figure:signed');
  abstainedFor(pair('Fictional Steelworks margin moved +0.4 per cent this month', 'Fictional Steelworks margin moved +0.9 per cent this month'), 'unreliable-figure:signed');
  abstainedFor(pair('Fictional Steelworks reports a loss of -£5m this year', 'Fictional Steelworks reports a loss of -£9m this year'), 'unreliable-figure:signed');
  abstainedFor(pair('Fictional Steelworks reports a loss of (£5m) this year', 'Fictional Steelworks reports a loss of (£9m) this year'), 'unreliable-figure:bracketed');
  // a signed figure still COUNTS as a candidate: it cannot leave the other one standing alone
  const lone = pair('Fictional Steelworks plant loses 300 jobs and -40 jobs elsewhere', B);
  assert.equal(lone.flags.length, 0);
  // ranges are not signs
  assert.equal(pair('Fictional Steelworks plant loses 300 to 320 jobs', 'Fictional Steelworks plant loses 400 to 420 jobs').flags.length, 1);
  assert.equal(pair('Fictional Steelworks plant loses 10-12 per cent of jobs', 'Fictional Steelworks plant loses 20-22 per cent of jobs').flags.length, 1);
  // ambiguous dollars
  abstainedFor(pair('Fictional Steelworks wins a $5 million order', 'Fictional Steelworks wins a $9 million order'), 'unreliable-figure:ambiguous-currency');
  abstainedFor(pair('Fictional Steelworks wins a 5 million dollar order', 'Fictional Steelworks wins a 9 million dollars order'), 'unreliable-figure:ambiguous-currency');
  assert.equal(pair('Fictional Steelworks wins a US$5 million order', 'Fictional Steelworks wins a US$9 million order').flags.length, 1, 'a stated US dollar is comparable');
  assert.equal(pair('Fictional Steelworks wins a US$5 million order', 'Fictional Steelworks wins an A$9 million order').flags.length, 0, 'US and Australian dollars are different units');
  // invalid and future timestamps: the item is not read at all
  for (const [name, at, why] of [['not a date', 'sometime last week', 'invalid-timestamp'], ['empty', '', 'invalid-timestamp'], ['number', 12345, 'invalid-timestamp'], ['before 1990', '1970-01-01T00:00:00Z', 'invalid-timestamp'], ['future', new Date(NOW + 3 * 3600_000).toISOString(), 'future-timestamp']]) {
    const r = flag(REG, stateOf(rec('x1', 'alpha', A), { ...rec('x2', 'beta', B), publishedAt: at }));
    assert.equal(r.flags.length, 0, name); assert.deepEqual(r.notReadBy, { [why]: 1 }, name);
  }
  assert.equal(flag(REG, stateOf(rec('x1', 'alpha', A), { ...rec('x2', 'beta', B), publishedAt: new Date(NOW + 60_000).toISOString() })).flags.length, 1, 'within the collector clock skew is accepted');
  // later updates and revised records
  abstainedFor(pair(A, B, {}, { extra: { rev: { first: {}, recent: [], n: 1 } } }), 'revised-after-publication');
  abstainedFor(pair(A, B, { extra: { corr: { seen: new Date(NOW).toISOString() } } }, {}), 'revised-after-publication');
  abstainedFor(pair(A, B, { ago: 60 }, { ago: 60 + 4 * 60 }), 'reports-far-apart-update-possible');
  // two feeds of one publisher are one voice
  const sameOwner = [SRC[0], { ...SRC[1], ownerGroup: SRC[0].ownerGroup }];
  const so = flag({ ...REG, sources: sameOwner }, stateOf(rec('x1', 'alpha', A), rec('x2', 'beta', B)));
  abstainedFor(so, 'same-publisher');
  // different periods
  abstainedFor(pair('Fictional Steelworks plant loses 300 jobs in March', 'Fictional Steelworks plant loses 400 jobs in April'), 'different-period');
});

test('A5-FIX-11 open-ended intervals are written with explicit unbounded flags and survive JSON; a non-finite number is refused', () => {
  const r = pair('Fictional Steelworks plant loses more than 500 jobs', 'Fictional Steelworks plant loses fewer than 100 jobs');
  assert.equal(r.flags.length, 1, JSON.stringify(r.abstained));
  const back = JSON.parse(JSON.stringify(r)), [x, y] = back.flags[0].items;
  assert.deepEqual([x.low, x.high, x.lowUnbounded, x.highUnbounded], [500, null, false, true]);
  assert.deepEqual([y.low, y.high, y.lowUnbounded, y.highUnbounded], [0, 100, false, false]);
  assert.ok(Object.values(back.flags[0].items[0]).every(v => typeof v !== 'number' || Number.isFinite(v)));
  assertJsonSafe(r);
  for (const bad of [{ a: Infinity }, { a: [1, NaN] }, { a: { b: -Infinity } }]) assert.throws(() => assertJsonSafe(bad), OutputRefused);
});

test('A5-FIX-12 no public path, workflow or artifact step can reach the report directory', () => {
  const ignore = readFileSync(join(root, '.gitignore'), 'utf8').split(/\r?\n/);
  assert.ok(ignore.includes('internal-out/'));
  const wf = join(root, '.github/workflows');
  for (const f of readdirSync(wf)) {
    const t = readFileSync(join(wf, f), 'utf8');
    assert.doesNotMatch(t, /internal-out|internal\/figures/, `${f} names the internal tool or its output`);
    for (const m of t.matchAll(/^\s*path:\s*(.+)$/gm)) assert.doesNotMatch(m[1], /^\.?\/?(\*|\.)\s*$|internal|^\.\/?$/, `${f} uploads a broad path: ${m[1]}`);
  }
  const doc = readFileSync(join(root, 'docs/attribution/A5-FIGURE-FLAGS.md'), 'utf8');
  assert.match(doc, /numerical metadata/i); assert.match(doc, /withdraw/i); assert.match(doc, /stale/i);
});
