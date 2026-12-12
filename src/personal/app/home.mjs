// P3: the Personal home's files, read and written only through the ProductContext (nothing outside the home is ever written), with atomic
// replacement and a refresh lock. Layout:
//   config/permissions.json   the permission configuration (P2 schema), bound to this home
//   state/store.json          retained items, search-index terms, bookmarks (the P2 in-memory model, persisted)
//   state/user.json           subscriptions, custom feed requests (recorded, never fetched), reading history
//   state/health.json         per-source refresh results; last successful refresh
//   build/site                the isolated build workspace; build/generations/<id> the generated site; build/current.json the live pointer
//   build/shell               the content-free application shell (layout, styles, scripts, fonts); kept apart from every generation
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync, rmSync, openSync, closeSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { performance } from 'node:perf_hooks';
import { randomBytes } from 'node:crypto';
import { initPersonalHome, createProductContext } from '../../product/context.mjs';
import { loadPersonalPermissions, validatePersonalConfig } from '../config.mjs';
import { emptyStore } from '../retention.mjs';
import { PermissionRefused } from '../permissions.mjs';
import { compileItemPolicy } from '../item-restrictions.mjs';
import { REPO_ROOT } from '../../product/context.mjs';

export const PREVIEW_PACK = join(REPO_ROOT, 'fixtures/personal/preview-pack.json');
export const PREVIEW_FEEDS = join(REPO_ROOT, 'fixtures/personal/preview-feeds.json');
export const rel = {
  config: 'config/permissions.json', store: 'state/store.json', user: 'state/user.json', health: 'state/health.json',
  current: 'build/current.json', generations: 'build/generations', shell: 'build/shell', workspace: 'build/site', lock: 'state/.refresh.lock', itemPolicy: 'config/item-policy.json',
};
export const pathIn = (ctx, r) => join(ctx.home, r);

// Replace a file atomically: write a temporary file in the same directory, then rename it over the target. An interrupted write leaves the
// old file whole (and at worst a stray .tmp file, ignored and removed on the next write).
export function atomicWrite(ctx, r, data) {
  const target = ctx.resolveWrite(pathIn(ctx, r));
  mkdirSync(dirname(target), { recursive: true });
  const tmp = ctx.resolveWrite(`${target}.${randomBytes(4).toString('hex')}.tmp`);
  writeFileSync(tmp, typeof data === 'string' ? data : JSON.stringify(data, null, 1) + '\n', { mode: 0o600 });
  renameSync(tmp, target);
}
export function readJson(ctx, r, fallback) {
  const f = ctx.resolveRead(pathIn(ctx, r));
  if (!existsSync(f)) return fallback;
  try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return fallback; }
}

// One refresh or rebuild at a time: an in-process queue plus an exclusive lock file (stale after ten minutes, e.g. after a crash).
const chains = new Map();
export function withLock(ctx, name, fn) {
  const key = `${ctx.homeId}:${name}`;
  const run = async () => {
    const lock = ctx.resolveWrite(pathIn(ctx, rel.lock + '.' + name)); mkdirSync(dirname(lock), { recursive: true });
    try { if (existsSync(lock) && Date.now() - statSync(lock).mtimeMs > 600_000) rmSync(lock, { force: true }); } catch { /* ignore */ }
    let fd; try { fd = openSync(lock, 'wx'); } catch { const e = new Error('another operation holds the lock'); e.code = 'locked'; throw e; }
    try { return await fn(); } finally { closeSync(fd); rmSync(lock, { force: true }); }
  };
  const prev = chains.get(key) || Promise.resolve();
  const next = prev.catch(() => {}).then(run);
  chains.set(key, next.catch(() => {}));
  return next;
}

// A lock taken by another process is refused at once by withLock; this waits briefly for it instead (local contention only, never a network retry):
// a withdrawal or a configuration change in another window takes milliseconds. Waits on the monotonic clock.
// `mono` is the monotonic clock (the offline seam passes its simulated one).
export async function withLockWaiting(ctx, name, fn, ms = 3000, mono = () => performance.now()) {
  const t0 = mono();
  for (;;) { try { return await withLock(ctx, name, fn); } catch (e) { if (e.code !== 'locked' || mono() - t0 > ms) throw e; await new Promise(r => setTimeout(r, 50)); } }
}

export function loadConfig(ctx) {
  const cfg = loadPersonalPermissions(ctx, { path: pathIn(ctx, rel.config), allowFictionalPreview: true });
  // The home's per-item policy, if any (src/personal/item-restrictions.mjs). A file that is not understood makes the whole configuration unusable.
  const ip = compileItemPolicy(readJson(ctx, rel.itemPolicy, null), cfg, (code, detail) => new PermissionRefused(code, detail));
  return { ...cfg, itemPolicy: ip.policy, itemPolicyReady: ip.ready, itemPolicyDigest: ip.digest };
}
export const defaultUser = () => ({ subscriptions: {}, customFeeds: [], history: [], epoch: 0 });
export const loadUser = ctx => ({ ...defaultUser(), ...readJson(ctx, rel.user, {}) });
export const saveUser = (ctx, u) => atomicWrite(ctx, rel.user, u);
export const loadStore = ctx => ({ ...emptyStore(), ...readJson(ctx, rel.store, {}) });
export const loadHealth = ctx => readJson(ctx, rel.health, { sources: {}, lastSuccessfulRefresh: null });

// Make a fictional preview home: an empty home marked as a preview, the preview configuration bound to it, all subscriptions on.
export function initPreviewHome(home, { repoRoot, allowSynced = false, harness = false } = {}) {
  const real = initPersonalHome(home, { ...(repoRoot ? { repoRoot } : {}), preview: true, harness, allowSynced });
  const ctx = createProductContext({ product: 'personal', home: real, ...(repoRoot ? { repoRoot } : {}), allowSynced });
  const pack = JSON.parse(readFileSync(PREVIEW_PACK, 'utf8')); pack.homeId = ctx.homeId; validatePersonalConfig(pack);
  atomicWrite(ctx, rel.config, pack);
  atomicWrite(ctx, rel.user, { ...defaultUser(), subscriptions: Object.fromEntries(pack.sources.filter(s => s.id !== 'sample-prohibited').map(s => [s.id, true])) });
  atomicWrite(ctx, rel.store, emptyStore());
  atomicWrite(ctx, rel.health, { sources: {}, lastSuccessfulRefresh: null });
  return ctx;
}
export const openHome = (home, o = {}) => createProductContext({ product: 'personal', home, ...o });
