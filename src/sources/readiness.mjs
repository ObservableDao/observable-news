// Source readiness: how many sources are at each distinct stage, counted
// separately and never inferred from one another. A feed that exists, is public
// or is free of an explicit prohibition tells us nothing about rights, so every
// rights figure comes only from the register's recorded status for that right.
//
//   candidate           registered at all (an audited or proposed source)
//   accessible          a verified feed, and the last live check did not find it
//                       blocked, moved or missing. Says nothing about rights
//   rights-confirmed    the register records the right as confirmed (counted per
//                       right; the launch gate uses the headline right)
//   active              the last live check found a feed with recent items. Says
//                       nothing about rights
//   grouping            group right confirmed, with the terms archived
//   evaluation          an evaluation permission is recorded and confirmed. The
//                       register has no such right yet, so this is 0 by definition
//   display             headline right confirmed, with the terms archived
//   excerpts            excerpt right confirmed (with its limit)
//   summarisation       not a register right: reported as not recorded, never as 0 permitted
import { coverage } from './register.mjs';

export const RIGHTS = ['fetch', 'analyse', 'group', 'headline', 'excerpt', 'images', 'embed'];
const DOWN = new Set(['blocked', 'moved', 'not-found']);

export function readiness(reg, taxonomy = null) {
  const S = reg.sources;
  const confirmed = (s, r) => !!(s.rights && s.rights[r] && s.rights[r].status === 'confirmed');
  const archived = s => !!(s.evidence && s.evidence.termsArchive && s.evidence.termsArchive.status === 'archived');
  const op = s => (s.operational && s.operational.status) || 'unchecked';
  const feed = s => (s.feeds || []).some(f => f.verified);
  const accessible = s => feed(s) && !DOWN.has(op(s));
  const active = s => op(s) === 'active';
  const evalOk = s => !!(s.rights && s.rights.evaluate && s.rights.evaluate.status === 'confirmed' && confirmed(s, 'group') && archived(s));
  const ids = f => S.filter(f).map(s => s.id);
  const independent = s => s.sourceType === 'independent-news';
  const owners = list => new Set(S.filter(s => list.includes(s.id)).map(s => s.ownerGroup)).size;

  const byRight = Object.fromEntries(RIGHTS.map(r => [r, ids(s => confirmed(s, r)).length]));
  const stages = {
    candidate: ids(() => true),
    accessible: ids(accessible),
    unchecked: ids(s => op(s) === 'unchecked'),
    notAccessible: ids(s => DOWN.has(op(s)) || (!feed(s) && op(s) !== 'unchecked')),
    headlineRightConfirmed: ids(s => confirmed(s, 'headline')),
    headlineRightConfirmedWithEvidence: ids(s => confirmed(s, 'headline') && archived(s)),
    pipelineRightsConfirmed: ids(s => ['fetch', 'analyse', 'group', 'headline'].every(r => confirmed(s, r))),
    active: ids(active),
    rightsConfirmedAndActive: ids(s => confirmed(s, 'headline') && archived(s) && active(s)),
    rightsConfirmedNotActive: ids(s => confirmed(s, 'headline') && archived(s) && !active(s)),
    activeButRightsPending: ids(s => active(s) && !(confirmed(s, 'headline') && archived(s))),
    groupingPermitted: ids(s => confirmed(s, 'group') && archived(s)),
    evaluationPermitted: ids(evalOk),
    displayPermitted: ids(s => confirmed(s, 'headline') && archived(s)),
    excerptsPermitted: ids(s => confirmed(s, 'excerpt') && archived(s)),
    groupingAndEvaluationPermitted: ids(s => evalOk(s) && confirmed(s, 'group') && archived(s)),
  };
  const evaluationRecorded = S.some(s => s.rights && s.rights.evaluate !== undefined);

  const gateStrict = coverage(reg, { strict: true }), gateActive = coverage(reg, { strict: true, operational: true });
  const indep = {
    candidates: owners(ids(independent)),
    headlineConfirmed: gateStrict.independent.organisations,
    headlineConfirmedAndActive: gateActive.independent.organisations,
    needed: 5, activeNeeded: 2,
    groupingPermitted: owners(ids(s => independent(s) && confirmed(s, 'group') && archived(s))),
    evaluationPermitted: owners(ids(s => independent(s) && evalOk(s))),
  };

  // Coverage by the taxonomy's launch sections, which include sections the register
  // does not yet cover (defence and aerospace).
  const launch = taxonomy ? Object.keys(taxonomy.launchSections || {}) : [];
  const sections = [...new Set([...(reg.sections || []), ...launch])].map(sec => {
    const inSec = S.filter(s => (s.sections || []).includes(sec));
    const done = (f) => inSec.filter(f).map(s => s.id);
    const ok = s => confirmed(s, 'headline') && archived(s);
    return { section: sec, inRegister: (reg.sections || []).includes(sec), candidates: inSec.length, accessible: done(accessible).length,
      rightsConfirmed: done(ok).length, active: done(active).length, rightsConfirmedAndActive: done(s => ok(s) && active(s)).length,
      independentOwnersConfirmed: new Set(inSec.filter(s => independent(s) && ok(s)).map(s => s.ownerGroup)).size,
      groupingPermitted: done(s => confirmed(s, 'group') && archived(s)).length, evaluationPermitted: done(evalOk).length, pending: done(s => s.rights.headline.status === 'pending').length };
  });

  const sources = S.map(s => ({ id: s.id, type: s.sourceType, owner: s.ownerGroup, sections: s.sections, feed: feed(s), operational: op(s),
    rights: Object.fromEntries(RIGHTS.map(r => [r, s.rights[r] ? s.rights[r].status : 'absent'])), termsArchived: archived(s), evaluation: evalOk(s) ? 'confirmed' : 'not-recorded' }));

  return { registerVersion: reg.version, counts: Object.fromEntries(Object.entries(stages).map(([k, v]) => [k, v.length])), stages, byRight,
    independent: indep, gate: { headline: gateStrict.gate, headlineAndActive: gateActive.gate }, sections, sources,
    notes: { evaluation: evaluationRecorded ? 'recorded' : 'The register has no evaluation permission field, so no source is permitted for evaluation.',
      summarisation: 'Not a register right. Reported as not recorded, not as zero.' } };
}
