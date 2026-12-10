// P5B corrective: item-level provenance and item-level narrowing in Observable Personal.
//
// A source whose reviewed restriction mode is `policy-required` (item-restrictions.mjs) may keep or show an item only as far as the item's OWN
// applicable permission allows: the organisation the item names, matched exactly against the home's item policy, decides it (the Public A4 rules,
// src/ingest/item-policy.mjs, are reused unchanged: decideItem, mayGroup). Deciding once, when an item is collected, is not enough: the policy can
// change after an item is kept, and a retained item must follow the CURRENT decision, with no grace period (the 14-day retention limit is a
// ceiling for what is allowed, never a delay for what has been withdrawn).
//
// So a retained item of such a source carries the MINIMUM it needs to be decided again, and nothing else:
//   org      the organisation value(s) the item named, exactly as the policy matched them (normalised). These are the policy's own match values
//            (a reviewer wrote them into the profile), not free publisher text.
//   orgFrom  how they were read (the policy's selector: "author" or "category:<prefix>"), so a value read one way is never evidence for a policy
//            that reads another.
// Nothing here is a permission. A record of a policy-required source with no usable provenance (an old record, a migration that did not carry it,
// a damaged file) cannot be decided and is removed: unknown fails closed. A record of any other source carries none, and any found is removed.
import { decideItem, mayGroup } from '../ingest/item-policy.mjs';
import { needsItemPolicy } from './item-restrictions.mjs';

const nonEmptyStrings = v => Array.isArray(v) && v.length > 0 && v.every(x => typeof x === 'string' && x.trim() !== '');
export const hasProvenance = rec => !!rec && nonEmptyStrings(rec.org) && typeof rec.orgFrom === 'string' && rec.orgFrom !== '';

// The structural rule the persistence guard applies to every stored record (recordProblems): a policy-required source's record must carry
// provenance, and any other source's must not.
export function provenanceProblem(rec, source) {
  if (needsItemPolicy(source)) return hasProvenance(rec) ? null : 'item-provenance-missing';
  return rec && (rec.org !== undefined || rec.orgFrom !== undefined) ? 'item-provenance-not-needed' : null;
}

// What an allowing decision lets a stored record carry (a copy, never the decision's own arrays).
export const provenanceOf = decision => ({ org: [...decision.org], orgFrom: decision.orgFrom });

// What a stored record may keep under an item's narrowed rights (a decideItem result's `rights`). Returns { drop: reason } or { rec }. Only ever removes.
//   fetch      not confirmed: the item may not be used at all.
//   headline   not confirmed: Personal keeps a story as its headline and link, so there is nothing left to keep: the item goes.
//   excerpt    not confirmed: the excerpt goes.
//   group      not every prerequisite of grouping (fetch, analyse, group) confirmed: no fingerprint, no group.
//   analyse    not confirmed: no category, no analysis.
export function narrowStored(rec, rights) {
  if (!rights || rights.fetch !== 'confirmed') return { drop: 'item-fetch-not-permitted' };
  if (rights.headline !== 'confirmed') return { drop: 'item-headline-not-permitted' };
  const out = { ...rec };
  if (rights.excerpt !== 'confirmed') out.excerpt = null;
  if (!mayGroup(rights)) { out.fingerprint = null; out.group = null; }
  if (rights.analyse !== 'confirmed') { out.category = null; out.derived = null; }
  return { rec: out };
}

// The decision for one stored record against the CURRENT policy and permissions. `regSource` is the register-shaped source the Personal permissions
// derive (derivedSource); `policy` is the compiled item policy. Returns { drop } or { rec, changed, decision }. A record of a source that needs no item
// policy keeps its source-level rights and loses any provenance it should not hold.
export function decideStored(rec, source, regSource, policy, now) {
  if (!needsItemPolicy(source)) {
    if (rec.org === undefined && rec.orgFrom === undefined) return { rec, changed: false, decision: null };
    const { org, orgFrom, ...rest } = rec; return { rec: rest, changed: true, decision: null };
  }
  if (!policy || !policy.sources.has(source.id)) return { drop: 'item-policy-missing' };
  if (!hasProvenance(rec)) return { drop: 'item-provenance-missing' };
  const d = decideItem({ source: regSource, org: rec.org, orgFrom: rec.orgFrom, policy, now });
  if (d.decision !== 'allow') return { drop: d.reason };
  const n = narrowStored(rec, d.rights); if (n.drop) return { drop: n.drop };
  const same = ['excerpt', 'fingerprint', 'group', 'category', 'derived'].every(k => n.rec[k] === rec[k]);
  return { rec: n.rec, changed: !same, decision: d };
}

// The same decision for a reading-only (transient) story, which is never written anywhere: it lives in the interface's memory and is decided again on
// time the interface's state is recomputed (server.mjs, reconcile: whenever the configuration, user choices, item policy or fetch state change, by content) against the CURRENT policy. It carries its provenance (org, orgFrom) in memory for that purpose only. Returns the story as it may be
// shown now, or null: excluded, no longer allowed a headline, or (for a policy-required source) no usable provenance or no policy. The excerpt goes
// when the item's own rights no longer allow it. Nothing is ever added back: the result only removes.
export function decideTransient(x, source, regSource, policy, now) {
  if (!needsItemPolicy(source)) { if (x.org === undefined && x.orgFrom === undefined) return x; const { org, orgFrom, ...rest } = x; return rest; }
  if (!policy || !policy.sources.has(source.id) || !hasProvenance(x)) return null;
  const d = decideItem({ source: regSource, org: x.org, orgFrom: x.orgFrom, policy, now });
  if (d.decision !== 'allow' || d.rights.fetch !== 'confirmed' || d.rights.headline !== 'confirmed') return null;
  return d.rights.excerpt === 'confirmed' ? x : { ...x, excerpt: null };
}
