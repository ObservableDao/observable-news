// PROPOSAL, research only: letting grouping read feed summaries where the
// source register explicitly says so. Production does not implement this and
// no real source qualifies. It was written for the group-2 evaluation and is
// kept so a future proposal can start from it. Nothing in src/ imports it.
//
// Proposed register change (group right only):
//   textScope:        'headline' | 'headline-and-summary'   (absent = headline)
//   textScopeClause:  the clause that permits reading summaries (10+ characters)
// A summary may be read only if the group right is confirmed with a basis, the
// scope is 'headline-and-summary', the clause is present, and the terms are
// archived with a SHA-256.
import { validateRegister } from '../../../src/sources/register.mjs';
import { applyRights } from '../../../src/ingest/rights.mjs';

export function summaryGroupingAllowed(source) {
  const g = source.rights && source.rights.group, a = source.evidence && source.evidence.termsArchive;
  return !!(g && g.status === 'confirmed' && g.basis && g.basis !== 'none' && g.textScope === 'headline-and-summary' &&
    typeof g.textScopeClause === 'string' && g.textScopeClause.trim().length >= 10 &&
    a && a.status === 'archived' && /^[0-9a-f]{64}$/.test(a.sha256 || ''));
}

// Production applyRights plus the proposed groupSummary field.
export function applyRightsWithSummary(item, source) {
  const out = applyRights(item, source);
  const confirmedGroup = source.rights && source.rights.group && source.rights.group.status === 'confirmed';
  out.groupSummary = confirmedGroup && summaryGroupingAllowed(source) && item.summary ? item.summary : null;
  return out;
}

// The production validator, plus the two proposed text-scope rules. The
// production schema does not know the proposed fields, so they are checked here
// and removed before the production validator runs.
export function validateRegisterWithTextScope(reg) {
  const errors = [];
  const stripped = structuredClone(reg);
  (reg.sources || []).forEach((s, i) => {
    const p = `sources[${i}]`;
    for (const r of Object.keys(s.rights || {})) {
      const right = s.rights[r];
      if (r !== 'group' && (right.textScope !== undefined || right.textScopeClause !== undefined)) errors.push(`text-scope-on-wrong-right:${p}.rights.${r}`);
      delete stripped.sources[i].rights[r].textScope; delete stripped.sources[i].rights[r].textScopeClause;
    }
    const g = s.rights && s.rights.group;
    if (g && g.textScope === 'headline-and-summary' && (g.status !== 'confirmed' || !g.textScopeClause || !(s.evidence && s.evidence.termsArchive && s.evidence.termsArchive.status === 'archived')))
      errors.push(`text-scope-without-evidence:${p}`);
  });
  return { errors: [...validateRegister(stripped).errors, ...errors] };
}
