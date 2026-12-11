// Real Windows filesystem behaviour for the product boundary. These run only on Windows (the isolation-windows workflow, windows-latest);
// on other systems they are skipped and say so. They do NOT rely on simulated path strings: each case creates real directories, junctions,
// links or streams in a temporary directory. A home here is a temporary, fictional, harness-made home: no real Personal home or user data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, linkSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createProductContext, initPersonalHome, personalHomeOf, ContextRefused, REPO_ROOT } from '../src/product/context.mjs';
import { canonicalPath, isInside, hasLinkOnPath, PathRefused } from '../src/product/paths.mjs';
import { admitPublicInput, InputRefused } from '../src/product/intake.mjs';
import { symlinkSkip } from './symlink-support.mjs';

const WIN = process.platform === 'win32';
const opts = { skip: WIN ? false : 'Windows filesystem only (runs in the isolation-windows workflow)' };
const scratch = () => mkdtempSync(join(tmpdir(), 'obs-p1w-'));
const newHome = () => { const home = join(scratch(), 'home'); initPersonalHome(home, { harness: true }); return createProductContext({ product: 'personal', home }); };
const refuses = (fn, Cls, code) => assert.throws(fn, e => e instanceof Cls && (code === undefined || e.code === code), `expected ${Cls.name} ${code ?? ''}`);
const swapCase = p => [...p].map(c => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase())).join('');
const shortName = p => {
  try {
    // The path travels in an environment variable, so no shell quoting can alter it.
    const out = execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command',
      '(New-Object -ComObject Scripting.FileSystemObject).GetFolder($env:OBS_P).ShortPath'], { encoding: 'utf8', env: { ...process.env, OBS_P: p } });
    const line = out.trim().split(/\r?\n/).pop().trim();
    return /^[A-Za-z]:\\[^:"<>|*?]*$/.test(line) ? line : null;   // anything that is not a plain drive path means "no short name available"
  } catch { return null; }
};

test('W1 junctions and symbolic links are real reparse points: refused as a home, on a write path, and in a trusted input', opts, () => {
  const dir = scratch();
  const junction = join(dir, 'to-repo'); symlinkSync(REPO_ROOT, junction, 'junction');
  assert.equal(hasLinkOnPath(junction), true);
  refuses(() => initPersonalHome(junction, {}), ContextRefused, 'home-inside-repository');
  const ctx = newHome();
  symlinkSync(REPO_ROOT, join(ctx.home, 'out'), 'junction');
  refuses(() => ctx.resolveWrite(join(ctx.home, 'out', 'site', 'x.json')), ContextRefused, 'write-inside-repository');
  const elsewhere = scratch(); symlinkSync(elsewhere, join(ctx.home, 'ext'), 'junction');
  refuses(() => ctx.resolveWrite(join(ctx.home, 'ext', 'x.json')), ContextRefused);
  // (a file symbolic link: W1s, which needs the privilege to make one; it is never silently passed)
});

test('W1s a file symbolic link is a real reparse point too', { skip: WIN ? symlinkSkip() : opts.skip }, () => {
  const dir = scratch(), elsewhere = scratch(); writeFileSync(join(elsewhere, 'target.json'), '{}');
  symlinkSync(join(elsewhere, 'target.json'), join(dir, 'filelink.json'), 'file');
  assert.equal(hasLinkOnPath(join(dir, 'filelink.json')), true);
});

test('W2 paths are case-insensitive on Windows: a different spelling of the repository or the home is the same place', opts, () => {
  const ctx = newHome();
  refuses(() => ctx.resolveWrite(join(swapCase(REPO_ROOT), 'site', 'src', 'data', 'snapshot.json')), ContextRefused, 'write-inside-repository');
  assert.equal(isInside(swapCase(join(ctx.home, 'a.json')), ctx.home), true);
  assert.doesNotThrow(() => ctx.resolveWrite(swapCase(join(ctx.home, 'state', 'a.json'))));
  assert.ok(personalHomeOf(swapCase(join(ctx.home, 'deep', 'file.json'))), 'a Public tool finds the home through an upper/lower-cased path');
});

test('W3 extended-length (\\\\?\\) paths name the same place; extended UNC and device forms are refused', opts, () => {
  const ctx = newHome();
  refuses(() => ctx.resolveWrite(`\\\\?\\${REPO_ROOT}\\site\\x.json`), ContextRefused, 'write-inside-repository');
  assert.doesNotThrow(() => ctx.resolveWrite(`\\\\?\\${ctx.home}\\state\\a.json`));
  refuses(() => canonicalPath('\\\\?\\UNC\\localhost\\C$\\Windows'), PathRefused, 'unc-path');
  refuses(() => canonicalPath('\\\\.\\C:\\Windows'), PathRefused, 'device-path');
  refuses(() => canonicalPath('\\\\.\\pipe\\obs'), PathRefused, 'device-path');
  refuses(() => ctx.resolveWrite('\\\\.\\C:\\Windows\\x'), ContextRefused, 'device-path');
});

test('W4 UNC shares are refused, as a home and as a write target', opts, () => {
  const ctx = newHome();
  refuses(() => canonicalPath('\\\\localhost\\C$\\Users'), PathRefused, 'unc-path');
  refuses(() => initPersonalHome('\\\\localhost\\C$\\obs-home', {}), ContextRefused, 'unc-path');
  refuses(() => ctx.resolveWrite('\\\\localhost\\C$\\Users\\x.json'), ContextRefused, 'unc-path');
});

test('W5 alternate data streams are refused (an NTFS stream is not a separate file the guards could see)', opts, () => {
  const ctx = newHome();
  const f = join(ctx.home, 'notes.txt'); writeFileSync(f, 'x'); writeFileSync(`${f}:hidden`, 'secret');
  refuses(() => ctx.resolveWrite(`${f}:hidden`), ContextRefused, 'alternate-data-stream');
  refuses(() => ctx.resolveWrite(`${join(REPO_ROOT, 'package.json')}::$DATA`), ContextRefused);
  refuses(() => canonicalPath(`${REPO_ROOT}\\package.json:stream`), PathRefused, 'alternate-data-stream');
});

test('W6 traversal and mixed separators are resolved before they are judged', opts, () => {
  const ctx = newHome();
  refuses(() => ctx.resolveWrite(join(ctx.home, 'sub', '..', '..', 'elsewhere.json')), ContextRefused, 'write-outside-home');
  refuses(() => ctx.resolveWrite(`${ctx.home}/../../${basename(REPO_ROOT)}/x.json`), ContextRefused);
  refuses(() => ctx.resolveWrite(`${REPO_ROOT.replaceAll('\\', '/')}/site/x.json`), ContextRefused, 'write-inside-repository');
  assert.doesNotThrow(() => ctx.resolveWrite(`${ctx.home.replaceAll('\\', '/')}/state/a.json`));
});

test('W7 hard links: an existing output file with other links is not written through', opts, () => {
  const ctx = newHome();
  const a = join(ctx.home, 'state.json'), b = join(ctx.home, 'alias.json');
  writeFileSync(a, '{}'); linkSync(a, b);
  refuses(() => ctx.resolveWrite(a), ContextRefused, 'hard-linked-file');
  refuses(() => ctx.resolveWrite(b), ContextRefused, 'hard-linked-file');
});

test('W8 short (8.3) names resolve to the long path before they are compared', opts, () => {
  const dir = join(scratch(), 'a-directory-with-a-long-name'); mkdirSync(dir);
  const short = shortName(dir);
  if (!short || short.toLowerCase() === dir.toLowerCase()) return;   // short names are disabled on this volume: nothing to show
  assert.equal(canonicalPath(short).toLowerCase(), canonicalPath(dir).toLowerCase());
  const repoShort = shortName(REPO_ROOT);
  if (repoShort && repoShort.toLowerCase() !== REPO_ROOT.toLowerCase()) refuses(() => newHome().resolveWrite(join(repoShort, 'x.json')), ContextRefused, 'write-inside-repository');
});

test('W9 a marker that is a real link, or a home that is a junction, is not a Personal home', opts, () => {
  const dir = scratch(); const real = join(dir, 'real-home'); initPersonalHome(real, { harness: true });
  const viaJunction = join(dir, 'via-junction'); symlinkSync(real, viaJunction, 'junction');
  refuses(() => createProductContext({ product: 'personal', home: viaJunction }), ContextRefused, 'home-path-has-a-link');
});

test('W10 trusted-input redirection: a junction in place of a directory above an allow-listed input is refused', opts, () => {
  const fake = scratch(); mkdirSync(join(fake, 'config'));
  writeFileSync(join(fake, 'config/public-input-manifest.json'), JSON.stringify({ version: 2, routes: ['fixture'], inputs: [{ path: 'fixtures/sub/inner.json', route: 'fixture', kind: 'fixture-state' }] }));
  const outside = scratch(); writeFileSync(join(outside, 'inner.json'), '{"version":1}');
  symlinkSync(outside, join(fake, 'fixtures'), 'junction');
  const ctx = createProductContext({ product: 'public', repoRoot: fake });
  mkdirSync(join(outside, 'sub')); writeFileSync(join(outside, 'sub', 'inner.json'), '{"version":1}');
  refuses(() => admitPublicInput(ctx, { route: 'fixture', kind: 'fixture-state', path: join(fake, 'fixtures', 'sub', 'inner.json') }), InputRefused, 'input-redirected-by-a-link');
});

test('W-skip records why these tests are skipped off Windows', { skip: WIN ? 'running on Windows' : false }, () => {
  assert.notEqual(process.platform, 'win32');
  assert.ok(existsSync(REPO_ROOT));
});
