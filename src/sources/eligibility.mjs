// One definition of "this source may take part in a purpose", used by the launch gate (coverage() in
// register.mjs) and by the readiness report (readiness.mjs). The two cannot disagree, because neither
// has a rule of its own.
//
// A purpose is permitted only when EVERY prerequisite right is confirmed AND its evidence is in hand:
// a basis, and either granted written permission or the archived terms. Rights are never inferred from
// one another, and a right with no record is "absent", which is not permission.
//
// The launch gate counts a source only if it is eligible for DISPLAY: the pipeline fetches a source only
// when its fetch right is confirmed (src/ingest/collect.mjs) and shows a headline only when its headline
// right is confirmed (src/ingest/rights.mjs). A source that is missing either, or the evidence for
// either, cannot take part in the pipeline, so it cannot be counted toward launch. Grouping, excerpt and
// evaluation eligibility are reported separately and are not part of the display gate: a source without
// the group right still displays, and is grouped by exact URL only.
export const RIGHT_STATES = ['confirmed', 'pending', 'not-permitted', 'absent'];

export const PURPOSES = {
  display:    { label: 'Public display of headlines', requires: ['fetch', 'headline'] },
  excerpts:   { label: 'Public excerpts', requires: ['fetch', 'headline', 'excerpt'] },
  grouping:   { label: 'Automatic grouping', requires: ['fetch', 'analyse', 'group'] },
  evaluation: { label: 'Independent evaluation', requires: ['fetch', 'analyse', 'group', 'evaluate'] },
};
// The purpose the launch gate is computed from.
export const GATE_PURPOSE = 'display';

export const rightState = (s, r) => (s.rights && s.rights[r] ? (RIGHT_STATES.includes(s.rights[r].status) ? s.rights[r].status : 'pending') : 'absent');

// A confirmed right needs a basis and the evidence for that basis: granted written permission, or the archived terms.
export function rightEvidenced(s, r) {
  const right = s.rights && s.rights[r];
  if (!right || right.status !== 'confirmed' || !right.basis || right.basis === 'none') return false;
  if (right.basis === 'written-permission') return !!(s.evidence && s.evidence.writtenPermission && s.evidence.writtenPermission.status === 'granted');
  return !!(s.evidence && s.evidence.termsArchive && s.evidence.termsArchive.status === 'archived');
}

export function purposeStatus(s, purpose) {
  const need = PURPOSES[purpose].requires;
  const missing = need.filter(r => !rightEvidenced(s, r)).map(r => ({ right: r, state: rightState(s, r), evidenced: rightState(s, r) === 'confirmed' ? rightEvidenced(s, r) : null }));
  return { eligible: missing.length === 0, missing };
}

export const eligibleFor = (s, purpose) => purposeStatus(s, purpose).eligible;
// The single predicate behind the launch gate.
export const gateEligible = s => eligibleFor(s, GATE_PURPOSE);
