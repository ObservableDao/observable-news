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
import { PURPOSES, RIGHT_STATES, rightState, rightEvidenced, purposeStatus, eligibleFor, gateEligible } from './eligibility.mjs';
import { eligibleWithPolicy, itemPolicyStatus } from './item-eligibility.mjs';
import { COVERAGE_POLICY, ACTIVITY_STATES, activityState, today } from './coverage-policy.mjs';
import { applyHolds, holdReport, NO_HOLDS } from './holds.mjs';
import { attributionProblems, creditRenderable } from './attribution.mjs';

// `evaluate` is proposed (docs/evaluation/EVALUATE-RIGHT-PROPOSAL.md), not yet a register right, so it is
// "absent" for every source until the schema changes.
export const REPORTED_RIGHTS = [...RIGHTS, 'evaluate'];
export { PURPOSES, RIGHT_STATES, rightState, rightEvidenced, purposeStatus };

export const NOT_RECORDED = {
  summarisation: 'not a register right',
  'ai-training': 'not a register right; evaluation does not imply it',
  'dataset-redistribution': 'not a register right; evaluation does not imply it',
};

// Documentary holds (holds.mjs) are reported in two figures that are never merged. Everything at the top of the report is the
// RECORDED register: what the evidence on file says, counted exactly as before. `effective` repeats the key figures for the
// register as the live pipeline sees it, with each held right treated as pending. A hold appears in `held`; with no holds the two
// agree. Recorded evidence, implementation readiness and operational activity stay separate throughout.
//
// The EFFECTIVE figures are the authoritative ones for launch: the register with holds applied, AND only sources whose required credit
// can be rendered (attribution.mjs `creditRenderable`: no requirement, or a valid block and the production credit gate open).
// `creditRendering` is that gate. The recorded figures never consider it: they report what the evidence says.
export function readiness(reg, taxonomy = null, { candidates = null, asOf = today(), itemPolicy = null, holds = NO_HOLDS, creditRendering = false, _effective = false } = {}) {
  const S = reg.sources;
  const ids = f => S.filter(f).map(s => s.id);
  const op = s => (s.operational && s.operational.status) || 'unchecked';
  const feed = s => (s.feeds || []).some(f => f.verified);
  const independent = s => s.sourceType === 'independent-news';
  const owners = list => new Set(S.filter(s => list.includes(s.id)).map(s => s.ownerGroup)).size;
  const act = new Map(S.map(s => [s.id, activityState(s, asOf)]));
  const state = s => act.get(s.id).state;
  // A feed the last check could not reach, or was refused, is not accessible. Neither is evidence of inactivity.
  const accessible = s => feed(s) && !['blocked', 'unreachable'].includes(state(s));
  // Implementation readiness (effective figures only): whatever is SHOWN (display, excerpts) needs its credit renderable.
  const ready = s => !_effective || creditRenderable(s, creditRendering);
  const SHOWN = new Set(['display', 'excerpts']);
  const eligible = (purpose, s) => (itemPolicy ? eligibleWithPolicy(s, purpose, itemPolicy, asOf) : eligibleFor(s, purpose)) && (!SHOWN.has(purpose) || ready(s));

  const byRightState = Object.fromEntries(REPORTED_RIGHTS.map(r => [r, Object.fromEntries(RIGHT_STATES.map(st => [st, ids(s => rightState(s, r) === st).length]))]));
  const purposes = Object.fromEntries(Object.keys(PURPOSES).map(p => {
    const need = PURPOSES[p].requires;
    const sts = S.map(s => { const st = purposeStatus(s, p); return { id: s.id, ...st, eligible: st.eligible && eligible(p, s) }; });
    const oneStepAway = {};
    for (const r of need) oneStepAway[r] = sts.filter(x => x.missing.length === 1 && x.missing[0].right === r).map(x => x.id);
    const blockedBy = Object.fromEntries(need.map(r => [r, Object.fromEntries([...RIGHT_STATES, 'confirmed-without-evidence'].map(st => [st, sts.filter(x => x.missing.some(m => m.right === r && (st === 'confirmed-without-evidence' ? m.state === 'confirmed' : m.state === st))).length]))]));
    return [p, { requires: need, eligible: sts.filter(x => x.eligible).map(x => x.id), oneStepAway, blockedBy }];
  }));

  const launchEligible = s => (itemPolicy ? eligibleWithPolicy(s, 'display', itemPolicy, asOf) : gateEligible(s)) && ready(s) && act.get(s.id).active; // the same predicate as the register gate
  const stages = {
    candidate: ids(() => true),
    accessible: ids(accessible),
    unchecked: ids(s => state(s) === 'unchecked'),
    notAccessible: ids(s => ['blocked', 'unreachable'].includes(state(s)) || (!feed(s) && state(s) !== 'unchecked')),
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

  const readyFor = _effective ? ready : null;
  const gateEligibleCov = coverage(reg, { asOf, itemPolicy, ready: readyFor }), gateActive = coverage(reg, { operational: true, asOf, itemPolicy, ready: readyFor }), recorded = coverage(reg, { recordedOnly: true });
  const indep = {
    candidates: owners(ids(independent)),
    headlineConfirmed: recorded.independent.organisations,          // recorded status only: informational, never the gate
    displayEligible: gateEligibleCov.independent.organisations,     // fetch + headline, evidenced: what the launch gate counts
    displayEligibleAndActive: gateActive.independent.organisations,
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
    eligible: Object.fromEntries(Object.keys(PURPOSES).map(p => [p, eligible(p, s)])), launchEligible: launchEligible(s),
    itemPolicy: itemPolicy ? (({ required, organisationResolved, allowingProfiles }) => ({ required, organisationResolved: organisationResolved ?? null, allowingProfiles: allowingProfiles ?? null }))(itemPolicyStatus(s, itemPolicy, asOf)) : null }));

  const held = holdReport(reg, holds);
  // Implementation readiness, kept apart from rights: for each source with attribution requirements, whether its block is valid and
  // whether the site can render it (the production credit gate). It narrows only the EFFECTIVE figures.
  const implementation = { creditRendering: creditRendering === true, attributed: S.filter(s => s.attribution).map(s => ({ id: s.id, requirementsValid: attributionProblems(s).length === 0, renderable: creditRenderable(s, creditRendering) })) };
  let effective = null;
  if (!_effective) {
    const e = readiness(applyHolds(reg, holds), taxonomy, { asOf, itemPolicy, creditRendering, _effective: true });
    effective = {
      basis: 'holds applied; attribution implementation considered',
      counts: { pipelineRightsConfirmed: e.counts.pipelineRightsConfirmed, headlineRightConfirmed: e.counts.headlineRightConfirmed, displayPermitted: e.counts.displayPermitted, groupingPermitted: e.counts.groupingPermitted, excerptsPermitted: e.counts.excerptsPermitted, rightsConfirmedAndActive: e.counts.rightsConfirmedAndActive, rightsConfirmedNotActive: e.counts.rightsConfirmedNotActive },
      independent: { displayEligible: e.independent.displayEligible, displayEligibleAndActive: e.independent.displayEligibleAndActive, groupingPermitted: e.independent.groupingPermitted, needed: e.independent.needed, activeNeeded: e.independent.activeNeeded },
      gate: e.gate, byRightState: e.byRightState,
      sections: e.sections.map(x => ({ section: x.section, rightsConfirmed: x.rightsConfirmed, rightsConfirmedAndActive: x.rightsConfirmedAndActive, independentOwnersConfirmed: x.independentOwnersConfirmed, groupingPermitted: x.groupingPermitted })),
      displayEligible: e.purposes.display.eligible, groupingEligible: e.purposes.grouping.eligible, excerptEligible: e.purposes.excerpts.eligible, launchEligible: e.stages.rightsConfirmedAndActive,
    };
  }
  // The authoritative launch figures: the effective ones. (`gate` below is the recorded-register figure, informational.)
  const launchFigures = effective ? { basis: 'effective', displayEligible: effective.gate.displayEligible, displayEligibleAndActive: effective.gate.displayEligibleAndActive, independentOrganisations: effective.independent.displayEligible, independentOrganisationsActive: effective.independent.displayEligibleAndActive, needed: effective.independent.needed, activeNeeded: effective.independent.activeNeeded, sections: effective.sections } : null;
  return { registerVersion: reg.version, asOf, policy: COVERAGE_POLICY, held, implementation, effective, launch: launchFigures, counts: Object.fromEntries(Object.entries(stages).map(([k, v]) => [k, v.length])), stages,
    activity, activityCounts: Object.fromEntries(ACTIVITY_STATES.map(st => [st, activity[st].length])), byRightState, purposes, independent: indep,
    gate: { displayEligible: gateEligibleCov.gate, displayEligibleAndActive: gateActive.gate }, sections, sources, research,
    notRecorded: NOT_RECORDED,
    notes: { evaluation: byRightState.evaluate.absent === S.length ? 'The register has no evaluate right yet, so it is absent for every source and no source is permitted for evaluation.' : 'An evaluate right is recorded for some sources.' } };
}
