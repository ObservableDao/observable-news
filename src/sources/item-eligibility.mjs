// Eligibility with item-level permissions (M2A step A4).
//
// A feed under an item policy contributes to a purpose only through profiles that can currently let items through. A
// source whose organisation field is unresolved, or that has no evidenced allowing profile, contributes NOTHING: its
// source-level rights say what the feed may be used for in general, not that any item in it may be. This is the one place
// that says so, used by coverage() (the launch gate) and readiness() (the report), so neither can drift from the other.
// With no policy (the default) behaviour is exactly as before.
import { PURPOSES, eligibleFor } from './eligibility.mjs';
import { itemPolicyStatus } from '../ingest/item-policy.mjs';

export function eligibleWithPolicy(s, purpose, itemPolicy = null) {
  if (!eligibleFor(s, purpose)) return false;
  const st = itemPolicyStatus(s, itemPolicy);
  if (!st.required) return true;
  return st.organisationResolved && st.allowingProfiles > 0 && PURPOSES[purpose].requires.every(r => st.rights[r] === 'confirmed');
}
export { itemPolicyStatus };
