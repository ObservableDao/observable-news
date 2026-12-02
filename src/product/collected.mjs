// The in-memory trust registry for the PUBLIC pipeline. Trust is conferred only by code in this process, by object identity, so a file or a
// caller-supplied label cannot create it:
//   * emptyState() issues a fresh state (trusted, with the stamp it was asked for);
//   * collect() keeps trust only if its INPUT state was already trusted (and, for Public, its register was loaded through the intake);
//   * the intake (intake.mjs) trusts a state or register it loaded itself from an allow-listed input.
// A trusted state carries a digest of the provenance-bearing parts of its records (id, source, url, title, fingerprint, time, and the group
// ids), taken when trust was conferred, and re-checked whenever trust is relied on. Records inserted or changed afterwards, for example
// Personal-derived records put into trusted state, make the digest differ and the state stops being trusted.
// Threat model: accidental cross-product contamination, untrusted input files and unsupported import paths. It does not defend against
// code running in this process, or a maintainer who rewrites the application.
import { createHash } from 'node:crypto';

const states = new WeakMap();      // state -> { product, digest }
const registers = new WeakSet();   // registers loaded through the intake
const tokens = new WeakMap();      // desk-bundle verification token -> sha256 of the verified bytes

export function stateDigest(state) {
  const h = createHash('sha256');
  h.update(`${state.product ?? ''}|${state.homeId ?? ''}|${state.version ?? ''}|${state.nextGroupId ?? ''}\n`);
  let buf = [];
  const flush = () => { if (buf.length) { h.update(buf.join('\n')); buf = []; } };
  for (const [k, r] of Object.entries(state.items || {})) {
    buf.push(`${k}\t${r.id}\t${r.sourceId}\t${r.url}\t${r.title}\t${r.sh}\t${r.publishedAt}\t${r.groupId}\t${r.ownerGroup}`);
    if (buf.length >= 2000) flush();
  }
  flush();
  for (const [k, g] of Object.entries(state.groups || {})) buf.push(`${k}\t${g.itemCount}\t${g.firstSeen}`);
  h.update(`G\n${buf.join('\n')}\nS\n${Object.keys(state.sources || {}).join(',')}\nQ\n${Object.keys(state.quarantine || {}).length}`);
  return h.digest('hex');
}

export function trustState(state, product) { if (state && typeof state === 'object') states.set(state, { product, digest: stateDigest(state) }); return state; }
export function isTrustedState(state, product) {
  const t = state && typeof state === 'object' ? states.get(state) : undefined;
  return !!t && t.product === product && t.digest === stateDigest(state);
}
export const trustRegister = reg => { if (reg && typeof reg === 'object') registers.add(reg); return reg; };
export const isTrustedRegister = reg => !!reg && typeof reg === 'object' && registers.has(reg);

export const sealBundleResult = (bytesSha256) => { const t = Object.freeze({}); tokens.set(t, bytesSha256); return t; };
export const bundleTokenDigest = t => (t && typeof t === 'object' ? tokens.get(t) : undefined);
