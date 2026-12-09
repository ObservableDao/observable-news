// The decisions a stored or generated artefact depends on, as one digest: every source's reviewed configuration (permissions, scope limits and
// hosts, attribution, conditions, evidence and its dates), the effective capabilities on the date, the subscriptions, and the person's
// deletion epoch. Anything that could change what may be kept or shown changes it. A generation is current only if it was MADE under the same
// digest as the one now in force; a digest is never recomputed for an old generation and attached to it.
import { createHash } from 'node:crypto';
import { capsOf } from './register.mjs';

const stable = v => Array.isArray(v) ? v.map(stable) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, stable(v[k])])) : v;
// `withPreferences: false` gives the digest of what may be KEPT OR SHOWN at all (permissions, scope, subscriptions, deletion epoch). Topic levels only
// change the order and prominence of stories that are already permitted, so they are in the full digest (a generation made under other levels is
// out of date and is rebuilt) but not in this one (it is not withdrawn: what it shows is still permitted).
export function decisionDigest(cfg, user, asOf, { withPreferences = true } = {}) {
  const subs = Object.keys(user.subscriptions || {}).filter(k => user.subscriptions[k] === true).sort();
  // P4: topic levels change what is shown first, so a changed level makes the running generation stale and it is rebuilt. Only when set, so a home
  // with no preferences keeps the digest it always had.
  const prefs = withPreferences && user.preferences && user.preferences.topics && Object.keys(user.preferences.topics).length ? { prefs: stable(user.preferences.topics) } : {};
  const payload = stable({ sources: cfg.sources, publicRecords: cfg.publicRecords || [], caps: capsOf(cfg, asOf), subs, epoch: user.epoch || 0, ...(cfg.itemPolicyDigest ? { itemPolicy: cfg.itemPolicyDigest } : {}), ...prefs });
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 20);
}
