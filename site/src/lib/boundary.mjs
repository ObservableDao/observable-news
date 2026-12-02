// The final website boundary: the snapshot the site is built from must be the one this build expects, and must have been sealed by the
// build for that product. This file is plain JavaScript with no imports other than Node's crypto, so the site (site/src/lib/data.ts), the
// snapshot writer (scripts/build-site-data.mjs) and the checks all use the same code; the site imports only from inside site/.
// The expected product is a tracked file, expected-product.json ("public"), not an environment variable: nothing in the environment can turn a
// Public build into a Personal one. The Personal build (P3) writes its own expected-product.json inside its isolated workspace copy.
// The seal is a digest over the snapshot's canonical form. It is evidence that the file passed through the build step for its product, and
// it catches a hand-placed, copied or relabelled snapshot; it is not a defence against code that chooses to forge it.
import { createHash } from 'node:crypto';

export const SEALS = { public: 'observable-public-build', personal: 'observable-personal-build' };

// The digest is taken over the snapshot's own JSON serialisation without the seal. JSON.parse keeps key order and JSON.stringify is deterministic,
// so a snapshot written by the build and read back by the site serialises to the same string; this is several times cheaper than a recursive
// canonical form on a snapshot of tens of megabytes, which matters because the site, the checks and the writer each verify it.
const digestOf = snap => { const { seal, ...rest } = snap; return createHash('sha256').update(JSON.stringify(rest)).digest('hex'); };

export function sealSnapshot(snap, by) {
  if (by !== SEALS[snap.product]) throw new Error(`a ${snap.product} snapshot is sealed by ${SEALS[snap.product]}, not ${by}`);
  snap.seal = { by, digest: digestOf(snap) };
  return snap;
}

// Returns a list of problems; empty means the snapshot is what this build expects.
export function snapshotBoundaryProblems(snap, expected = 'public') {
  const P = [];
  if (!snap || typeof snap !== 'object') return ['no snapshot'];
  if (expected !== 'public' && expected !== 'personal') return [`unknown expected product ${expected}`];
  if (snap.product === undefined) P.push('snapshot is unstamped');
  else if (snap.product !== expected) P.push(`snapshot is for ${snap.product}, this build is ${expected}`);
  if (expected === 'public' && snap.homeId !== undefined) P.push('a public snapshot carries personal home metadata');
  if (expected === 'personal' && (typeof snap.homeId !== 'string' || !snap.homeId)) P.push('a personal snapshot names no home');
  if (!snap.seal || snap.seal.by !== SEALS[expected]) P.push(`snapshot is not sealed by ${SEALS[expected]} (it did not come through that build)`);
  else if (snap.seal.digest !== digestOf(snap)) P.push('snapshot seal does not match its content');
  return P;
}

export function assertSnapshotBoundary(snap, expected = 'public') {
  const p = snapshotBoundaryProblems(snap, expected);
  if (p.length) throw new Error(`site boundary refused the snapshot: ${p.join('; ')}`);
  return snap;
}
