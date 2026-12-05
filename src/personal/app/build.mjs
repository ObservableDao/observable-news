// P3 build: the retained store -> a Personal snapshot (the shared pipeline, stamped Personal, with current permissions) -> the isolated
// workspace -> a real Astro and Pagefind build -> an atomically switched generation. Permission digests decide when a generation is stale.
import { readFileSync, existsSync, mkdirSync, readdirSync, rmSync, renameSync, cpSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { collect, emptyState } from '../../ingest/collect.mjs';
import { buildSiteSnapshot } from '../../site/snapshot.mjs';
import { validateSnapshot } from '../../site/validate.mjs';
import { NO_ITEM_POLICY } from '../../ingest/item-policy.mjs';
import { NO_HOLDS } from '../../sources/holds.mjs';
import { prepareBuildWorkspace } from '../../product/workspace.mjs';
import { featureStatus } from '../permissions.mjs';
import { FixtureTransport, rssOf } from './feeds.mjs';
import { derivedRegister, opts, capsOf } from './register.mjs';
import { NO_SIGNALS, isoDate, reconcileStore } from './refresh.mjs';
import { atomicWrite, readJson, loadConfig, loadStore, loadUser, rel, pathIn, withLock } from './home.mjs';
import { applyPatches } from './patches.mjs';

// What a generation depends on: the effective capabilities of every source on the date, the subscriptions, and the retained item ids.
export function permissionDigest(cfg, user, store, asOf) {
  const subs = Object.keys(user.subscriptions).filter(k => user.subscriptions[k]).sort();
  return createHash('sha256').update(JSON.stringify({ caps: capsOf(cfg, asOf), subs, ids: store.items.map(i => i.id).sort() })).digest('hex').slice(0, 16);
}
// What decides whether a live generation is still valid for the permissions of a date (not the retained item ids, which change on every refresh).
export function capsDigest(cfg, user, asOf) {
  const subs = Object.keys(user.subscriptions).filter(k => user.subscriptions[k]).sort();
  return createHash('sha256').update(JSON.stringify({ caps: capsOf(cfg, asOf), subs })).digest('hex').slice(0, 16);
}
// The first date on which something this generation shows stops being allowed (a withdrawal, an expiry, or a retention period ending).
export function validUntil(cfg, store, asOf) {
  const dates = [];
  for (const s of cfg.sources) for (const p of Object.values(s.permissions || {})) { if (p.withdrawnAt && p.withdrawnAt > asOf) dates.push(p.withdrawnAt); if (p.expiresAt && p.expiresAt >= asOf) dates.push(new Date(Date.parse(`${p.expiresAt}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)); }
  for (const i of store.items) dates.push(new Date(Date.parse(`${i.expiresAt}T00:00:00Z`) + 86400000).toISOString().slice(0, 10));
  return dates.length ? dates.sort()[0] : '9999-12-31';
}

const taxonomyPath = ctx => join(ctx.repoRoot, 'config/taxonomy.json');
const libraryPath = ctx => join(ctx.repoRoot, 'fixtures/site/library.json');

// The Personal snapshot from what is retained now. Items are re-collected through the shared pipeline, so grouping is recomputed from permitted
// data on every build and nothing derived is ever stored.
export async function personalSnapshot(ctx, { now = Date.now() } = {}) {
  const asOf = isoDate(now), cfg = loadConfig(ctx), user = loadUser(ctx), store = loadStore(ctx), O = opts(cfg, asOf);
  const shown = cfg.sources.filter(s => user.subscriptions[s.id] === true && featureStatus(s, 'local-retention', O).available);
  const ids = new Set(shown.map(s => s.id));
  const feeds = {};
  for (const s of shown) {
    const items = store.items.filter(i => i.source === s.id).map(i => ({ title: i.headline, summary: i.excerpt || '', link: i.url, published: Date.parse(i.publishedAt || `${i.storedAt}T00:00:00Z`) }));
    feeds[s.scope.feedUrls[0]] = rssOf({ id: s.id, name: s.name, homepage: s.homepage }, items);
  }
  const transport = new FixtureTransport(feeds);
  const register = derivedRegister(cfg, asOf, ids);
  const stamp = ctx.stamp();
  const r = await collect({ register, state: emptyState(stamp), fetchSource: async s => transport.get(s.feeds[0].url), now, itemPolicy: NO_ITEM_POLICY, signals: NO_SIGNALS, holds: NO_HOLDS, stamp });
  const taxonomy = JSON.parse(readFileSync(taxonomyPath(ctx), 'utf8'));
  const library = ctx.fictionalPreview ? JSON.parse(readFileSync(libraryPath(ctx), 'utf8')) : [];
  const snap = buildSiteSnapshot({ register, state: r.state, taxonomy, library, imageFor: () => null, now, synthetic: ctx.fictionalPreview === true, editionDates: [asOf], itemPolicy: NO_ITEM_POLICY, signals: NO_SIGNALS, holds: NO_HOLDS, creditRendering: false, stamp });
  snap.collection = { at: new Date(now).toISOString() };
  snap.buildId = createHash('sha256').update(JSON.stringify(snap)).digest('hex').slice(0, 12);
  const problems = validateSnapshot(snap);
  if (problems.length) throw new Error(`personal snapshot rejected: ${problems.slice(0, 3).join('; ')}`);
  return { snap, digest: permissionDigest(cfg, user, store, asOf), validUntil: validUntil(cfg, store, asOf), itemCount: store.items.filter(i => ids.has(i.source)).length };
}

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
function run(cmd, args, cwd, env = {}) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', shell: process.platform === 'win32', env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', ...env }, maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) { const e = new Error(`${cmd} ${args.join(' ')} failed (${r.status}): ${String(r.stderr || r.stdout).slice(-1500)}`); e.code = 'build-step-failed'; throw e; }
  return r.stdout;
}

// Build a generation. `build: false` stops after the workspace (used where Astro is not installed).
export function listGenerations(ctx) { const d = pathIn(ctx, rel.generations); return existsSync(d) ? readdirSync(d).filter(n => !n.endsWith('.tmp')) : []; }
export const currentGeneration = ctx => readJson(ctx, rel.current, null);

export async function buildGeneration(ctx, { now = Date.now(), install = true, skipBuild = false } = {}) {
  return withLock(ctx, 'build', async () => {
    reconcileStore(ctx, now);   // current permissions first: nothing disallowed can reach the new generation
    const { snap, digest, validUntil: until, itemCount } = await personalSnapshot(ctx, { now });
    const ws = prepareBuildWorkspace(ctx, { snapshot: snap });
    const patched = applyPatches(ws.dir);
    if (skipBuild) return { workspace: ws, patched, digest, itemCount, buildId: snap.buildId };
    if (!existsSync(join(ws.dir, 'node_modules')) && install) run(npm, ['ci', '--no-audit', '--no-fund', '--ignore-scripts=false'], ws.dir);
    rmSync(join(ws.dir, 'dist'), { recursive: true, force: true });
    run(npm, ['exec', '--no-install', '--', 'astro', 'build'], ws.dir);
    run(npm, ['exec', '--no-install', '--', 'pagefind', '--site', 'dist'], ws.dir);
    const gens = ctx.resolveWrite(pathIn(ctx, rel.generations)); mkdirSync(gens, { recursive: true });
    const id = `${snap.buildId}-${Date.now().toString(36)}`;
    const tmp = ctx.resolveWrite(join(gens, `${id}.tmp`)), final = ctx.resolveWrite(join(gens, id));
    cpSync(join(ws.dir, 'dist'), tmp, { recursive: true });
    renameSync(tmp, final);
    atomicWrite(ctx, rel.current, { id, digest, caps: capsDigest(loadConfig(ctx), loadUser(ctx), isoDate(now)), validUntil: until, builtAt: new Date(now).toISOString(), buildId: snap.buildId, itemCount, treeHash: ws.treeHash });
    // Only now does the old material go: an old generation is never reachable once the pointer has moved.
    for (const g of listGenerations(ctx)) if (g !== id) rmSync(ctx.resolveWrite(join(gens, g)), { recursive: true, force: true });
    for (const g of readdirSync(gens).filter(n => n.endsWith('.tmp'))) rmSync(join(gens, g), { recursive: true, force: true });
    return { id, digest, buildId: snap.buildId, itemCount, treeHash: ws.treeHash };
  });
}

// Remove the live generation at once (a permission changed): the pointer is cleared first, then the files are deleted.
export function retireGenerations(ctx) {
  const gens = pathIn(ctx, rel.generations);
  atomicWrite(ctx, rel.current, { id: null, digest: null, retiredAt: new Date().toISOString() });
  let n = 0; if (existsSync(gens)) for (const g of readdirSync(gens)) { rmSync(ctx.resolveWrite(join(gens, g)), { recursive: true, force: true }); n++; }
  return n;
}
