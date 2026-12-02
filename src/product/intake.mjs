// How anything enters the PUBLIC pipeline. Public trust never rests on a stamp or on a registered publisher's name. An input is admitted
// only through one of these routes, each checked on its own evidence:
//   collector    state that a Public collect() produced in this process from trusted input (collected.mjs), unchanged since;
//   desk-bundle  a bundle that verifyDeskBundle() ran through acceptBundle() itself, presented with the SAME bytes;
//   fixture, config  a file listed by name in config/public-input-manifest.json for that route and kind, whose real path is exactly the
//                listed path (no link or junction below the repository root redirects it), loaded by this module, so the object admitted
//                is the one parsed from that file.
// Anything else is refused, including an item stamped "public" that names a registered Public publisher. After the route is accepted the
// stamp is checked as well (defence in depth). A path under a Personal home is refused on every route.
// Enforced today: scripts/build-site-data.mjs and the Public CLI path arguments (see docs/product/P1-PRODUCT-CONTEXT.md). Future
// integration, not enforced yet: loading persisted Public state, and publish/export (src/publish) calling verifyDeskBundle.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import nodePath from 'node:path';
import { pathToFileURL } from 'node:url';
import { canonicalPath, compareKey, hasLinkBelow, PathRefused } from './paths.mjs';
import { personalHomeOf, REPO_ROOT } from './context.mjs';
import { StampRefused } from './stamp.mjs';
import { isTrustedState, trustState, trustRegister, isTrustedRegister, sealBundleResult, bundleTokenDigest } from './collected.mjs';
import { acceptBundle } from '../bundle/accept.mjs';
export { isTrustedState, isTrustedRegister } from './collected.mjs';

export class InputRefused extends Error {
  constructor(code, detail) { super(`public input refused: ${code}${detail ? ` (${detail})` : ''}`); this.name = 'InputRefused'; this.code = code; }
}

const KNOWN_ROUTES = ['collector', 'desk-bundle', 'fixture', 'config'];
const FILE_ROUTES = ['fixture', 'config'];
const sha256 = b => createHash('sha256').update(b).digest('hex');

export function loadManifest(repoRoot = REPO_ROOT) {
  let m;
  try { m = JSON.parse(readFileSync(nodePath.join(repoRoot, 'config/public-input-manifest.json'), 'utf8')); } catch { throw new InputRefused('manifest-unreadable'); }
  if (!m || m.version !== 2 || !Array.isArray(m.routes) || !Array.isArray(m.inputs)) throw new InputRefused('manifest-malformed');
  if (m.routes.some(r => !KNOWN_ROUTES.includes(r))) throw new InputRefused('manifest-unknown-route');
  for (const r of m.inputs) {
    if (typeof r.path !== 'string' || !r.path || nodePath.isAbsolute(r.path) || /(^|[\\/])\.\.([\\/]|$)/.test(r.path) || /[*?]/.test(r.path)) throw new InputRefused('manifest-input-not-an-explicit-relative-file');
    if (!FILE_ROUTES.includes(r.route) || !m.routes.includes(r.route)) throw new InputRefused('manifest-input-route');
    if (typeof r.kind !== 'string' || !r.kind) throw new InputRefused('manifest-input-kind');
  }
  return m;
}

// The real path of an allow-listed input, after every check. Returns { real, entry }.
function resolveInput(ctx, path, route, kind, manifest) {
  if (typeof path !== 'string' || !path) throw new InputRefused('no-path');
  let real;
  try { real = canonicalPath(path, { platform: ctx.platform }); } catch (e) { if (e instanceof PathRefused) throw new InputRefused(e.code); throw e; }
  const home = personalHomeOf(path, { platform: ctx.platform });
  if (home) throw new InputRefused('under-a-personal-home', home.refused || '');
  const entry = manifest.inputs.find(r => r.route === route && r.kind === kind && compareKey(canonicalPath(nodePath.join(ctx.repoRoot, r.path), { platform: ctx.platform }), ctx.platform) === compareKey(real, ctx.platform));
  if (!entry) throw new InputRefused('not-an-allow-listed-input', `${route}/${kind}`);
  // The listed file must sit where it is listed: its real path is the repository root plus the listed path, with no link or junction on the way.
  const listed = nodePath.join(ctx.repoRoot, entry.path);
  if (compareKey(listed, ctx.platform) !== compareKey(real, ctx.platform) || hasLinkBelow(ctx.repoRoot, listed, { platform: ctx.platform })) throw new InputRefused('input-redirected-by-a-link', entry.path);
  return { real, entry };
}

const refuseStamp = obj => {
  if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    if (obj.product === 'personal' || obj.homeId !== undefined) throw new StampRefused('personal-stamp', 'public input');
    if (obj.product !== undefined && obj.product !== 'public') throw new StampRefused('wrong-product', 'public input');
  }
};

// Load an allow-listed JSON input. The returned object is the one parsed here. A register is recorded as trusted; a state is trusted as
// pre-P1 (unstamped) or Public-stamped Public state, never otherwise.
export function loadPublicJson(ctx, { path, kind, route = 'config', manifest } = {}) {
  if (!ctx || ctx.product !== 'public') throw new InputRefused('not-a-public-context');
  const m = manifest || loadManifest(ctx.repoRoot);
  if (!FILE_ROUTES.includes(route) || !m.routes.includes(route)) throw new InputRefused('unknown-route', String(route));
  const { real } = resolveInput(ctx, path, route, kind, m);
  let obj; try { obj = JSON.parse(readFileSync(real, 'utf8')); } catch { throw new InputRefused('input-unreadable'); }
  refuseStamp(obj);
  if (kind === 'register') trustRegister(obj);
  if (kind === 'fixture-state') trustState(obj, 'public');
  return obj;
}

// Load an allow-listed fixture module (the fictional world). Its register export is recorded as trusted.
export async function loadPublicModule(ctx, { path, kind = 'fixture-world', manifest } = {}) {
  if (!ctx || ctx.product !== 'public') throw new InputRefused('not-a-public-context');
  const m = manifest || loadManifest(ctx.repoRoot);
  const { real } = resolveInput(ctx, path, 'fixture', kind, m);
  const mod = await import(pathToFileURL(real).href);
  if (kind === 'fixture-world' && mod.register) trustRegister(mod.register);
  return mod;
}

// Run a desk bundle through the real verifier and return a token bound to those exact bytes. The existing protocol is untouched.
export function verifyDeskBundle(ctx, input) {
  if (!ctx || ctx.product !== 'public') throw new InputRefused('not-a-public-context');
  const r = acceptBundle(input);
  if (!r.ok) return r;
  return { ...r, token: sealBundleResult(sha256(input.bundleBytes)) };
}

export function admitPublicInput(ctx, { route, path, kind, artefact, bundleToken, bundleBytes, manifest } = {}) {
  if (!ctx || ctx.product !== 'public') throw new InputRefused('not-a-public-context');
  const m = manifest || loadManifest(ctx.repoRoot);
  if (!KNOWN_ROUTES.includes(route) || !m.routes.includes(route)) throw new InputRefused('unknown-route', String(route));
  if (route === 'collector') {
    if (!isTrustedState(artefact, 'public')) throw new InputRefused('not-trusted-public-state', 'not produced from trusted input by the Public collector, or changed since');
  } else if (route === 'desk-bundle') {
    const want = bundleTokenDigest(bundleToken);
    const bytesOk = Buffer.isBuffer(bundleBytes) || bundleBytes instanceof Uint8Array;
    if (!want || !bytesOk || sha256(bundleBytes) !== want) throw new InputRefused('bundle-not-verified');
  } else {
    const { real } = resolveInput(ctx, path, route, kind, m);
    // An in-memory object offered with its path must BE that file's content, not some other object.
    if (artefact !== undefined) {
      let onDisk; try { onDisk = JSON.parse(readFileSync(real, 'utf8')); } catch { throw new InputRefused('input-unreadable'); }
      if (JSON.stringify(onDisk) !== JSON.stringify(artefact)) throw new InputRefused('object-not-from-input');
    }
  }
  refuseStamp(artefact);
  return { ok: true, route, kind };
}

// The register a Public build uses must itself have come through the intake.
export function admitPublicRegister(ctx, register) {
  if (!ctx || ctx.product !== 'public') throw new InputRefused('not-a-public-context');
  if (!isTrustedRegister(register)) throw new InputRefused('register-not-from-trusted-input');
  return register;
}

// For Public command-line tools that take a path argument: refuse a path under a Personal home. Cheap and always on.
export function refusePersonalPath(p, opts = {}) {
  const h = personalHomeOf(p, opts);
  if (h) throw new InputRefused('under-a-personal-home', h.refused || '');
  return p;
}
