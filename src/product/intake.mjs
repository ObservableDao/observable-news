// How anything enters the PUBLIC pipeline. Public trust never rests on a stamp or on a registered publisher's name. An input is
// admitted only through one of these routes, each checked on its own evidence:
//   collector    state produced in this process by collect() for the Public product (a WeakMap entry, which a file cannot forge);
//   desk-bundle  a bundle that acceptBundle() verified (signature, freshness, content), passed in as its result;
//   fixture, config  a file whose REAL path lies in a root that the tracked manifest (config/public-input-manifest.json) lists for
//                that route and kind.
// Anything else is refused, including an item stamped "public" that names a registered Public publisher. After the route is
// accepted the stamp is checked as well (defence in depth). A path under a Personal home is refused on every route.
import { readFileSync } from 'node:fs';
import nodePath from 'node:path';
import { canonicalPath, isInside, PathRefused } from './paths.mjs';
import { personalHomeOf, REPO_ROOT } from './context.mjs';
import { StampRefused } from './stamp.mjs';
import { collectedProduct } from './collected.mjs';
export { trustCollectorOutput } from './collected.mjs';

export class InputRefused extends Error {
  constructor(code, detail) { super(`public input refused: ${code}${detail ? ` (${detail})` : ''}`); this.name = 'InputRefused'; this.code = code; }
}

const KNOWN_ROUTES = ['collector', 'desk-bundle', 'fixture', 'config'];

export function loadManifest(repoRoot = REPO_ROOT) {
  let m;
  try { m = JSON.parse(readFileSync(nodePath.join(repoRoot, 'config/public-input-manifest.json'), 'utf8')); } catch { throw new InputRefused('manifest-unreadable'); }
  if (!m || m.version !== 1 || !Array.isArray(m.routes) || !Array.isArray(m.roots)) throw new InputRefused('manifest-malformed');
  if (m.routes.some(r => !KNOWN_ROUTES.includes(r))) throw new InputRefused('manifest-unknown-route');
  for (const r of m.roots) {
    if (typeof r.path !== 'string' || !r.path || nodePath.isAbsolute(r.path) || /(^|[\\/])\.\.([\\/]|$)/.test(r.path)) throw new InputRefused('manifest-root-not-relative');
    if (!Array.isArray(r.routes) || !r.routes.length || r.routes.some(x => !m.routes.includes(x))) throw new InputRefused('manifest-root-route');
    if (!Array.isArray(r.kinds) || !r.kinds.length) throw new InputRefused('manifest-root-kinds');
  }
  return m;
}

export function admitPublicInput(ctx, { route, path, kind, artefact, bundleResult, manifest } = {}) {
  if (!ctx || ctx.product !== 'public') throw new InputRefused('not-a-public-context');
  const m = manifest || loadManifest(ctx.repoRoot);
  if (!KNOWN_ROUTES.includes(route) || !m.routes.includes(route)) throw new InputRefused('unknown-route', String(route));

  if (route === 'collector') {
    if (!artefact || collectedProduct(artefact) !== 'public') throw new InputRefused('not-produced-by-the-public-collector');
  } else if (route === 'desk-bundle') {
    if (!bundleResult || bundleResult.ok !== true) throw new InputRefused('bundle-not-verified');
  } else {
    if (typeof path !== 'string' || !path) throw new InputRefused('no-path');
    let real;
    try { real = canonicalPath(path, { platform: ctx.platform }); } catch (e) { if (e instanceof PathRefused) throw new InputRefused(e.code); throw e; }
    const home = personalHomeOf(path, { platform: ctx.platform });
    if (home) throw new InputRefused('under-a-personal-home', home.refused || '');
    const hit = m.roots.find(r => r.routes.includes(route) && r.kinds.includes(kind) && isInside(real, canonicalPath(nodePath.join(ctx.repoRoot, r.path), { platform: ctx.platform }), ctx.platform));
    if (!hit) throw new InputRefused('outside-trusted-roots', `${route}/${kind}`);
  }
  // Defence in depth: the stamp must also say public. It is never sufficient on its own.
  if (artefact && typeof artefact === 'object' && !Array.isArray(artefact)) {
    if (artefact.product === 'personal' || artefact.homeId !== undefined) throw new StampRefused('personal-stamp', 'public input');
    if (artefact.product !== undefined && artefact.product !== 'public') throw new StampRefused('wrong-product', 'public input');
  }
  return { ok: true, route, kind };
}

// For Public command-line tools that take a path argument: refuse a path under a Personal home. Cheap and always on.
export function refusePersonalPath(p, opts = {}) {
  const h = personalHomeOf(p, opts);
  if (h) throw new InputRefused('under-a-personal-home', h.refused || '');
  return p;
}
