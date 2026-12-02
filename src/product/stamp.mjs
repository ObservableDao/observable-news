// Product stamps. A stamp is DEFENCE IN DEPTH, not proof of where an artefact came from: anyone can write "public" into a file. The
// rule that keeps Public clean is that Public inputs come only from trusted roots and verified routes (intake.mjs); the stamp then
// catches mistakes, such as a Personal artefact handed to a Public loader, and fails closed on them.
export class StampRefused extends Error {
  constructor(code, what) { super(`${what}: ${code}`); this.name = 'StampRefused'; this.code = code; }
}

export const stampOf = ctx => ctx.stamp();

// requireStamp(artefact, stamp, what): the artefact's own stamp equals `stamp` ({ product } or { product, homeId }).
// An UNSTAMPED artefact is an error, with one deliberate exception: state written before P1 has no stamp, and Public keeps reading it
// (stored Public state stays compatible). `legacyPublic` allows exactly that and only for the public product; Personal has no legacy
// and always requires its stamp. An unstamped artefact is also still subject to the intake rules, which do not look at stamps.
export function requireStamp(artefact, stamp, what = 'artefact', { legacyPublic = false } = {}) {
  if (!artefact || typeof artefact !== 'object') throw new StampRefused('not-an-object', what);
  const p = artefact.product;
  if (p === undefined && legacyPublic && stamp.product === 'public' && artefact.homeId === undefined) return artefact;
  if (p === undefined) throw new StampRefused('unstamped', what);
  if (p !== stamp.product) throw new StampRefused(`wrong-product-${String(p).slice(0, 20)}`, what);
  if ((artefact.homeId ?? null) !== (stamp.homeId ?? null)) throw new StampRefused(stamp.homeId ? 'wrong-home' : 'unexpected-home', what);
  return artefact;
}

// requireProduct(artefact, ctx, what): the artefact must carry exactly the stamp this context would write. Unstamped, stamped for
// the other product, or (Personal) stamped for another home is an error, never a guess.
export const requireProduct = (artefact, ctx, what = 'artefact') => requireStamp(artefact, ctx.stamp(), what);

// Public-only form used where no context is at hand (the snapshot validator): the artefact must say public and name no home.
export function isPublicStamp(a) { return !!a && a.product === 'public' && a.homeId === undefined; }
