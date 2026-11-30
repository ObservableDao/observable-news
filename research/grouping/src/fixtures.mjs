// Research overlay on the merged synthetic benchmark corpus (fixtures/grouping/,
// "grouping-corpus-1"). It changes no merged file: it adds the per-report
// text-availability label and gives summary-permitted publishers the evidence
// the proposed register schema asks for. These permissions are synthetic and
// never apply to real sources.
import { createHash } from 'node:crypto';
import { buildCorpus as buildBase, register as baseRegister, publishers, describe, START, END, CORPUS_VERSION } from '../../../fixtures/grouping/corpus.mjs';

const byId = new Map(publishers.map(p => [p.id, p]));

export { publishers, byId, describe, START, END, CORPUS_VERSION };
const sha = s => createHash('sha256').update(s).digest('hex');
// 'summary-permitted' only where the publisher's evidence permits it and its feed carries a summary.
export const textAvailability = p => (p.groupText === 'headline-and-summary' && p.summaries ? 'summary-permitted' : 'headline-only');

export function buildCorpus() {
  const c = buildBase();
  return { ...c, items: c.items.map(it => ({ ...it, text: textAvailability(byId.get(it.source)) })) };
}

export const register = {
  ...baseRegister,
  sources: baseRegister.sources.map(s => {
    const p = byId.get(s.id), summary = p.groupText === 'headline-and-summary';
    return {
      ...s,
      rights: { ...s.rights, group: { ...s.rights.group,
        ...(summary ? { textScope: 'headline-and-summary', textScopeClause: 'SYNTHETIC: the fictional terms permit automated reading of feed summaries to group reports.' } : { textScope: 'headline' }) } },
      evidence: { termsArchive: { status: 'archived', sha256: sha(`synthetic-terms:${p.id}`), textSha256: sha(`synthetic-text:${p.id}`), retrievedAt: '2026-11-30T00:00:00Z', url: `https://${p.id}.example/terms` }, writtenPermission: { status: 'not-requested' } },
    };
  }),
};

// Every source treated as headline-only: what production does today.
export const headlineOnly = reg => ({ ...reg, sources: reg.sources.map(s => ({ ...s, rights: { ...s.rights, group: { ...s.rights.group, textScope: 'headline' } } })) });
