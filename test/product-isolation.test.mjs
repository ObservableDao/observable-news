// P1: product context and isolation. Every fixture here is fictional and every Personal home is a temporary directory made by the test;
// no real home, real configuration or real collection is used (and the tooling refuses them in CI). The adversarial cases cover
// forged provenance, a same-named publisher in both products, relabelled Personal data, links and traversal, and the worktree.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, symlinkSync, linkSync, rmSync, existsSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join, resolve, relative } from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { collect, emptyState } from '../src/ingest/collect.mjs';
import { buildSiteSnapshot } from '../src/site/snapshot.mjs';
import { validateSnapshot } from '../src/site/validate.mjs';
import { fixtureSnapshot } from '../scripts/build-site-data.mjs';
import { acceptBundle } from '../src/bundle/accept.mjs';
import * as P from '../src/ingest/item-policy.mjs';
import * as R from '../src/ingest/revisions.mjs';
import * as W from '../fixtures/site/world.mjs';
import { createProductContext, initPersonalHome, personalHomeOf, ContextRefused, HOME_MARKER, REPO_ROOT, suggestedPersonalHome } from '../src/product/context.mjs';
import { PathRefused, canonicalPath, compareKey, isInside, refuseUnsafeForm, syncedLocation, hasLinkOnPath } from '../src/product/paths.mjs';
import { requireProduct, requireStamp, StampRefused } from '../src/product/stamp.mjs';
import { admitPublicInput, admitPublicRegister, loadManifest, loadPublicJson, loadPublicModule, verifyDeskBundle, refusePersonalPath, InputRefused } from '../src/product/intake.mjs';
import { isTrustedState, isTrustedRegister } from '../src/product/collected.mjs';
import { buildPublicSnapshot } from '../src/product/public-build.mjs';
import { sealSnapshot, snapshotBoundaryProblems, assertSnapshotBoundary, SEALS } from '../site/src/lib/boundary.mjs';
import { prepareBuildWorkspace, trackedSiteFiles } from '../src/product/workspace.mjs';
import { makeKey, signedBundle, validContent, NOW as BNOW } from './helpers.mjs';
import { symlinkSkip } from './symlink-support.mjs';

const NOW = Date.parse('2026-11-25T14:36:00Z');
const CANARY = `OBS-CANARY-${'PERSONAL'}-${randomBytes(8).toString('hex')}`;   // built in pieces so no tracked file contains it
const scratch = () => mkdtempSync(join(tmpdir(), 'obs-p1-'));
const newHome = (dir = scratch()) => { const home = join(dir, 'home'); initPersonalHome(home, { harness: true }); return home; };
const personal = home => createProductContext({ product: 'personal', home });
const pub = () => createProductContext({ product: 'public' });
const throwsCode = (fn, Cls, code) => assert.throws(fn, e => e instanceof Cls && (code === undefined || e.code === code || e.code?.startsWith(code)), `expected ${Cls.name} ${code}`);
const git = args => spawnSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8' }).stdout;

const rss = items => `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>${items.map(i => `<item><title>${i.t}</title><link>${i.l}</link><pubDate>${new Date(NOW - 3600e3).toUTCString()}</pubDate></item>`).join('')}</channel></rss>`;
const feed = body => async () => ({ status: 200, body: Buffer.from(body) });
// A fictional publisher that exists, with the same id, in BOTH products' registers (different content and its own rights per product).
const sameSource = () => W.makeSource('gazette', 'Canary Gazette', { type: 'independent-news', label: 'Fictional', sections: ['uk'] });
const run = (stamp, state, body) => collect({ register: { sources: [sameSource()] }, state, fetchSource: feed(body), now: NOW, itemPolicy: P.NO_ITEM_POLICY, signals: R.NO_SIGNAL_MAPPINGS, stamp });

// ---- paths -------------------------------------------------------------------------------------------------------------------------
test('P1-1 unsafe path forms are refused: NUL, device paths, shares, alternate data streams; the extended local form is accepted', () => {
  for (const bad of ['', 'a\0b']) throwsCode(() => refuseUnsafeForm(bad, 'linux'), PathRefused);
  for (const bad of ['\\\\.\\C:\\x', '\\\\server\\share\\x', '\\\\?\\UNC\\server\\share\\x', 'C:\\home\\file.txt:stream']) throwsCode(() => refuseUnsafeForm(bad, 'win32'), PathRefused);
  assert.doesNotThrow(() => refuseUnsafeForm('\\\\?\\C:\\Users\\x\\home', 'win32'));
  assert.doesNotThrow(() => refuseUnsafeForm('C:\\Users\\x\\home', 'win32'));
});

test('P1-2 Windows comparisons ignore case, separators and the extended prefix; a sibling that shares a prefix is not inside', () => {
  const repo = 'C:\\Dev\\observable-news';
  assert.equal(isInside('c:\\dev\\OBSERVABLE-NEWS\\site\\x.json', repo, 'win32'), true);
  assert.equal(isInside('\\\\?\\C:\\Dev\\observable-news\\site', repo, 'win32'), true);
  assert.equal(isInside('C:/Dev/observable-news/site', repo, 'win32'), true);
  assert.equal(isInside('C:\\Dev\\observable-news-personal\\x', repo, 'win32'), false);
  assert.equal(isInside('C:\\Dev\\observable-news\\..\\other', repo, 'win32'), false);
  assert.equal(compareKey('C:\\Dev\\Home\\', 'win32'), compareKey('c:\\dev\\home', 'win32'));
});

test('P1-3 synced folders are recognised by whole path component; an ordinary location is not', () => {
  assert.equal(syncedLocation('C:\\Users\\x\\OneDrive\\Observable', 'win32'), 'onedrive');
  assert.equal(syncedLocation('C:\\Users\\x\\OneDrive - Contoso\\a', 'win32'), 'onedrive - contoso');
  assert.equal(syncedLocation('C:\\Users\\x\\Documents\\a', 'win32'), 'documents');
  assert.equal(syncedLocation('C:\\Users\\x\\Desktop', 'win32'), 'desktop');
  assert.equal(syncedLocation('/home/x/Dropbox/a', 'linux'), 'dropbox');
  assert.equal(syncedLocation('C:\\Users\\x\\AppData\\Local\\Observable\\personal', 'win32'), null);
  assert.equal(syncedLocation('/home/x/.local/share/observable/personal', 'linux'), null);
  assert.match(suggestedPersonalHome({ env: { LOCALAPPDATA: 'C:\\Users\\x\\AppData\\Local' }, platform: 'win32' }), /AppData\\Local\\Observable\\personal$/);
});

// ---- context -----------------------------------------------------------------------------------------------------------------------
test('P1-4 contexts: Public has no home; Personal needs an explicit, initialised, unlinked home outside the repository and synced folders', () => {
  const p = pub(); assert.equal(p.home, null); assert.deepEqual(p.stamp(), { product: 'public' });
  throwsCode(() => createProductContext({ product: 'public', home: scratch() }), ContextRefused, 'public-has-no-home');
  throwsCode(() => createProductContext({ product: 'work' }), ContextRefused, 'unknown-product');
  throwsCode(() => createProductContext({ product: 'personal' }), ContextRefused, 'home-required');
  throwsCode(() => createProductContext({ product: 'personal', home: join(scratch(), 'never-initialised') }), ContextRefused, 'home-not-initialised');
  const ctx = personal(newHome());
  assert.equal(ctx.stamp().product, 'personal'); assert.match(ctx.homeId, /^[0-9a-f]{24}$/);
  // Initialising twice, inside the repository, containing the repository, or in a synced folder is refused.
  const dir = scratch(); const home = join(dir, 'home'); initPersonalHome(home, { harness: true });
  throwsCode(() => initPersonalHome(home, { harness: true }), ContextRefused, 'home-already-initialised');
  throwsCode(() => initPersonalHome(join(REPO_ROOT, 'internal-out', 'h'), {}), ContextRefused, 'home-inside-repository');
  throwsCode(() => initPersonalHome(resolve(REPO_ROOT, '..'), {}), ContextRefused, 'home-contains-repository');
  throwsCode(() => initPersonalHome(join(scratch(), 'OneDrive', 'obs'), {}), ContextRefused, 'home-in-synced-folder');
  throwsCode(() => initPersonalHome(join(homedir(), '.obs-p1-not-a-temporary-home'), { harness: true }), ContextRefused, 'harness-home-not-temporary');
});

test('P1-5 a home that is a link into the repository, or has a link on its path, is refused', () => {
  const dir = scratch(); const link = join(dir, 'home');
  symlinkSync(REPO_ROOT, link, 'junction');                                   // junction on Windows, symbolic link elsewhere
  assert.equal(hasLinkOnPath(link), true);
  throwsCode(() => initPersonalHome(link, {}), ContextRefused, 'home-inside-repository');
  throwsCode(() => createProductContext({ product: 'personal', home: link }), ContextRefused);
  const real = join(scratch(), 'real'); mkdirSync(real);
  const viaLink = join(scratch(), 'via'); symlinkSync(real, viaLink, 'junction');
  throwsCode(() => initPersonalHome(join(viaLink, 'home'), {}), ContextRefused, 'home-path-has-a-link');
});

test('P1-6 a Personal tool refuses to write inside the repository: directly, through .., a link, or outside its home', () => {
  const home = newHome(); const ctx = personal(home);
  assert.doesNotThrow(() => ctx.resolveWrite(join(home, 'state', 'x.json')));
  throwsCode(() => ctx.resolveWrite(join(REPO_ROOT, 'site', 'src', 'data', 'snapshot.json')), ContextRefused, 'write-inside-repository');
  throwsCode(() => ctx.resolveWrite(join(home, relative(home, join(REPO_ROOT, 'x.json')))), ContextRefused);
  throwsCode(() => ctx.resolveWrite(join(home, 'sub', '..', '..', 'elsewhere.json')), ContextRefused, 'write-outside-home');
  throwsCode(() => ctx.resolveWrite(join(tmpdir(), 'not-the-home.json')), ContextRefused, 'write-outside-home');
  // A link inside the home that points into the repository is followed on the real path and refused.
  symlinkSync(REPO_ROOT, join(home, 'out'), 'junction');
  throwsCode(() => ctx.resolveWrite(join(home, 'out', 'site', 'x.json')), ContextRefused, 'write-inside-repository');
  // A link inside the home that points elsewhere outside the repository is refused as leaving the home.
  const other = scratch(); symlinkSync(other, join(home, 'ext'), 'junction');
  throwsCode(() => ctx.resolveWrite(join(home, 'ext', 'x.json')), ContextRefused);
  // Reads are confined to the home as well.
  throwsCode(() => ctx.resolveRead(join(REPO_ROOT, 'package.json')), ContextRefused, 'read-outside-home');
});

test('P1-7 CI opens only a home the test harness made in a temporary directory; real homes and the default location are refused', () => {
  const ci = { CI: 'true' };
  assert.doesNotThrow(() => createProductContext({ product: 'personal', home: newHome(), env: ci }));
  const dir = scratch(); const home = join(dir, 'real'); initPersonalHome(home, { harness: false });   // a home that did not come from the harness
  throwsCode(() => createProductContext({ product: 'personal', home, env: ci }), ContextRefused, 'real-home-in-ci');
  assert.doesNotThrow(() => createProductContext({ product: 'personal', home, env: { CI: '' } }), 'outside CI a normally initialised home opens');
});

// ---- stamps and state --------------------------------------------------------------------------------------------------------------
test('P1-8 stamps: each loader requires the stamp of its own product; Personal also its home; unstamped is refused, except Public legacy state', async () => {
  const a = personal(newHome()), b = personal(newHome());
  const ps = emptyState(a.stamp()), pubState = emptyState();
  assert.equal(pubState.product, 'public');
  throwsCode(() => requireProduct(pubState, a), StampRefused, 'wrong-product');
  throwsCode(() => requireProduct(ps, pub()), StampRefused, 'wrong-product');
  throwsCode(() => requireProduct(ps, b), StampRefused, 'wrong-home');
  throwsCode(() => requireProduct({ items: {} }, a), StampRefused, 'unstamped');
  throwsCode(() => requireStamp({ items: {} }, { product: 'personal', homeId: a.homeId }, 'x', { legacyPublic: true }), StampRefused, 'unstamped');   // Personal has no legacy
  assert.doesNotThrow(() => requireStamp({ items: {} }, { product: 'public' }, 'x', { legacyPublic: true }));
  throwsCode(() => requireStamp({ product: 'public', homeId: 'h' }, { product: 'public' }, 'x'), StampRefused, 'unexpected-home');
  // The collector and the snapshot builder apply it.
  await assert.rejects(() => run({ product: 'public' }, ps, rss([])), e => e instanceof StampRefused);
  await assert.rejects(() => run(a.stamp(), pubState, rss([])), e => e instanceof StampRefused);
  await assert.rejects(() => run(a.stamp(), emptyState(b.stamp()), rss([])), e => e instanceof StampRefused);
  // State written before P1 has no stamp. It is refused when it arrives by any untrusted route; it is read only after the intake loaded it.
  const legacy = { version: 1, nextGroupId: 1, items: {}, groups: {}, sources: {}, quarantine: {} };
  await assert.rejects(() => run({ product: 'public' }, legacy, rss([])), e => e instanceof StampRefused && e.code === 'unstamped');
  const fake = fakeRepo([{ path: 'fixtures/legacy-state.json', route: 'fixture', kind: 'fixture-state' }], { 'fixtures/legacy-state.json': JSON.stringify(legacy) });
  const loaded = loadPublicJson(fake.ctx, { path: join(fake.dir, 'fixtures/legacy-state.json'), kind: 'fixture-state', route: 'fixture' });
  assert.equal(isTrustedState(loaded, 'public'), true);
  assert.ok((await run({ product: 'public' }, loaded, rss([]))).state, 'genuine pre-P1 Public state is still read, within the trusted route');
});

test('P1-9 snapshots are stamped, and the validator refuses an unstamped or inconsistent stamp', async () => {
  const snap = await fixtureSnapshot();
  assert.equal(snap.product, 'public'); assert.equal(snap.homeId, undefined);
  assert.deepEqual(validateSnapshot(snap), []);
  const bad = o => validateSnapshot({ ...snap, ...o }).join('|');
  assert.match(bad({ product: undefined }), /not stamped/);
  assert.match(bad({ product: 'work' }), /not stamped/);
  assert.match(bad({ homeId: 'h' }), /public snapshot names a home/);
  assert.match(bad({ product: 'personal' }), /personal snapshot names no home/);
  assert.deepEqual(validateSnapshot({ ...snap, product: 'personal', homeId: 'a'.repeat(24) }), []);
});

// ---- public intake: forged provenance ----------------------------------------------------------------------------------------------
// A throwaway repository root with its own manifest, for the allow-list and redirection cases.
function fakeRepo(inputs, files = {}) {
  const dir = scratch(); mkdirSync(join(dir, 'config'), { recursive: true });
  writeFileSync(join(dir, 'config/public-input-manifest.json'), JSON.stringify({ version: 2, routes: ['collector', 'desk-bundle', 'fixture', 'config'], inputs }));
  for (const [f, text] of Object.entries(files)) { mkdirSync(join(dir, f, '..'), { recursive: true }); writeFileSync(join(dir, f), text); }
  return { dir, ctx: createProductContext({ product: 'public', repoRoot: dir }) };
}
const taxonomy = () => loadPublicJson(pub(), { path: join(REPO_ROOT, 'config/taxonomy.json'), kind: 'taxonomy' });
const library = () => loadPublicJson(pub(), { path: join(REPO_ROOT, 'fixtures/site/library.json'), kind: 'fixture-library', route: 'fixture' });
const worldModule = () => loadPublicModule(pub(), { path: join(REPO_ROOT, 'fixtures/site/world.mjs'), kind: 'fixture-world' });
const buildArgs = (register, state) => ({ register, state, taxonomy: taxonomy(), library: library(), now: NOW, synthetic: true, itemPolicy: P.NO_ITEM_POLICY, signals: R.NO_SIGNAL_MAPPINGS });

test('P1-10 the manifest is an explicit allow-list of named files; directory roots, patterns, traversal and absolute paths are refused', () => {
  const m = loadManifest(); assert.deepEqual(m.routes, ['collector', 'desk-bundle', 'fixture', 'config']);
  assert.ok(m.inputs.length > 0 && m.inputs.every(r => !r.path.startsWith('/') && !r.path.includes('..') && !/[*?]/.test(r.path) && /\.(json|mjs)$/.test(r.path)), 'every input is one named file');
  const bad = o => { const f = scratch(); mkdirSync(join(f, 'config')); writeFileSync(join(f, 'config/public-input-manifest.json'), JSON.stringify(o)); return () => loadManifest(f); };
  const inp = x => ({ version: 2, routes: ['fixture'], inputs: [{ route: 'fixture', kind: 'k', ...x }] });
  throwsCode(bad(inp({ path: '../elsewhere.json' })), InputRefused, 'manifest-input-not-an-explicit');
  throwsCode(bad(inp({ path: '/abs.json' })), InputRefused, 'manifest-input-not-an-explicit');
  throwsCode(bad(inp({ path: 'fixtures/*.json' })), InputRefused, 'manifest-input-not-an-explicit');
  throwsCode(bad(inp({ path: 'fixtures/a.json', route: 'collector' })), InputRefused, 'manifest-input-route');
  throwsCode(bad({ version: 2, routes: ['import-from-personal'], inputs: [] }), InputRefused, 'manifest-unknown-route');
  throwsCode(bad({ version: 1, routes: [], roots: [] }), InputRefused, 'manifest-malformed');
});

test('P1-11 FORGED PROVENANCE: a Personal item relabelled "public" that names a registered Public publisher is refused on every route', async () => {
  const ctx = pub();
  const home = newHome(); const pctx = personal(home);
  const personalRun = await run(pctx.stamp(), emptyState(pctx.stamp()), rss([{ t: `${CANARY} Personal gazette headline`, l: 'https://gazette.example/personal-1' }]));
  writeFileSync(join(home, 'state.json'), JSON.stringify(personalRun.state));
  const forged = JSON.parse(readFileSync(join(home, 'state.json'), 'utf8')); forged.product = 'public'; delete forged.homeId;
  assert.deepEqual(Object.values(forged.items).map(i => i.sourceId), ['gazette']);
  assert.doesNotThrow(() => requireStamp(forged, { product: 'public' }), 'the stamp alone is satisfied, which is why it proves nothing');
  throwsCode(() => admitPublicInput(ctx, { route: 'collector', artefact: forged }), InputRefused, 'not-trusted-public-state');
  throwsCode(() => admitPublicInput(ctx, { route: 'collector', artefact: personalRun.state }), InputRefused, 'not-trusted-public-state');
  for (const route of ['fixture', 'config']) {
    throwsCode(() => admitPublicInput(ctx, { route, kind: 'fixture-state', path: join(home, 'state.json'), artefact: forged }), InputRefused, 'under-a-personal-home');
    throwsCode(() => loadPublicJson(ctx, { route, kind: 'fixture-state', path: join(home, 'state.json') }), InputRefused, 'under-a-personal-home');
  }
  const elsewhere = join(scratch(), 'state.json'); writeFileSync(elsewhere, JSON.stringify(forged));
  throwsCode(() => admitPublicInput(ctx, { route: 'fixture', kind: 'fixture-state', path: elsewhere, artefact: forged }), InputRefused, 'not-an-allow-listed-input');
  throwsCode(() => loadPublicJson(ctx, { route: 'config', kind: 'register', path: elsewhere }), InputRefused, 'not-an-allow-listed-input');
  throwsCode(() => admitPublicInput(ctx, { route: 'config', kind: 'fixture-state', path: join(REPO_ROOT, 'config/sources.json') }), InputRefused, 'not-an-allow-listed-input');
  throwsCode(() => admitPublicInput(ctx, { route: 'personal-import', artefact: forged }), InputRefused, 'unknown-route');
  throwsCode(() => admitPublicInput(pctx, { route: 'collector', artefact: forged }), InputRefused, 'not-a-public-context');
  // Controls: genuinely produced Public state, and allow-listed files, are admitted.
  const own = (await collect({ register: (await worldModule()).register, state: emptyState(), fetchSource: feed(rss([])), now: NOW, itemPolicy: P.NO_ITEM_POLICY, signals: R.NO_SIGNAL_MAPPINGS })).state;
  assert.equal(admitPublicInput(ctx, { route: 'collector', artefact: own }).ok, true);
  assert.equal(admitPublicInput(ctx, { route: 'config', kind: 'register', path: join(REPO_ROOT, 'config/sources.json') }).ok, true);
  assert.equal(admitPublicInput(ctx, { route: 'fixture', kind: 'fixture-world', path: join(REPO_ROOT, 'fixtures/site/world.mjs') }).ok, true);
});

test('P1-12 a link or junction cannot redirect an allow-listed input, or a directory above it; an object must derive from its file', () => {
  const { dir, ctx } = fakeRepo([{ path: 'fixtures/state.json', route: 'fixture', kind: 'fixture-state' }, { path: 'fixtures/sub/inner.json', route: 'fixture', kind: 'fixture-state' }], { 'fixtures/state.json': '{"version":1}' });
  const at = f => ({ route: 'fixture', kind: 'fixture-state', path: join(dir, f) });
  assert.equal(admitPublicInput(ctx, at('fixtures/state.json')).ok, true);
  // (The listed file replaced by a symbolic link to a file elsewhere: P1-12s, which needs the privilege to make one on Windows.)
  // A directory above the listed file replaced by a junction to a directory elsewhere.
  const otherDir = scratch(); writeFileSync(join(otherDir, 'inner.json'), '{"version":1}');
  symlinkSync(otherDir, join(dir, 'fixtures/sub'), 'junction');
  throwsCode(() => admitPublicInput(ctx, at('fixtures/sub/inner.json')), InputRefused, 'input-redirected-by-a-link');
  // An in-memory object offered with an allow-listed path must be that file's content.
  const real = join(REPO_ROOT, 'config/sources.json'), parsed = JSON.parse(readFileSync(real, 'utf8'));
  assert.equal(admitPublicInput(pub(), { route: 'config', kind: 'register', path: real, artefact: parsed }).ok, true);
  throwsCode(() => admitPublicInput(pub(), { route: 'config', kind: 'register', path: real, artefact: { sources: [] } }), InputRefused, 'object-not-from-input');
  throwsCode(() => admitPublicInput(pub(), { route: 'config', kind: 'register', path: real, artefact: { ...parsed, product: 'personal', homeId: 'h' } }), InputRefused, 'object-not-from-input');
  assert.equal(isTrustedRegister(loadPublicJson(pub(), { path: real, kind: 'register' })), true);
  assert.equal(isTrustedRegister(parsed), false, 'an object that merely equals the register is not trusted; only the loaded one is');
});

test('P1-12s a symbolic link in place of an allow-listed input file is refused', { skip: symlinkSkip() }, () => {
  const { dir, ctx } = fakeRepo([{ path: 'fixtures/state.json', route: 'fixture', kind: 'fixture-state' }], { 'fixtures/state.json': '{"version":1}' });
  const outside = join(scratch(), 'personal-state.json'); writeFileSync(outside, '{"version":1}');
  const at = f => ({ route: 'fixture', kind: 'fixture-state', path: join(dir, f) });
  assert.equal(admitPublicInput(ctx, at('fixtures/state.json')).ok, true);
  rmSync(join(dir, 'fixtures/state.json')); symlinkSync(outside, join(dir, 'fixtures/state.json'));
  throwsCode(() => admitPublicInput(ctx, at('fixtures/state.json')), InputRefused, 'input-redirected-by-a-link');
});

test('P1-13 DESK BUNDLE: only a result that acceptBundle produced, for these exact bytes, admits; a plain {ok:true} or a mismatched payload does not', () => {
  const ctx = pub(); const desk = makeKey('desk-2026-11'); const HEAD = { sequence: 5, checkpointSha256: 'c'.repeat(64) };
  const opts = { sequence: 6, basedOn: HEAD }, expected = { sequence: 6, basedOn: HEAD };
  const input = b => ({ ...b, trustStore: [desk.entry], expected, now: BNOW });
  const good = verifyDeskBundle(ctx, input(signedBundle(validContent(), desk, opts)));
  assert.equal(good.ok, true); assert.ok(good.token);
  assert.equal(admitPublicInput(ctx, { route: 'desk-bundle', bundleToken: good.token, bundleBytes: signedBundle(validContent(), desk, opts).bundleBytes }).ok, true, 'same bytes');
  // A genuine verification paired with a different payload.
  const other = validContent(); other.corrections.push({ id: 'x', targetId: 'y', kind: 'correction', text: 'other payload', correctedAt: '2026-11-28T08:00:00Z' });
  throwsCode(() => admitPublicInput(ctx, { route: 'desk-bundle', bundleToken: good.token, bundleBytes: signedBundle(other, desk, opts).bundleBytes }), InputRefused, 'bundle-not-verified');
  // Forged success results: a plain object, the old shape, a copy of the real token, nothing.
  const bytes = signedBundle(validContent(), desk, opts).bundleBytes;
  for (const t of [{ ok: true }, { ok: true, sequence: 6 }, { ...good.token }, Object.freeze({}), undefined, null, 'ok']) throwsCode(() => admitPublicInput(ctx, { route: 'desk-bundle', bundleToken: t, bundleBytes: bytes }), InputRefused, 'bundle-not-verified');
  throwsCode(() => admitPublicInput(ctx, { route: 'desk-bundle', bundleResult: { ok: true }, bundleBytes: bytes }), InputRefused, 'bundle-not-verified');
  // A bundle that fails verification yields no token at all.
  const bad = verifyDeskBundle(ctx, input(signedBundle(validContent(), makeKey('attacker'), opts)));
  assert.equal(bad.ok, false); assert.equal(bad.token, undefined);
  assert.throws(() => verifyDeskBundle(personal(newHome()), input(signedBundle(validContent(), desk, opts))), InputRefused);
});

test('P1-14 COLLECTOR TRUST: trust comes from trusted input, never from a label. Five contamination routes, all refused at the Public snapshot path', async () => {
  const ctx = pub(); const W = await worldModule();
  const pctx = personal(newHome());
  const sid = W.register.sources[0].id;
  const body = txt => rss([{ t: txt, l: `https://${sid}.example/${Math.random().toString(36).slice(2)}` }]);
  const runW = (state, register = W.register, stamp = { product: 'public' }) => collect({ register, state, fetchSource: feed(body(`${CANARY} Personal story`)), now: NOW, itemPolicy: P.NO_ITEM_POLICY, signals: R.NO_SIGNAL_MAPPINGS, stamp });
  const refuses = async (state, register = W.register, code = 'not-trusted-public-state') => throwsCode(() => buildPublicSnapshot(ctx, buildArgs(register, state)), InputRefused, code);
  // Control: Public state from a fresh emptyState() and the trusted register is admitted and builds.
  const control = (await runW(emptyState())).state;
  assert.equal(isTrustedState(control, 'public'), true);
  assert.ok(buildPublicSnapshot(ctx, buildArgs(W.register, control)).product === 'public');
  // 1 and 2. Personal state relabelled Public (from a publisher present in both products), then passed through collect().
  const personalState = (await runW(emptyState(pctx.stamp()), W.register, pctx.stamp())).state;
  const relabelled = JSON.parse(JSON.stringify(personalState)); relabelled.product = 'public'; delete relabelled.homeId;
  const relabelledOut = (await runW(relabelled)).state;
  assert.equal(isTrustedState(relabelledOut, 'public'), false, 'collect() did not confer trust on a caller-supplied label');
  await refuses(relabelledOut);
  await refuses(relabelled);
  // 3. A Personal register supplied to a purported Public collection (and a trusted emptyState): output untrusted; register refused.
  const personalRegister = JSON.parse(JSON.stringify(W.register));
  const viaPersonalRegister = (await runW(emptyState(), personalRegister)).state;
  assert.equal(isTrustedState(viaPersonalRegister, 'public'), false);
  await refuses(viaPersonalRegister, W.register);
  await refuses(control, personalRegister, 'register-not-from-trusted-input');
  // 4. Personal state with its product metadata removed to resemble legacy Public state: refused by collect() itself, and at the path.
  const stripped = JSON.parse(JSON.stringify(personalState)); delete stripped.product; delete stripped.homeId;
  await assert.rejects(() => runW(stripped), e => e instanceof StampRefused && e.code === 'unstamped');
  await refuses(stripped);
  // 5. Personal-derived records inserted into previously trusted mutable state, before collect() and after it.
  const trusted = (await runW(emptyState())).state;
  const [pid, prec] = Object.entries(personalState.items)[0];
  trusted.items[pid] = { ...prec };
  assert.equal(isTrustedState(trusted, 'public'), false, 'the digest notices a record added after trust was conferred');
  await refuses(trusted);
  const again = (await runW(trusted)).state;
  assert.equal(isTrustedState(again, 'public'), false, 'collect() does not re-trust state it was handed after tampering');
  await refuses(again);
  const trusted2 = (await runW(emptyState())).state, rec2 = Object.values(trusted2.items)[0];
  rec2.title = `${CANARY} edited`;
  await refuses(trusted2);
  // The Personal side: Personal state is trusted only for Personal, from its own trusted emptyState().
  assert.equal(isTrustedState(personalState, 'personal'), true); assert.equal(isTrustedState(personalState, 'public'), false);
});

// ---- the Public build and tools are unaffected by Personal -------------------------------------------------------------------------
test('P1-15 the Public snapshot is identical with a populated Personal home present, with the home variable set, and after it is removed', async () => {
  const before = JSON.stringify(await fixtureSnapshot());
  const dir = scratch(); const home = newHome(dir); const ctx = personal(home);
  writeFileSync(join(home, 'preferences.json'), JSON.stringify({ ...ctx.stamp(), topics: [CANARY] }));
  const saved = process.env.OBSERVABLE_PERSONAL_HOME; process.env.OBSERVABLE_PERSONAL_HOME = home;
  let during; try { during = JSON.stringify(await fixtureSnapshot()); } finally { if (saved === undefined) delete process.env.OBSERVABLE_PERSONAL_HOME; else process.env.OBSERVABLE_PERSONAL_HOME = saved; }
  rmSync(dir, { recursive: true, force: true });
  const after = JSON.stringify(await fixtureSnapshot());
  assert.equal(during, before); assert.equal(after, before);
  assert.ok(!before.includes(CANARY) && !before.includes('"personal"') && !before.includes(ctx.homeId));
});

const readinessOf = (extraEnv = {}, args = []) => spawnSync(process.execPath, ['scripts/source-readiness.mjs', '--json', '--as-of', '2026-12-02', ...args], { cwd: REPO_ROOT, encoding: 'utf8', env: { ...process.env, ...extraEnv } });

test('P1-16 a Personal register cannot widen a Public right: the Public readiness report is the same with a populated home, and Public tools refuse paths under a home', () => {
  const base = readinessOf(); assert.equal(base.status, 0);
  const home = newHome(); const ctx = personal(home);
  // A Personal register that grants everything, for a publisher the Public register holds back.
  const reg = JSON.parse(readFileSync(join(REPO_ROOT, 'config/sources.json'), 'utf8'));
  for (const s of reg.sources) for (const r of Object.values(s.rights)) { r.status = 'confirmed'; }
  writeFileSync(join(home, 'sources.json'), JSON.stringify({ ...reg, ...ctx.stamp() }));
  const withHome = readinessOf({ OBSERVABLE_PERSONAL_HOME: home });
  assert.equal(withHome.status, 0); assert.equal(withHome.stdout, base.stdout);
  const refused = readinessOf({}, [join(home, 'sources.json')]);
  assert.notEqual(refused.status, 0); assert.match(refused.stderr + refused.stdout, /under-a-personal-home|refused/);
  throwsCode(() => refusePersonalPath(join(home, 'anything.json')), InputRefused, 'under-a-personal-home');
  assert.ok(personalHomeOf(join(home, 'deep', 'er', 'file.json')), 'found by the marker, with no variable');
  assert.equal(personalHomeOf(join(REPO_ROOT, 'config/sources.json')), null);
  assert.equal(existsSync(join(home, HOME_MARKER)), true);
});

test('P1-17 nothing tracked in the repository names a Personal home, its marker or a canary; workflows, scripts and site files never mention one', () => {
  const tracked = git(['ls-files', '-z', '--cached', '--others', '--exclude-standard']).split('\0').filter(Boolean);
  const canary = /OBS-CANARY-PERSONAL-[0-9a-f]{16}/;
  const mention = /OBSERVABLE_PERSONAL_HOME|\.observable-personal-home|Observable[\\/]+personal\b|LOCALAPPDATA/;
  const publicSurface = f => /^(\.github|proposed-workflows|site|scripts)\//.test(f);
  for (const f of tracked) {
    if (/\.(webp|png|jpe?g|woff2?|ico)$/.test(f) || f === 'package-lock.json' || f.endsWith('/package-lock.json')) continue;
    let text; try { text = readFileSync(join(REPO_ROOT, f), 'utf8'); } catch { continue; }
    assert.ok(!canary.test(text), `${f} holds a canary`);
    if (publicSurface(f)) assert.ok(!mention.test(text), `${f} mentions a Personal home or path`);
  }
  assert.ok(tracked.some(f => f === 'src/product/context.mjs'), 'the scan sees the product modules (so a clean result is meaningful)');
});

// ---- the Personal build workspace: the worktree is untouched ------------------------------------------------------------------------
test('P1-18 a synthetic Personal build workspace is made under the home and the repository worktree, including ignored files, is unchanged', async () => {
  const home = newHome(); const ctx = personal(home);
  const synth = await fixtureSnapshot();
  const snap = { ...synth, ...ctx.stamp(), items: synth.items.map((it, i) => (i === 0 ? { ...it, title: `Sample: ${CANARY} personal fictional headline` } : it)) };
  const before = git(['status', '--porcelain', '--ignored', '--untracked-files=all']);
  const out = prepareBuildWorkspace(ctx, { snapshot: snap });
  const after = git(['status', '--porcelain', '--ignored', '--untracked-files=all']);
  assert.equal(after, before, 'git sees no change, tracked, untracked or ignored');
  assert.ok(out.dir.startsWith(ctx.home) && !out.dir.startsWith(REPO_ROOT));
  const copied = readFileSync(join(out.dir, 'src/data/snapshot.json'), 'utf8');
  assert.ok(copied.includes(CANARY) && copied.includes(ctx.homeId));
  // The copy's own boundary expects Personal and the snapshot is sealed by the Personal build; the tracked tree still says public.
  assert.deepEqual(JSON.parse(readFileSync(join(out.dir, 'src/lib/expected-product.json'), 'utf8')), { product: 'personal' });
  assert.deepEqual(snapshotBoundaryProblems(JSON.parse(copied), 'personal'), []);
  assert.deepEqual(JSON.parse(readFileSync(join(REPO_ROOT, 'site/src/lib/expected-product.json'), 'utf8')), { product: 'public' });
  for (const f of ['astro.config.mjs', 'package.json', 'package-lock.json', 'src/lib/data.ts']) assert.ok(existsSync(join(out.dir, f)), `${f} copied from the tracked tree`);
  assert.ok(!existsSync(join(out.dir, 'node_modules')) && !existsSync(join(out.dir, 'dist')));
  assert.equal(out.files, trackedSiteFiles(REPO_ROOT).length);
  // The tracked path the Public site reads holds no Personal data: it is absent or the Public snapshot.
  const trackedPath = join(REPO_ROOT, 'site/src/data/snapshot.json');
  if (existsSync(trackedPath)) assert.ok(!readFileSync(trackedPath, 'utf8').includes(CANARY));
  // Rebuilding replaces the copy from the tracked tree: same hash, no leftovers.
  writeFileSync(join(out.dir, 'stray.txt'), 'x');
  const again = prepareBuildWorkspace(ctx, { snapshot: snap });
  assert.equal(again.treeHash, out.treeHash); assert.ok(!existsSync(join(again.dir, 'stray.txt')));
});

test('P1-19 the workspace refuses a Public context, a Public or foreign snapshot, an invalid snapshot, and a build directory that is a link', async () => {
  const synth = await fixtureSnapshot();
  const ctx = personal(newHome()), other = personal(newHome());
  assert.throws(() => prepareBuildWorkspace(pub(), { snapshot: synth }), ContextRefused);
  assert.throws(() => prepareBuildWorkspace(ctx, { snapshot: synth }), StampRefused);                        // public snapshot
  assert.throws(() => prepareBuildWorkspace(ctx, { snapshot: { ...synth, ...other.stamp() } }), StampRefused); // another home's
  assert.throws(() => prepareBuildWorkspace(ctx, { snapshot: { ...synth, ...ctx.stamp(), schema: 'x' } }), ContextRefused);
  const scratchDir = scratch(); symlinkSync(scratchDir, join(ctx.home, 'build'), 'junction');
  assert.throws(() => prepareBuildWorkspace(ctx, { snapshot: { ...synth, ...ctx.stamp() } }), ContextRefused);
});

// ---- the final website boundary ---------------------------------------------------------------------------------------------------
test('P1-20 the site boundary: a Public build refuses a Personal, unstamped, home-bearing, unsealed or altered snapshot; no environment variable changes that', async () => {
  const base = await fixtureSnapshot();
  const sealed = () => sealSnapshot(structuredClone(base), SEALS.public);
  assert.deepEqual(snapshotBoundaryProblems(sealed(), 'public'), []);
  const has = (snap, re) => assert.match(snapshotBoundaryProblems(snap, 'public').join('|'), re);
  const pctx = personal(newHome());
  const personalSnap = sealSnapshot({ ...structuredClone(base), ...pctx.stamp() }, SEALS.personal);
  has(personalSnap, /is for personal/);
  const { product, ...unstamped } = sealed(); has(unstamped, /unstamped/);
  has({ ...sealed(), homeId: 'a'.repeat(24) }, /personal home metadata/);
  has(base, /not sealed/);                                                                     // never went through the build step
  has({ ...base, seal: { by: SEALS.personal, digest: 'x' } }, /not sealed by observable-public-build/);
  const altered = sealed(); altered.items[0].title = 'Sample: changed after sealing'; has(altered, /does not match its content/);
  const relabelled = { ...personalSnap, product: 'public' }; delete relabelled.homeId; has(relabelled, /not sealed by observable-public-build|does not match/);
  assert.throws(() => assertSnapshotBoundary(personalSnap, 'public'), /site boundary refused/);
  assert.throws(() => sealSnapshot({ ...structuredClone(base) }, SEALS.personal), /sealed by/);   // a Public snapshot cannot take the Personal seal
  assert.match(snapshotBoundaryProblems(sealed(), 'work').join(), /unknown expected product/);
  // The expected product is a tracked file; no code at the boundary reads the environment.
  assert.deepEqual(JSON.parse(readFileSync(join(REPO_ROOT, 'site/src/lib/expected-product.json'), 'utf8')), { product: 'public' });
  for (const f of ['site/src/lib/boundary.mjs', 'site/src/lib/data.ts']) assert.doesNotMatch(readFileSync(join(REPO_ROOT, f), 'utf8'), /process\.env|import\.meta\.env/, `${f} reads no environment`);
  const data = readFileSync(join(REPO_ROOT, 'site/src/lib/data.ts'), 'utf8');
  assert.match(data, /assertSnapshotBoundary\(raw, expectedProduct\.product\)/);
  assert.ok(data.indexOf('assertSnapshotBoundary(raw') < data.indexOf('const S = raw'), 'the boundary runs before the snapshot is used');
  // The Public writer seals, and every check that reads the built snapshot asserts the boundary.
  assert.match(readFileSync(join(REPO_ROOT, 'scripts/build-site-data.mjs'), 'utf8'), /sealSnapshot\(snap, 'observable-public-build'\)/);
  for (const f of ['site/scripts/check-dist.mjs', 'site/scripts/browser-checks.mjs', 'scripts/check-demonstration.mjs']) assert.match(readFileSync(join(REPO_ROOT, f), 'utf8'), /snapshotBoundaryProblems|assertSnapshotBoundary/, `${f} checks the boundary`);
});

test('P1-21 a home starts empty: unrelated non-empty directories are not adopted; a linked, hard-linked, malformed or foreign marker is not a marker; hard-linked outputs are refused', () => {
  const dir = scratch();
  const busy = join(dir, 'busy'); mkdirSync(busy); writeFileSync(join(busy, 'photos.txt'), 'x');
  throwsCode(() => initPersonalHome(busy, { harness: true }), ContextRefused, 'home-not-empty');
  const empty = join(dir, 'empty'); mkdirSync(empty);
  assert.doesNotThrow(() => initPersonalHome(empty, { harness: true }), 'an existing EMPTY directory is accepted');
  // Markers that are not markers.
  const marker = JSON.stringify({ product: 'personal', homeId: 'a'.repeat(24), harness: true });
  const mk = (name, make) => { const h = join(dir, name); mkdirSync(h); make(join(h, HOME_MARKER), h); return h; };
  const cases = {
    malformed: mk('m1', f => writeFileSync(f, '{not json')),
    'wrong product': mk('m2', f => writeFileSync(f, JSON.stringify({ product: 'public', homeId: 'a'.repeat(24) }))),
    'bad home id': mk('m3', f => writeFileSync(f, JSON.stringify({ product: 'personal', homeId: '../x' }))),
    'hard-linked marker': mk('m5', (f, h) => { const real = join(dir, 'other-marker.json'); writeFileSync(real, marker); linkSync(real, f); }),
  };
  for (const [name, h] of Object.entries(cases)) throwsCode(() => createProductContext({ product: 'personal', home: h }), ContextRefused, 'home-not-initialised');
  // (A marker that is a symbolic link: P1-21s, which needs the privilege to make one on Windows.)
  // A file in the home with other hard links is not written through.
  const ctx = personal(newHome());
  const target = join(ctx.home, 'state.json'), alias = join(ctx.home, 'alias.json');
  writeFileSync(target, '{}'); linkSync(target, alias);
  throwsCode(() => ctx.resolveWrite(target), ContextRefused, 'hard-linked-file');
  assert.doesNotThrow(() => ctx.resolveWrite(join(ctx.home, 'fresh.json')));
});

test('P1-21s a marker that is a symbolic link is not a marker', { skip: symlinkSkip() }, () => {
  const dir = scratch(), h = join(dir, 'm4'); mkdirSync(h);
  const real = join(dir, 'elsewhere.json'); writeFileSync(real, JSON.stringify({ product: 'personal', homeId: 'a'.repeat(24), harness: true }));
  symlinkSync(real, join(h, HOME_MARKER));
  throwsCode(() => createProductContext({ product: 'personal', home: h }), ContextRefused, 'home-not-initialised');
  assert.equal(personalHomeOf(h), null, 'a linked marker does not even make a home as far as Public tools go');
});
