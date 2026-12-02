// P1: product context and isolation. Every fixture here is fictional and every Personal home is a temporary directory made by the test;
// no real home, real configuration or real collection is used (and the tooling refuses them in CI). The adversarial cases cover
// forged provenance, a same-named publisher in both products, relabelled Personal data, links and traversal, and the worktree.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, symlinkSync, rmSync, existsSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join, resolve } from 'node:path';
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
import { admitPublicInput, loadManifest, refusePersonalPath, InputRefused } from '../src/product/intake.mjs';
import { prepareBuildWorkspace, trackedSiteFiles } from '../src/product/workspace.mjs';
import { makeKey, signedBundle, validContent, NOW as BNOW } from './helpers.mjs';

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
  throwsCode(() => ctx.resolveWrite(join(home, '..', '..', REPO_ROOT.slice(1), 'x.json')), ContextRefused);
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
  const legacy = { version: 1, nextGroupId: 1, items: {}, groups: {}, sources: {}, quarantine: {} };   // state written before P1
  assert.ok((await run({ product: 'public' }, legacy, rss([]))).state);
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
test('P1-10 the manifest of trusted Public roots is well formed and its malformed forms are refused', () => {
  const m = loadManifest(); assert.deepEqual(m.routes, ['collector', 'desk-bundle', 'fixture', 'config']);
  assert.ok(m.roots.every(r => !r.path.startsWith('/') && !r.path.includes('..')));
  const fake = scratch(); mkdirSync(join(fake, 'config'));
  const put = o => writeFileSync(join(fake, 'config/public-input-manifest.json'), JSON.stringify(o));
  put({ version: 1, routes: ['collector'], roots: [{ path: '../elsewhere', routes: ['collector'], kinds: ['x'] }] }); throwsCode(() => loadManifest(fake), InputRefused, 'manifest-root-not-relative');
  put({ version: 1, routes: ['collector'], roots: [{ path: '/abs', routes: ['collector'], kinds: ['x'] }] }); throwsCode(() => loadManifest(fake), InputRefused, 'manifest-root-not-relative');
  put({ version: 1, routes: ['import-from-personal'], roots: [] }); throwsCode(() => loadManifest(fake), InputRefused, 'manifest-unknown-route');
  put({ version: 1, routes: ['fixture'], roots: [{ path: 'f', routes: ['config'], kinds: ['x'] }] }); throwsCode(() => loadManifest(fake), InputRefused, 'manifest-root-route');
  put({ version: 2 }); throwsCode(() => loadManifest(fake), InputRefused, 'manifest-malformed');
});

test('P1-11 FORGED PROVENANCE: a Personal item relabelled "public" that names a registered Public publisher is refused on every route', async () => {
  const ctx = pub();
  const home = newHome(); const pctx = personal(home);
  // Personal collects a fictional item from "gazette" and the result is persisted in the Personal home.
  const personalRun = await run(pctx.stamp(), emptyState(pctx.stamp()), rss([{ t: `${CANARY} Personal gazette headline`, l: 'https://gazette.example/personal-1' }]));
  writeFileSync(join(home, 'state.json'), JSON.stringify(personalRun.state));
  // The forger relabels it: product public, no home id, same registered publisher, ordinary Public-looking shape.
  const forged = JSON.parse(readFileSync(join(home, 'state.json'), 'utf8')); forged.product = 'public'; delete forged.homeId;
  assert.deepEqual(Object.values(forged.items).map(i => i.sourceId), ['gazette'], 'the forged state names the registered publisher');
  assert.doesNotThrow(() => requireStamp(forged, { product: 'public' }), 'the stamp alone is satisfied, which is why it proves nothing');
  // collector: it is not an object a Public collect() produced.
  throwsCode(() => admitPublicInput(ctx, { route: 'collector', artefact: forged }), InputRefused, 'not-produced-by-the-public-collector');
  // The same state, stamped honestly as Personal, is refused too (the stamp check is separate from the route check).
  throwsCode(() => admitPublicInput(ctx, { route: 'collector', artefact: personalRun.state }), InputRefused, 'not-produced-by-the-public-collector');
  // fixture and config routes: the file is not under a trusted root, wherever it is, and one under a Personal home is named as such.
  for (const route of ['fixture', 'config']) throwsCode(() => admitPublicInput(ctx, { route, kind: 'fixture-state', path: join(home, 'state.json'), artefact: forged }), InputRefused, 'under-a-personal-home');
  const elsewhere = join(scratch(), 'state.json'); writeFileSync(elsewhere, JSON.stringify(forged));
  throwsCode(() => admitPublicInput(ctx, { route: 'fixture', kind: 'fixture-state', path: elsewhere, artefact: forged }), InputRefused, 'outside-trusted-roots');
  throwsCode(() => admitPublicInput(ctx, { route: 'config', kind: 'register', path: elsewhere }), InputRefused, 'outside-trusted-roots');
  // Even a trusted-root path with the wrong kind for that root is refused (config holds registers and policy, not fixture state).
  throwsCode(() => admitPublicInput(ctx, { route: 'config', kind: 'fixture-state', path: join(REPO_ROOT, 'config/sources.json') }), InputRefused, 'outside-trusted-roots');
  // desk bundle: an unsigned, mis-signed or unknown-key bundle never verifies, so the route refuses; so does a missing verification.
  const attacker = makeKey('attacker'); const trusted = makeKey('desk-2026-11');
  const b = signedBundle(validContent(), attacker, { sequence: 6, basedOn: { sequence: 5, checkpointSha256: 'c'.repeat(64) } });
  const verdict = acceptBundle({ ...b, trustStore: [trusted.entry], expected: { sequence: 6, basedOn: { sequence: 5, checkpointSha256: 'c'.repeat(64) } }, now: BNOW });
  assert.equal(verdict.ok, false);
  throwsCode(() => admitPublicInput(ctx, { route: 'desk-bundle', bundleResult: verdict, artefact: forged }), InputRefused, 'bundle-not-verified');
  throwsCode(() => admitPublicInput(ctx, { route: 'desk-bundle', artefact: forged }), InputRefused, 'bundle-not-verified');
  // An invented route is refused, and a Personal context cannot use the Public intake at all.
  throwsCode(() => admitPublicInput(ctx, { route: 'personal-import', artefact: forged }), InputRefused, 'unknown-route');
  throwsCode(() => admitPublicInput(pctx, { route: 'collector', artefact: forged }), InputRefused, 'not-a-public-context');
  // A genuinely produced Public state IS admitted (control), and its stamp is then also checked.
  const own = (await run({ product: 'public' }, emptyState(), rss([{ t: 'Fictional public headline', l: 'https://gazette.example/public-1' }]))).state;
  assert.equal(admitPublicInput(ctx, { route: 'collector', artefact: own }).ok, true);
  // A trusted root accepts its own kind (control).
  assert.equal(admitPublicInput(ctx, { route: 'config', kind: 'register', path: join(REPO_ROOT, 'config/sources.json') }).ok, true);
  assert.equal(admitPublicInput(ctx, { route: 'fixture', kind: 'fixture-world', path: join(REPO_ROOT, 'fixtures/site/world.mjs') }).ok, true);
});

test('P1-12 a link inside a trusted root that leads outside it is refused on its real path', () => {
  const fake = scratch();
  mkdirSync(join(fake, 'config')); mkdirSync(join(fake, 'fixtures'));
  writeFileSync(join(fake, 'config/public-input-manifest.json'), JSON.stringify({ version: 1, routes: ['fixture'], roots: [{ path: 'fixtures', routes: ['fixture'], kinds: ['fixture-state'] }] }));
  const outside = join(scratch(), 'personal-state.json'); writeFileSync(outside, '{}');
  symlinkSync(outside, join(fake, 'fixtures', 'looks-like-a-fixture.json'));
  const ctx = createProductContext({ product: 'public', repoRoot: fake });
  throwsCode(() => admitPublicInput(ctx, { route: 'fixture', kind: 'fixture-state', path: join(fake, 'fixtures', 'looks-like-a-fixture.json') }), InputRefused, 'outside-trusted-roots');
  writeFileSync(join(fake, 'fixtures', 'real.json'), '{}');
  assert.equal(admitPublicInput(ctx, { route: 'fixture', kind: 'fixture-state', path: join(fake, 'fixtures', 'real.json') }).ok, true);
});

test('P1-13 SAME PUBLISHER IN BOTH PRODUCTS: neither state, group, count nor snapshot ever holds the other\'s item, even after relabelling', async () => {
  const pctx = personal(newHome());
  const pubRun = await run({ product: 'public' }, emptyState(), rss([{ t: 'Fictional public story about harbours', l: 'https://gazette.example/pub-1' }]));
  const perRun = await run(pctx.stamp(), emptyState(pctx.stamp()), rss([{ t: `${CANARY} Personal story about the same harbours`, l: 'https://gazette.example/per-1' }]));
  const pubText = JSON.stringify(pubRun.state), perText = JSON.stringify(perRun.state);
  assert.ok(!pubText.includes(CANARY) && !pubText.includes('per-1') && !pubText.includes(pctx.homeId));
  assert.ok(!perText.includes('pub-1') && !perText.includes('public story'));
  assert.equal(Object.keys(pubRun.state.items).length, 1); assert.equal(Object.keys(perRun.state.items).length, 1);
  assert.equal(pubRun.stats.newItems, 1); assert.equal(perRun.stats.newItems, 1);
  // Group ids are per state, so the same id can exist in both; nothing links them.
  assert.equal(pubRun.state.product, 'public'); assert.equal(perRun.state.product, 'personal');
  // Handing one product's state to the other product's builders is refused by stamp; relabelling gets past the stamp and is refused by intake.
  const reg = { sources: [sameSource()] };
  const taxonomy = JSON.parse(readFileSync(join(REPO_ROOT, 'config/taxonomy.json'), 'utf8')), library = JSON.parse(readFileSync(join(REPO_ROOT, 'fixtures/site/library.json'), 'utf8'));
  const build = (state, stamp) => buildSiteSnapshot({ register: reg, state, taxonomy, library, now: NOW, synthetic: true, itemPolicy: P.NO_ITEM_POLICY, signals: R.NO_SIGNAL_MAPPINGS, stamp });
  assert.throws(() => build(perRun.state, { product: 'public' }), StampRefused);
  assert.throws(() => build(pubRun.state, pctx.stamp()), StampRefused);
  const relabelled = structuredClone(perRun.state); relabelled.product = 'public'; delete relabelled.homeId;
  assert.doesNotThrow(() => build(relabelled, { product: 'public' }), 'the shared builder is satisfied by a stamp');
  throwsCode(() => admitPublicInput(pub(), { route: 'collector', artefact: relabelled }), InputRefused, 'not-produced-by-the-public-collector');
  // The Public build script's own state never contains a Personal item either way.
  const snap = await fixtureSnapshot(); assert.ok(!JSON.stringify(snap).includes(CANARY));
});

// ---- the Public build and tools are unaffected by Personal -------------------------------------------------------------------------
test('P1-14 the Public snapshot is identical with a populated Personal home present, with the home variable set, and after it is removed', async () => {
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

test('P1-15 a Personal register cannot widen a Public right: the Public readiness report is the same with a populated home, and Public tools refuse paths under a home', () => {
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

test('P1-16 nothing tracked in the repository names a Personal home, its marker or a canary; workflows, scripts and site files never mention one', () => {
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
test('P1-17 a synthetic Personal build workspace is made under the home and the repository worktree, including ignored files, is unchanged', async () => {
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

test('P1-18 the workspace refuses a Public context, a Public or foreign snapshot, an invalid snapshot, and a build directory that is a link', async () => {
  const synth = await fixtureSnapshot();
  const ctx = personal(newHome()), other = personal(newHome());
  assert.throws(() => prepareBuildWorkspace(pub(), { snapshot: synth }), ContextRefused);
  assert.throws(() => prepareBuildWorkspace(ctx, { snapshot: synth }), StampRefused);                        // public snapshot
  assert.throws(() => prepareBuildWorkspace(ctx, { snapshot: { ...synth, ...other.stamp() } }), StampRefused); // another home's
  assert.throws(() => prepareBuildWorkspace(ctx, { snapshot: { ...synth, ...ctx.stamp(), schema: 'x' } }), ContextRefused);
  const scratchDir = scratch(); symlinkSync(scratchDir, join(ctx.home, 'build'), 'junction');
  assert.throws(() => prepareBuildWorkspace(ctx, { snapshot: { ...synth, ...ctx.stamp() } }), ContextRefused);
});
