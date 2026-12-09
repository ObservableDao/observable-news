// P5A item B: item-level restrictions in Observable Personal.
//
// A permission recorded for a feed says what may be done with the feed as a whole. A publisher's terms can exclude some of what a feed carries
// (third-party material, restricted items), and a source-level permission cannot grant what such an exception withholds. Each source therefore
// carries one reviewed declaration in its scope:
//
//   itemRestrictions: { mode: 'none-declared' | 'policy-required', basis: '<where the reviewer established it, and when>' }
//
//   none-declared    the reviewer established that the permission applies to every item the reviewed feed carries.
//   policy-required  some items may be restricted. The source is unusable (every purpose is not effective) unless the home holds an item policy for
//                    it (config/item-policy.json, the A4 format of src/ingest/item-policy.mjs), every profile of it is in date, and at least one
//                    profile allows. Then each item is decided by the A4 rules: an item whose organisation is unknown, unmatched, excluded or
//                    unevidenced is dropped before anything is stored, shown or counted; a profile can only narrow, never widen.
//
// A live (non-fictional) configuration must declare one for every source: an undeclared source is refused outright, because unknown restrictions
// fail closed. The default of every caller that has not loaded a policy is that a policy-required source is unavailable.
import { createHash } from 'node:crypto';
import { loadItemPolicy, NO_ITEM_POLICY } from '../ingest/item-policy.mjs';

export const RESTRICTION_MODES = Object.freeze(['none-declared', 'policy-required']);
export const restrictionOf = s => (s && s.scope && s.scope.itemRestrictions) || null;
export const needsItemPolicy = s => { const r = restrictionOf(s); return !!r && r.mode === 'policy-required'; };

// Compile the home's item policy against the configuration. Throws on anything not understood (the configuration then cannot be used at all).
export function compileItemPolicy(raw, cfg, makeError) {
  const fail = (code, detail) => { throw makeError(code, detail); };
  if (raw === null || raw === undefined) return { policy: NO_ITEM_POLICY, digest: null, ready: (id) => false };
  let policy;
  try { policy = loadItemPolicy(raw, { sources: cfg.sources.map(s => ({ id: s.id })) }); } catch (e) { fail('item-policy-invalid', String(e.message).split('\n')[0]); }
  const byId = new Map(cfg.sources.map(s => [s.id, s]));
  for (const id of policy.sources.keys()) if (!needsItemPolicy(byId.get(id))) fail('item-policy-for-a-source-that-does-not-require-one', id);
  const digest = createHash('sha256').update(JSON.stringify(raw)).digest('hex').slice(0, 20);
  const ready = (id, asOf) => {
    const e = policy.sources.get(id);
    if (!e || !e.resolved || !e.profiles.some(p => p.action === 'allow')) return false;
    return !e.profiles.some(p => (p.expires && asOf > p.expires) || (p.evidence && p.evidence.reviewedAt && p.evidence.reviewedAt > asOf));   // any lapsed or not-yet-reviewed profile blocks the whole source
  };
  return { policy, digest, ready };
}
