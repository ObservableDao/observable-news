// Eligibility with item-level permissions (M2A step A4).
//
// A feed under an item policy contributes to a purpose only through profiles that can currently let items through. A
// source whose organisation field is unresolved, or that has no evidenced allowing profile, contributes NOTHING: its
// source-level rights say what the feed may be used for in general, not that any item in it may be. This is the one place
// that says so, used by coverage() (the launch gate) and readiness() (the report), so neither can drift from the other.
// With no policy (the default) behaviour is exactly as before.
import { PURPOSES, eligibleFor } from './eligibility.mjs';
import { itemPolicyStatus } from '../ingest/item-policy.mjs';

// POTENTIAL eligibility: whether the policy lets this source take part in `purpose` on `asOf` through at least one profile.
// ONE usable profile must hold every prerequisite right of the purpose; rights of different organisations are never combined
// into a purpose that no single profile permits. It does not show that items are actually available: that is decided item by
// item at collection time.
export function eligibleWithPolicy(s, purpose, itemPolicy = null, asOf = Date.now()) {
  if (!eligibleFor(s, purpose)) return false;
  const st = itemPolicyStatus(s, itemPolicy, asOf);
  if (!st.required) return true;
  return st.organisationResolved && st.profiles.some(p => PURPOSES[purpose].requires.every(r => p.rights[r] === 'confirmed'));
}
export { itemPolicyStatus };
