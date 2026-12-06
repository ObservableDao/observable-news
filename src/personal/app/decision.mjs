// The decisions a stored or generated artefact depends on, as one digest: every source's reviewed configuration (permissions, scope limits and
// hosts, attribution, conditions, evidence and its dates), the effective capabilities on the date, the subscriptions, and the person's
// deletion epoch. Anything that could change what may be kept or shown changes it. A generation is current only if it was MADE under the same
// digest as the one now in force; a digest is never recomputed for an old generation and attached to it.
import { createHash } from 'node:crypto';
import { capsOf } from './register.mjs';

const stable = v => Array.isArray(v) ? v.map(stable) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, stable(v[k])])) : v;
export function decisionDigest(cfg, user, asOf) {
  const subs = Object.keys(user.subscriptions || {}).filter(k => user.subscriptions[k] === true).sort();
  // P4: topic levels change what is shown first, so a changed level makes the running generation stale and it is rebuilt. Only when set, so a home
  // with no preferences keeps the digest it always had.
  const prefs = user.preferences && user.preferences.topics && Object.keys(user.preferences.topics).length ? { prefs: stable(user.preferences.topics) } : {};
  const payload = stable({ sources: cfg.sources, publicRecords: cfg.publicRecords || [], caps: capsOf(cfg, asOf), subs, epoch: user.epoch || 0, ...prefs });
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 20);
}
