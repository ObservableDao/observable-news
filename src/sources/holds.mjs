// Documentary holds: a small, explicit, reviewed list of source rights that are SUSPENDED in practice while a question about
// their evidence or their conditions is open. A hold is not a register change, not a permission and not a finding of
// prohibition:
//
//   * the register (config/sources.json) keeps recording what the evidence on file says (the recorded rights);
//   * config/holds.json says which of those rights Observable will not act on until the reviewed release conditions are met;
//   * the EFFECTIVE register is the recorded one with each held right treated as pending, and it is the only register the live
//     pipeline (collection, the sweep, the snapshot) and the effective readiness figures use.
//
// A hold can only narrow. It cannot confirm a right, add one, or touch evidence, so it cannot upgrade anything. It is visible to
// readiness: the report shows the recorded figures and the effective ones side by side, and lists every hold. A hold on a right
// the register already records as pending or not-permitted is redundant and rejected, so the file cannot drift from the register.
import { readFileSync } from 'node:fs';
import { RIGHTS } from './register.mjs';
import { T, ID, check } from '../content/schema.mjs';

export const HOLDS_VERSION = 1;
const HOLDABLE = [...RIGHTS, 'headline-history'];
const HOLD = T.object({
  id: ID,
  source: ID,
  rights: T.array(T.oneOf(...HOLDABLE), { min: 1, max: 8 }),
  kind: T.literal('documentary'),
  reason: T.text(600),
  evidence: T.array(T.text(200), { min: 1, max: 10 }),
  release: T.array(T.text(300), { min: 1, max: 10 }),
  recordedAt: T.date(),
  reviewedBy: ID,
});
const HOLDS = T.object({ _comment: T.text(600), version: T.literal(HOLDS_VERSION), holds: T.array(HOLD, { max: 50 }) });

export const NO_HOLDS = Object.freeze({ _comment: 'No holds.', version: HOLDS_VERSION, holds: Object.freeze([]) });

// reg (optional) checks each hold against the register it will be applied to.
export function validateHolds(holds, reg = null) {
  const errors = [];
  check(HOLDS, holds, '$', errors);
  if (errors.length) return { ok: false, errors };
  const ids = new Set(), pairs = new Set();
  const sources = reg ? new Map(reg.sources.map(s => [s.id, s])) : null;
  holds.holds.forEach((h, i) => {
    const at = `$.holds[${i}]`;
    if (ids.has(h.id)) errors.push(`duplicate-hold-id:${at}`); ids.add(h.id);
    if (new Set(h.rights).size !== h.rights.length) errors.push(`duplicate-right:${at}`);
    for (const r of h.rights) { const k = `${h.source}:${r}`; if (pairs.has(k)) errors.push(`right-held-twice:${at}.${r}`); pairs.add(k); }
    if (sources) {
      const s = sources.get(h.source);
      if (!s) { errors.push(`unknown-source:${at}`); return; }
      for (const r of h.rights) {
        const right = s.rights && s.rights[r];
        if (!right || right.status !== 'confirmed') errors.push(`redundant-hold:${at}.${r} (the register already records it as ${right ? right.status : 'absent'})`);
      }
    }
  });
  return { ok: errors.length === 0, errors };
}

// The effective register: a copy in which every held right is pending. Sources without a hold are returned as they are, and a
// hold naming a source the register does not contain is ignored (a test register is not affected by production holds).
// A holds object that is not valid is refused here, at the boundary every consumer goes through, so that no caller can run on a
// malformed one (and not only CI, which validates the file in the repository).
const checked = new WeakSet();
function assertValid(holds) {
  if (holds === NO_HOLDS || checked.has(holds)) return;
  const v = validateHolds(holds);
  if (!v.ok) throw new Error('holds are invalid: ' + v.errors.slice(0, 3).join('; '));
  checked.add(holds);
}
export function applyHolds(reg, holds = NO_HOLDS) {
  if (!holds || typeof holds !== 'object') throw new Error('holds are missing');
  assertValid(holds);
  if (!holds.holds.length) return reg;
  const by = new Map();
  for (const h of holds.holds) { const m = by.get(h.source) || new Map(); for (const r of h.rights) m.set(r, h.id); by.set(h.source, m); }
  return { ...reg, sources: reg.sources.map(s => {
    const m = by.get(s.id);
    if (!m) return s;
    const rights = { ...s.rights };
    for (const [r, id] of m) if (rights[r] && rights[r].status === 'confirmed') rights[r] = { ...rights[r], status: 'pending', basis: 'none', held: id };
    return { ...s, rights };
  }) };
}

// What the holds do to this register: one entry per hold, one per held right, with the recorded status beside the effective one.
export function holdReport(reg, holds = NO_HOLDS) {
  const eff = applyHolds(reg, holds), have = new Map(eff.sources.map(s => [s.id, s]));
  return holds.holds.filter(h => have.has(h.source)).map(h => ({
    id: h.id, source: h.source, kind: h.kind, reason: h.reason, recordedAt: h.recordedAt, release: h.release,
    rights: h.rights.map(r => ({ right: r, recorded: have.get(h.source).rights[r] ? (reg.sources.find(s => s.id === h.source).rights[r].status) : 'absent', effective: have.get(h.source).rights[r] ? have.get(h.source).rights[r].status : 'absent' })),
  }));
}
export const heldRightCount = (reg, holds = NO_HOLDS) => holdReport(reg, holds).reduce((n, h) => n + h.rights.filter(r => r.recorded === 'confirmed' && r.effective !== 'confirmed').length, 0);

// The production holds, config/holds.json. A missing or invalid file throws, so the pipeline stops rather than run without the
// holds. (validateHolds against the production register is a test.)
let cached = null;
export function productionHolds() {
  if (!cached) {
    const h = JSON.parse(readFileSync(new URL('../../config/holds.json', import.meta.url), 'utf8'));
    const v = validateHolds(h);
    if (!v.ok) throw new Error('config/holds.json is invalid: ' + v.errors.join('; '));
    cached = h;
  }
  return cached;
}
