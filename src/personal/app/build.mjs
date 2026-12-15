// P3 build: the retained store -> a Personal snapshot (the shared pipeline, stamped Personal, with current permissions) -> the isolated
// workspace -> a real Astro and Pagefind build -> an atomically switched generation. Permission digests decide when a generation is stale.
import { readFileSync, existsSync, mkdirSync, readdirSync, rmSync, renameSync, cpSync, writeFileSync, lstatSync } from 'node:fs';
import { join, win32, posix } from 'node:path';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { collect, emptyState } from '../../ingest/collect.mjs';
import { buildSiteSnapshot } from '../../site/snapshot.mjs';
import { validateSnapshot } from '../../site/validate.mjs';
import { NO_ITEM_POLICY } from '../../ingest/item-policy.mjs';
import { needsItemPolicy } from '../item-restrictions.mjs';
import { decideStored } from '../item-level.mjs';
import { NO_HOLDS } from '../../sources/holds.mjs';
import { prepareBuildWorkspace, trackedSiteFiles } from '../../product/workspace.mjs';
import { featureStatus } from '../permissions.mjs';
import { FixtureTransport, rssOf } from './feeds.mjs';
import { derivedRegister, derivedSource, opts, capsOf, purposesOf } from './register.mjs';
import { NO_SIGNALS, isoDate, reconcileStore } from './refresh.mjs';
import { atomicWrite, readJson, loadConfig, loadStore, loadUser, rel, pathIn, withLock } from './home.mjs';
import { decisionDigest } from './decision.mjs';
import { applyPatches } from './patches.mjs';
import { captureShell } from './shell.mjs';
import { topicsOf, cleanPreferences } from '../preferences.mjs';
import { personalSelector } from '../briefing.mjs';
import { sectionMap, sectionBasisMap } from './category.mjs';

// What a generation was made under (see decision.mjs). Kept under the old name for callers that import it.
export const capsDigest = decisionDigest;
export const permissionDigest = (cfg, user, store, asOf) => createHash('sha256').update(decisionDigest(cfg, user, asOf) + JSON.stringify(store.items.map(i => i.id).sort())).digest('hex').slice(0, 16);
// The first date on which something this generation shows stops being allowed (a withdrawal, an expiry, or a retention period ending).
export function validUntil(cfg, store, asOf) {
  const dates = [];
  for (const s of cfg.sources) for (const p of Object.values(s.permissions || {})) { if (p.withdrawnAt && p.withdrawnAt > asOf) dates.push(p.withdrawnAt); if (p.expiresAt && p.expiresAt >= asOf) dates.push(new Date(Date.parse(`${p.expiresAt}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)); }
  for (const i of store.items) dates.push(new Date(Date.parse(`${i.expiresAt}T00:00:00Z`) + 86400000).toISOString().slice(0, 10));
  return dates.length ? dates.sort()[0] : '9999-12-31';
}

const taxonomyPath = ctx => join(ctx.repoRoot, 'config/taxonomy.json');
export const readTaxonomy = ctx => JSON.parse(readFileSync(taxonomyPath(ctx), 'utf8'));
const libraryPath = ctx => join(ctx.repoRoot, 'fixtures/site/library.json');

// The Personal snapshot from what is retained now. Items are re-collected through the shared pipeline, so grouping is recomputed from permitted
// data on every build and nothing derived is ever stored.
export async function personalSnapshot(ctx, { now = Date.now() } = {}) {
  const asOf = isoDate(now), cfg = loadConfig(ctx), user = loadUser(ctx), store = loadStore(ctx), O = opts(cfg, asOf);
  const shown = cfg.sources.filter(s => user.subscriptions[s.id] === true && featureStatus(s, 'local-retention', O).available);
  const ids = new Set(shown.map(s => s.id));
  const feeds = {}, policy = cfg.itemPolicy || NO_ITEM_POLICY, built = new Set();
  for (const s of shown) {
    // The snapshot is made from what each item may be used for NOW, decided again here whatever the store holds: an item whose own permission is
    // withdrawn, unknown or narrower than the source's is left out or narrowed before the shared pipeline sees it, so nothing it withholds (grouping,
    // categorising, analysis, an excerpt, display) is restored by building from the store. A policy-required source's item is handed to the shared
    // collector with its organisation in the field the policy reads, so the shared A4 rules decide it a second time, independently.
    const entry = policy.sources.get(s.id), reg = derivedSource(s, O), items = [];
    for (const rec of store.items.filter(i => i.source === s.id)) {
      const r = decideStored(rec, s, reg, policy, now); if (r.drop) continue;
      const k = r.rec, it = { title: k.headline, summary: k.excerpt || '', link: k.url, published: Date.parse(k.publishedAt || `${k.storedAt}T00:00:00Z`) };
      if (needsItemPolicy(s) && entry) it.org = { from: entry.from, values: k.org, prefix: entry.prefix };
      built.add(k.id); items.push(it);
    }
    feeds[s.scope.feedUrls[0]] = rssOf({ id: s.id, name: s.name, homepage: s.homepage }, items);
  }
  const transport = new FixtureTransport(feeds);
  const register = derivedRegister(cfg, asOf, ids);
  const stamp = ctx.stamp();
  const r = await collect({ register, state: emptyState(stamp), fetchSource: async s => transport.get(s.feeds[0].url), now, itemPolicy: policy, signals: NO_SIGNALS, holds: NO_HOLDS, stamp });
  const taxonomy = JSON.parse(readFileSync(taxonomyPath(ctx), 'utf8'));
  const topics = topicsOf(taxonomy), prefs = cleanPreferences(user.preferences, topics);   // P4: the person's topic levels, read through the reviewed topic list
  // A real home has no reviewed library yet: an EMPTY library of the shape the shared builder reads (it was an empty array, which made every
  // build of a real home fail; found by the real-session tests).
  const library = ctx.fictionalPreview ? JSON.parse(readFileSync(libraryPath(ctx), 'utf8')) : { items: [] };
  const snap = buildSiteSnapshot({ register, state: r.state, taxonomy, library, imageFor: () => null, now, synthetic: ctx.fictionalPreview === true, editionDates: [asOf], itemPolicy: policy, signals: NO_SIGNALS, holds: NO_HOLDS, creditRendering: false, stamp, purposes: purposesOf(cfg, asOf), liveEdition: true, editionSelector: personalSelector({ prefs, topics, launchNames: taxonomy.launchSections, launchOfSection: id => (taxonomy.sections.find(x => x.id === id) || {}).launch || null }) });
  snap.collection = { at: new Date(now).toISOString() };
  snap.buildId = createHash('sha256').update(JSON.stringify(snap)).digest('hex').slice(0, 12);
  const problems = validateSnapshot(snap);
  if (problems.length) throw new Error(`personal snapshot rejected: ${problems.slice(0, 3).join('; ')}`);
  const groupOf = {}, leadOf = {}; for (const g of snap.groups || []) { leadOf[g.id] = g.lead; for (const id of g.items || []) groupOf[id] = g.id; }
  // The section each story and group has on these pages (for the labels on Saved, Reading history and Reading now); see category.mjs.
  const byId = Object.fromEntries(cfg.sources.map(s => [s.id, s])), sectionOf = sectionMap(snap, byId), sectionBasis = sectionBasisMap(snap, byId);
  return { snap, digest: permissionDigest(cfg, user, store, asOf), decision: decisionDigest(cfg, user, asOf), basis: decisionDigest(cfg, user, asOf, { withPreferences: false }), validUntil: validUntil(cfg, store, asOf), itemCount: built.size, maps: { groupOf, leadOf, sectionOf, sectionBasis } };
}

// How to run npm WITHOUT a shell. On Windows npm is a .cmd file, which current Node refuses to start without `shell: true`, and `shell: true` joins the
// arguments into one command line without escaping them (Node's DEP0190 warning). Instead the program runs npm's own script with the running Node
// (`node npm-cli.js <args>`): the executable is process.execPath and the arguments stay an array. The script is found from where Node is installed
// (npm ships beside it) or from `npm_execpath` when this program was started by npm. Nothing is searched on PATH and no shell is ever used.
export function npmInvocation({ platform = process.platform, execPath = process.execPath, env = process.env, exists = existsSync } = {}) {
  const P = platform === 'win32' ? win32 : posix;   // the paths of the platform being asked about
  const fromEnv = env.npm_execpath && /^npm-cli\.c?js$/.test(P.basename(env.npm_execpath)) ? [env.npm_execpath] : [];
  const here = P.dirname(execPath);
  const candidates = [...fromEnv, P.join(here, 'node_modules', 'npm', 'bin', 'npm-cli.js'), P.join(here, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')];
  const script = candidates.find(c => exists(c));
  if (script) return { cmd: execPath, prefix: [script] };
  if (platform === 'win32') { const e = new Error('npm was not found next to this Node.js installation (expected node_modules\\npm\\bin\\npm-cli.js beside node.exe). Reinstall Node.js from nodejs.org, which includes npm.'); e.code = 'npm-not-found'; throw e; }
  return { cmd: 'npm', prefix: [] };   // elsewhere `npm` is an ordinary executable, started directly (no shell)
}
// Build tools run as child processes WITHOUT blocking this program, so the local server keeps answering ("updating") while a build runs.
const children = new Set();
export function stopBuildChildren() {
  for (const c of children) { try { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { stdio: 'ignore' }); else c.kill('SIGTERM'); } catch { /* already gone */ } }
  children.clear();
}
function run(cmd, args, cwd, env = {}) {
  return new Promise((ok, bad) => {
    const c = spawn(cmd, args, { cwd, shell: false, windowsHide: true, env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    children.add(c); let out = '', err = '';
    c.stdout.on('data', d => { out = (out + d).slice(-4000); }); c.stderr.on('data', d => { err = (err + d).slice(-4000); });
    c.on('error', e => { children.delete(c); bad(e); });
    c.on('close', code => { children.delete(c); if (code === 0) return ok(out); const e = new Error(`${cmd} ${args.join(' ')} failed (${code})`); e.code = 'build-step-failed'; e.detail = (err || out).slice(-1500); bad(e); });
  });
}
// The three external steps. Tests pass a stand-in runner; the default runs npm, Astro and Pagefind in the isolated workspace.
export const realRunner = async (step, cwd) => {
  const { cmd, prefix } = npmInvocation(), npm = (...a) => run(cmd, [...prefix, ...a], cwd);
  if (step === 'install') await npm('ci', '--no-audit', '--no-fund');
  else if (step === 'astro') await npm('exec', '--no-install', '--', 'astro', 'build');
  else if (step === 'pagefind') await npm('exec', '--no-install', '--', 'pagefind', '--site', 'dist');
  else throw new Error(`unknown build step ${step}`);
};

const GEN_ID = /^[0-9a-f]{12}-[0-9a-z]{1,12}$/;
export const isGenerationId = id => typeof id === 'string' && GEN_ID.test(id);
export function listGenerations(ctx) { const d = pathIn(ctx, rel.generations); return existsSync(d) ? readdirSync(d).filter(n => isGenerationId(n)) : []; }
// The live generation, or null. The pointer file is untrusted input: its id must have the generation shape and name a real directory
// (not a link) directly under the generations folder.
// The presentation revision (U1 corrections, finding A): what decides how the pages LOOK, apart from what they may show. It is the Personal changes
// to the site (patches.mjs, which holds the layout patches, the Personal bar, styles and script) and every tracked file of the site they are applied to.
// A generation records the revision it was built with; one built with another (or none, as every generation before U1) is out of date in
// presentation only: it stays permitted and is shown until a rebuild replaces it (server.mjs). Worked out once per program run; null when it cannot
// be (no git), in which case nothing is rebuilt for presentation.
const revisions = new Map();
export function presentationRevision(repoRoot) {
  if (revisions.has(repoRoot)) return revisions.get(repoRoot);
  let rev = null;
  try {
    const h = createHash('sha256').update(readFileSync(new URL('./patches.mjs', import.meta.url)));
    for (const f of trackedSiteFiles(repoRoot).slice().sort()) h.update(f).update('\0').update(createHash('sha256').update(readFileSync(join(repoRoot, f))).digest());
    rev = `p-${h.digest('hex').slice(0, 20)}`;
  } catch { rev = null; }
  revisions.set(repoRoot, rev); return rev;
}
export function currentGeneration(ctx) {
  const c = readJson(ctx, rel.current, null);
  if (!c || typeof c !== 'object' || !isGenerationId(c.id)) return c && typeof c === 'object' ? { id: null } : null;
  const dir = pathIn(ctx, `${rel.generations}/${c.id}`);
  try { const st = lstatSync(dir); if (!st.isDirectory() || st.isSymbolicLink()) return { id: null }; } catch { return { id: null }; }
  return { id: c.id, digest: String(c.digest || ''), caps: String(c.caps || ''), basis: String(c.basis || ''), validUntil: String(c.validUntil || ''), builtAt: c.builtAt || null, itemCount: Number(c.itemCount) || 0, buildId: c.buildId || null, presentation: typeof c.presentation === 'string' ? c.presentation : null, content: typeof c.content === 'string' ? c.content : null };
}
// U2 corrections (finding C): what the kept pages SHOW, as a digest. The permission digest names the kept item ids, not their wording, so a
// headline or excerpt changed under the same id went unnoticed by an open page. This is the snapshot the pages are built from, without what
// changes with every build and is not story content: the build's time and id, the collection time, the ranking scores (they decay with time; the
// order they give is in the home and latest lists, which are kept), and the briefing's build time and window. A page compares it after a Refresh:
// unchanged, only Read now updates in place; changed, the page reloads to show the kept stories as they are now.
export function contentDigest(snap) {
  const c = JSON.parse(JSON.stringify(snap));
  for (const k of ['generatedAt', 'buildId', 'collection']) delete c[k];
  for (const g of c.groups || []) delete g.score;
  for (const e of c.editions || []) { delete e.builtAt; delete e.window; }
  return createHash('sha256').update(JSON.stringify(c)).digest('hex').slice(0, 20);
}
export const generationDir = (ctx, id) => { if (!isGenerationId(id)) throw new Error('bad generation id'); return pathIn(ctx, `${rel.generations}/${id}`); };
export function readMaps(ctx, id) { try { return isGenerationId(id) ? readJson(ctx, `build/maps/${id}.json`, null) : null; } catch { return null; } }

// Every content-bearing path in the isolated workspace: the snapshot, generated pages and search assets, and tool caches. Dependencies stay.
export function purgeWorkspaceContent(ctx) {
  const site = pathIn(ctx, rel.workspace);
  for (const d of [pathIn(ctx, 'build/site.next')]) rmSync(ctx.resolveWrite(d), { recursive: true, force: true });
  if (!existsSync(site)) return;
  for (const e of readdirSync(site)) if (e !== 'node_modules') rmSync(ctx.resolveWrite(join(site, e)), { recursive: true, force: true });
  const nm = join(site, 'node_modules');
  if (existsSync(nm)) for (const e of ['.astro', '.vite', '.cache', '.vite-temp']) rmSync(ctx.resolveWrite(join(nm, e)), { recursive: true, force: true });
}
// Dependencies are reused only when they were installed from the very lockfile now in the workspace.
export async function ensureDependencies(dir, runner) {
  const lock = join(dir, 'package-lock.json'); if (!existsSync(lock)) throw new Error('the workspace has no package-lock.json');
  const hash = createHash('sha256').update(readFileSync(lock)).digest('hex'), nm = join(dir, 'node_modules'), mark = join(nm, '.obs-lock');
  if (existsSync(nm) && existsSync(mark) && readFileSync(mark, 'utf8').trim() === hash) return { reused: true };
  rmSync(nm, { recursive: true, force: true });
  await runner('install', dir);
  mkdirSync(nm, { recursive: true }); writeFileSync(mark, hash + '\n');
  return { reused: false };
}

// Remove the live generation at once (a permission changed): the pointer is cleared first, then every generation and every content-bearing
// workspace path is deleted. Not forensic deletion: free disk blocks, backups and the operating system may still hold copies.
export function retireGenerations(ctx) {
  const gens = pathIn(ctx, rel.generations);
  atomicWrite(ctx, rel.current, { id: null, digest: null, retiredAt: new Date().toISOString() });
  let n = 0; if (existsSync(gens)) for (const g of readdirSync(gens)) { rmSync(ctx.resolveWrite(join(gens, g)), { recursive: true, force: true }); n++; }
  rmSync(ctx.resolveWrite(pathIn(ctx, 'build/maps')), { recursive: true, force: true });
  purgeWorkspaceContent(ctx);
  return n;
}

// Build a generation. The decisions it is made under are fixed at the start; it becomes current only if they are still in force, and a day has
// not rolled past an expiry, when it is ready. Otherwise it is discarded (never attached to a newer digest). The workspace holds no content afterwards.
export async function buildGeneration(ctx, { now = Date.now(), clock = () => Date.now(), runner = realRunner } = {}) {
  return withLock(ctx, 'build', async () => {
    try {
      reconcileStore(ctx, now);   // current permissions first: nothing disallowed can reach the new generation
      const { snap, digest, decision, basis, validUntil: until, itemCount, maps } = await personalSnapshot(ctx, { now });
      const presentation = presentationRevision(ctx.repoRoot);   // taken before the workspace is copied: the revision these pages are built with
      const ws = prepareBuildWorkspace(ctx, { snapshot: snap });
      const patched = applyPatches(ws.dir);
      await ensureDependencies(ws.dir, runner);
      rmSync(join(ws.dir, 'dist'), { recursive: true, force: true });
      await runner('astro', ws.dir);
      await runner('pagefind', ws.dir);
      const gens = ctx.resolveWrite(pathIn(ctx, rel.generations)); mkdirSync(gens, { recursive: true });
      const id = `${snap.buildId}-${Date.now().toString(36)}`;
      const tmp = ctx.resolveWrite(join(gens, `${id}.tmp`)), final = ctx.resolveWrite(join(gens, id));
      cpSync(join(ws.dir, 'dist'), tmp, { recursive: true });
      return await withLock(ctx, 'state', async () => {
        const t = clock(), asOf = isoDate(t);
        let still = false;
        try { still = decisionDigest(loadConfig(ctx), loadUser(ctx), asOf) === decision && asOf < until; } catch { still = false; }
        if (!still) { rmSync(tmp, { recursive: true, force: true }); return { superseded: true }; }
        let shellFiles = 0; try { shellFiles = captureShell(ctx, tmp); } catch { shellFiles = 0; }   // the layout, apart from any story (see shell.mjs); a failure leaves the stored shell as it was
        renameSync(tmp, final);
        atomicWrite(ctx, `build/maps/${id}.json`, maps);
        atomicWrite(ctx, rel.current, { id, digest, caps: decision, basis, validUntil: until, builtAt: new Date(now).toISOString(), buildId: snap.buildId, content: contentDigest(snap), itemCount, treeHash: ws.treeHash, ...(presentation ? { presentation } : {}) });
        // Only now does the old material go: an old generation is never reachable once the pointer has moved.
        for (const g of listGenerations(ctx)) if (g !== id) { rmSync(ctx.resolveWrite(join(gens, g)), { recursive: true, force: true }); rmSync(ctx.resolveWrite(pathIn(ctx, `build/maps/${g}.json`)), { force: true }); }
        for (const g of readdirSync(gens).filter(n => n.endsWith('.tmp'))) rmSync(join(gens, g), { recursive: true, force: true });
        return { id, digest, buildId: snap.buildId, itemCount, treeHash: ws.treeHash, patched: patched.length, shellFiles };
      });
    } finally {
      for (const g of existsSync(pathIn(ctx, rel.generations)) ? readdirSync(pathIn(ctx, rel.generations)).filter(n => n.endsWith('.tmp')) : []) rmSync(join(pathIn(ctx, rel.generations), g), { recursive: true, force: true });
      purgeWorkspaceContent(ctx);
    }
  });
}
