// Source readiness: how many sources are at each distinct stage, counted separately and never
// inferred from one another. A feed that exists, is public or is free of an explicit prohibition
// tells us nothing about rights, so every rights figure comes only from the register's recorded
// status for that right. Thresholds and the definition of "active" come from coverage-policy.mjs,
// the same module the register gate uses.
//
// Stages (each its own list):
//   candidate              registered in config/sources.json (audited or proposed, rights may be pending)
//   accessible             a verified feed, and the last check did not find it blocked, moved or missing
//   activity state         unchecked | verified-inactive | active-undated | historical-active | recently-verified-active
//   eligibility            per PURPOSE, every prerequisite right confirmed AND its evidence in hand
//   research candidates    config/source-candidates.json: not registered, not counted in any figure above
//
// Rights have four distinct states and the report never merges them: confirmed, pending,
// not-permitted, absent (the register has no such right for that source).
import { coverage, RIGHTS } from './register.mjs';
import { COVERAGE_POLICY, ACTIVITY_STATES, activityState, today } from './coverage-policy.mjs';

// `evaluate` is proposed (docs/evaluation/EVALUATE-RIGHT-PROPOSAL.md), not yet a register right, so it is
// "absent" for every source until the schema changes.
export const REPORTED_RIGHTS = [...RIGHTS, 'evaluate'];
export const RIGHT_STATES = ['confirmed', 'pending', 'not-permitted', 'absent'];

// A purpose is permitted only when EVERY prerequisite right is confirmed and each has evidence.
// Evaluation is never implied by grouping, display, excerpts or fetch, and it does not imply
// summarisation, AI training or redistribution (none of those is a register right).
export const PURPOSES = {
  display:    { label: 'Public display of headlines', requires: ['fetch', 'headline'] },
  excerpts:   { label: 'Public excerpts', requires: ['fetch', 'headline', 'excerpt'] },
  grouping:   { label: 'Automatic grouping', requires: ['fetch', 'analyse', 'group'] },
  evaluation: { label: 'Independent evaluation', requires: ['fetch', 'analyse', 'group', 'evaluate'] },
};
export const NOT_RECORDED = {
  summarisation: 'not a register right',
  'ai-training': 'not a register right; evaluation does not imply it',
  'dataset-redistribution': 'not a register right; evaluation does not imply it',
};
const DOWN = new Set(['blocked', 'moved', 'not-found']);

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

export function readiness(reg, taxonomy = null, { candidates = null, asOf = today() } = {}) {
  const S = reg.sources;
  const ids = f => S.filter(f).map(s => s.id);
  const op = s => (s.operational && s.operational.status) || 'unchecked';
  const feed = s => (s.feeds || []).some(f => f.verified);
  const accessible = s => feed(s) && !DOWN.has(op(s));
  const independent = s => s.sourceType === 'independent-news';
  const owners = list => new Set(S.filter(s => list.includes(s.id)).map(s => s.ownerGroup)).size;
  const act = new Map(S.map(s => [s.id, activityState(s, asOf)]));
  const state = s => act.get(s.id).state;
  const eligible = (purpose, s) => purposeStatus(s, purpose).eligible;

  const byRightState = Object.fromEntries(REPORTED_RIGHTS.map(r => [r, Object.fromEntries(RIGHT_STATES.map(st => [st, ids(s => rightState(s, r) === st).length]))]));
  const purposes = Object.fromEntries(Object.keys(PURPOSES).map(p => {
    const need = PURPOSES[p].requires;
    const sts = S.map(s => ({ id: s.id, ...purposeStatus(s, p) }));
    const oneStepAway = {};
    for (const r of need) oneStepAway[r] = sts.filter(x => x.missing.length === 1 && x.missing[0].right === r).map(x => x.id);
    const blockedBy = Object.fromEntries(need.map(r => [r, Object.fromEntries([...RIGHT_STATES, 'confirmed-without-evidence'].map(st => [st, sts.filter(x => x.missing.some(m => m.right === r && (st === 'confirmed-without-evidence' ? m.state === 'confirmed' : m.state === st))).length]))]));
    return [p, { requires: need, eligible: sts.filter(x => x.eligible).map(x => x.id), oneStepAway, blockedBy }];
  }));

  const launchEligible = s => eligible('display', s) && act.get(s.id).active;
  const stages = {
    candidate: ids(() => true),
    accessible: ids(accessible),
    unchecked: ids(s => state(s) === 'unchecked'),
    notAccessible: ids(s => DOWN.has(op(s)) || (!feed(s) && op(s) !== 'unchecked')),
    pipelineRightsConfirmed: ids(s => ['fetch', 'analyse', 'group', 'headline'].every(r => rightState(s, r) === 'confirmed')),
    headlineRightConfirmed: ids(s => rightState(s, 'headline') === 'confirmed'),
    displayPermitted: purposes.display.eligible,
    groupingPermitted: purposes.grouping.eligible,
    excerptsPermitted: purposes.excerpts.eligible,
    evaluationPermitted: purposes.evaluation.eligible,
    recordedActive: ids(s => op(s) === 'active'),
    recentlyVerifiedActive: ids(s => state(s) === 'recently-verified-active'),
    rightsConfirmedAndActive: ids(launchEligible),
    rightsConfirmedNotActive: ids(s => eligible('display', s) && !act.get(s.id).active),
    activeButRightsPending: ids(s => act.get(s.id).active && !eligible('display', s)),
  };
  const activity = Object.fromEntries(ACTIVITY_STATES.map(st => [st, ids(s => state(s) === st)]));

  const gateStrict = coverage(reg, { strict: true }), gateActive = coverage(reg, { strict: true, operational: true, asOf });
  const indep = {
    candidates: owners(ids(independent)),
    headlineConfirmed: gateStrict.independent.organisations,
    headlineConfirmedAndActive: gateActive.independent.organisations,
    needed: COVERAGE_POLICY.independentOrganisations,
    activeNeeded: COVERAGE_POLICY.activeIndependentOrganisations,
    groupingPermitted: owners(ids(s => independent(s) && eligible('grouping', s))),
    evaluationPermitted: owners(ids(s => independent(s) && eligible('evaluation', s))),
  };

  // Research candidates are kept entirely apart. They are never counted in a stage, a purpose or a gate.
  let research = null;
  if (candidates) {
    const regIds = new Set(S.map(s => s.id)), regOwners = new Map(S.map(s => [s.ownerGroup, s.id]));
    const list = candidates.candidates || [];
    const overlap = list.filter(c => regIds.has(c.id)).map(c => c.id);
    const unregistered = list.filter(c => !regIds.has(c.id));
    const tally = f => unregistered.reduce((m, c) => { for (const k of [].concat(f(c))) m[k] = (m[k] || 0) + 1; return m; }, {});
    research = {
      total: list.length, unregistered: unregistered.length,
      overlapWithRegister: overlap,
      sameOwnerAsRegistered: unregistered.filter(c => regOwners.has(c.ownerGroup)).map(c => ({ id: c.id, owner: c.ownerGroup, registeredSource: regOwners.get(c.ownerGroup) })),
      byStatus: tally(c => c.status), byKind: tally(c => c.kind), bySection: tally(c => c.sections),
      independentNewsUnregistered: unregistered.filter(c => c.kind === 'independent-news').length,
      countedInAnyFigureAbove: 0,
    };
  }

  const launch = taxonomy ? Object.keys(taxonomy.launchSections || {}) : [];
  const sections = [...new Set([...(reg.sections || []), ...launch])].map(sec => {
    const inSec = S.filter(s => (s.sections || []).includes(sec));
    const done = f => inSec.filter(f).map(s => s.id);
    return { section: sec, inRegister: (reg.sections || []).includes(sec), candidates: inSec.length, accessible: done(accessible).length,
      rightsConfirmed: done(s => eligible('display', s)).length, active: done(s => act.get(s.id).active).length, rightsConfirmedAndActive: done(launchEligible).length,
      independentOwnersConfirmed: new Set(inSec.filter(s => independent(s) && eligible('display', s)).map(s => s.ownerGroup)).size,
      groupingPermitted: done(s => eligible('grouping', s)).length, evaluationPermitted: done(s => eligible('evaluation', s)).length,
      pending: done(s => rightState(s, 'headline') === 'pending').length,
      researchCandidates: research ? (candidates.candidates || []).filter(c => !S.some(x => x.id === c.id) && (c.sections || []).includes(sec)).length : null };
  });

  const sources = S.map(s => ({ id: s.id, type: s.sourceType, owner: s.ownerGroup, sections: s.sections, feed: feed(s), operational: op(s), activity: act.get(s.id),
    rights: Object.fromEntries(REPORTED_RIGHTS.map(r => [r, rightState(s, r)])), termsArchived: !!(s.evidence && s.evidence.termsArchive && s.evidence.termsArchive.status === 'archived'),
    eligible: Object.fromEntries(Object.keys(PURPOSES).map(p => [p, eligible(p, s)])), launchEligible: launchEligible(s) }));

  return { registerVersion: reg.version, asOf, policy: COVERAGE_POLICY, counts: Object.fromEntries(Object.entries(stages).map(([k, v]) => [k, v.length])), stages,
    activity, activityCounts: Object.fromEntries(ACTIVITY_STATES.map(st => [st, activity[st].length])), byRightState, purposes, independent: indep,
    gate: { headline: gateStrict.gate, headlineAndActive: gateActive.gate }, sections, sources, research,
    notRecorded: NOT_RECORDED,
    notes: { evaluation: byRightState.evaluate.absent === S.length ? 'The register has no evaluate right yet, so it is absent for every source and no source is permitted for evaluation.' : 'An evaluate right is recorded for some sources.' } };
}
