// ProductContext: which product this run is, which data root it may read, where it may write, and what stamp its artefacts carry.
// It is constructed once at an entry point and passed down; the core never reads it from a global. Public is the default and has no
// data home. Personal is selected explicitly with a home that is outside the repository worktree, not a link, not in a synced
// folder, and initialised by `initPersonalHome` (which writes a marker). Nothing here discovers a home or reads an environment
// variable that names one.
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync, lstatSync, readdirSync, tmpdir, homedir as osHomedir } from './fs-shim.mjs';
import nodePath from 'node:path';
import { fileURLToPath } from 'node:url';
import { PathRefused, canonicalPath, isInside, hasLinkOnPath, syncedLocation, compareKey } from './paths.mjs';

export const PRODUCTS = Object.freeze(['public', 'personal']);
export const HOME_MARKER = '.observable-personal-home.json';
export const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));

export class ContextRefused extends Error {
  constructor(code, detail) { super(`product context refused: ${code}${detail ? ` (${detail})` : ''}`); this.name = 'ContextRefused'; this.code = code; }
}

// The place a person would normally use. Returned for documentation and for `personal init` to suggest; it is never used implicitly.
export function suggestedPersonalHome({ env = process.env, platform = process.platform, homedir = '' } = {}) {
  if (platform === 'win32') return nodePath.win32.join(env.LOCALAPPDATA || nodePath.win32.join(homedir, 'AppData', 'Local'), 'Observable', 'personal');
  return nodePath.posix.join(env.XDG_DATA_HOME || nodePath.posix.join(homedir, '.local', 'share'), 'observable', 'personal');
}

const truthy = v => v !== undefined && v !== '' && v !== '0' && v !== 'false';

// The marker must be an ordinary single-link file made for this purpose: a link or junction, a hard-linked file or anything else is not a
// marker (it could redirect or alias the home), and a malformed one is not either.
function readMarker(home) {
  const f = nodePath.join(home, HOME_MARKER);
  try {
    const st = lstatSync(f);
    if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1) return null;
    const m = JSON.parse(readFileSync(f, 'utf8'));
    return m && m.product === 'personal' && /^[0-9a-f]{24}$/.test(m.homeId || '') ? m : null;
  } catch { return null; }
}

// Create a Personal home (an empty directory plus the marker). `harness: true` is for the test harness only: it records that the home
// was made by a test in a temporary directory, which is the only kind of home Personal tooling will open in CI.
export function initPersonalHome(home, { repoRoot = REPO_ROOT, harness = false, preview = false, platform = process.platform, allowSynced = false } = {}) {
  const real = checkHomeLocation(home, { repoRoot, platform, allowSynced });
  if (harness && !isInside(real, canonicalPath(tmpdir(), { platform }), platform)) throw new ContextRefused('harness-home-not-temporary');
  // An existing directory that already holds anything is not adopted: a home starts empty (or absent).
  let existing = null; try { existing = readdirSync(real); } catch { /* absent */ }
  if (existing && existing.length) throw new ContextRefused(existing.includes(HOME_MARKER) ? 'home-already-initialised' : 'home-not-empty');
  mkdirSync(real, { recursive: true });
  const marker = nodePath.join(real, HOME_MARKER);
  if (readMarker(real)) throw new ContextRefused('home-already-initialised');
  writeFileSync(marker, JSON.stringify({ product: 'personal', homeId: randomBytes(12).toString('hex'), harness: !!harness, ...(preview ? { preview: true } : {}), createdWith: preview ? 'p3-preview' : 'p1' }, null, 1) + '\n', { flag: 'wx', mode: 0o600 });
  return real;
}

function checkHomeLocation(home, { repoRoot, platform, allowSynced }) {
  if (typeof home !== 'string' || !home) throw new ContextRefused('home-required');
  let real, repo;
  try { real = canonicalPath(home, { platform }); repo = canonicalPath(repoRoot, { platform }); } catch (e) { if (e instanceof PathRefused) throw new ContextRefused(e.code); throw e; }
  if (compareKey(real, platform) === compareKey(repo, platform) || isInside(real, repo, platform)) throw new ContextRefused('home-inside-repository');
  if (isInside(repo, real, platform)) throw new ContextRefused('home-contains-repository');
  if (hasLinkOnPath(home, { platform }) || hasLinkOnPath(real, { platform })) throw new ContextRefused('home-path-has-a-link');
  const synced = !allowSynced && syncedLocation(real, platform);
  if (synced) throw new ContextRefused('home-in-synced-folder', synced);
  return real;
}

export function createProductContext({ product = 'public', home, repoRoot = REPO_ROOT, env = process.env, platform = process.platform, allowSynced = false } = {}) {
  if (!PRODUCTS.includes(product)) throw new ContextRefused('unknown-product', String(product));
  const repo = canonicalPath(repoRoot, { platform });
  if (product === 'public') {
    if (home !== undefined) throw new ContextRefused('public-has-no-home');
    return Object.freeze({ product, repoRoot: repo, home: null, homeId: null, platform, stamp: () => ({ product: 'public' }) });
  }
  const real = checkHomeLocation(home, { repoRoot, platform, allowSynced });
  const marker = readMarker(real);
  if (!marker || marker.product !== 'personal' || typeof marker.homeId !== 'string') throw new ContextRefused('home-not-initialised');
  // Real homes are never opened in CI. Only a home made by the test harness, in a temporary directory, is.
  if (truthy(env.CI)) {
    if (marker.harness !== true || !isInside(real, canonicalPath(tmpdir(), { platform }), platform)) throw new ContextRefused('real-home-in-ci');
  }
  const homeId = marker.homeId;
  const writeRefuse = p => {
    let target;
    try { target = canonicalPath(p, { platform }); } catch (e) { if (e instanceof PathRefused) throw new ContextRefused(e.code); throw e; }
    if (isInside(target, repo, platform) || compareKey(target, platform) === compareKey(repo, platform)) throw new ContextRefused('write-inside-repository', p);
    if (!isInside(target, real, platform)) throw new ContextRefused('write-outside-home', p);
    if (hasLinkOnPath(p, { platform }) || hasLinkOnPath(target, { platform })) throw new ContextRefused('link-on-write-path', p);
    // An existing file with other hard links could be written through to somewhere else: refused (as in the A5 output guard).
    try { const st = lstatSync(target); if (st.isFile() && st.nlink !== 1) throw new ContextRefused('hard-linked-file', p); } catch (e) { if (e instanceof ContextRefused) throw e; }
    return target;
  };
  return Object.freeze({
    product, repoRoot: repo, home: real, homeId, platform,
    // A fictional preview home (made with `preview: true`) may hold the fictional preview configuration; a real home never may.
    fictionalPreview: marker.preview === true,
    stamp: () => ({ product: 'personal', homeId }),
    // The one way a Personal tool turns a path into a place it may write.
    resolveWrite: writeRefuse,
    resolveRead(p) {
      const t = canonicalPath(p, { platform });
      if (!isInside(t, real, platform)) throw new ContextRefused('read-outside-home', p);
      return t;
    },
  });
}

// For Public tools: is p at, under, or named through a Personal home? Found by the home's marker (walking up from the real path) and
// by the conventional default location, so it needs no environment variable and cannot be switched off by leaving one unset.
export function personalHomeOf(p, { platform = process.platform, env = process.env, homedir = osHomedir() } = {}) {
  let t;
  try { t = canonicalPath(p, { platform }); } catch (e) { if (e instanceof PathRefused) return { refused: e.code }; throw e; }
  const P = platform === 'win32' ? nodePath.win32 : nodePath.posix;
  for (let cur = t, i = 0; i < 64; i++) {
    try { if (lstatSync(P.join(cur, HOME_MARKER)).isFile()) return { home: cur }; } catch { /* no marker here */ }
    const up = P.dirname(cur); if (up === cur) break; cur = up;
  }
  const dflt = suggestedPersonalHome({ env, platform, homedir });
  if (dflt) { try { const d = canonicalPath(dflt, { platform }); if (compareKey(t, platform) === compareKey(d, platform) || isInside(t, d, platform)) return { home: d }; } catch { /* default not resolvable */ } }
  return null;
}
