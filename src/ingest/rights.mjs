// Applies each source's register rights at its own step (architecture, rights table).
const confirmed = (s, r) => s.rights[r].status === 'confirmed';

export function truncateExcerpt(text, max) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const sp = cut.lastIndexOf(' ');
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,.;:–—-]+$/, '') + '…';
}

// Summary text may be read for grouping only where the register says so
// explicitly AND the evidence behind it is on record: a confirmed group right
// with textScope "headline-and-summary", the clause that permits it, and an
// archived copy of the terms (with its hash). Anything less means headlines
// only. The register validator enforces the same rule; this re-checks it at
// the point of use.
export function summaryGroupingAllowed(source) {
  const g = source.rights && source.rights.group, a = source.evidence && source.evidence.termsArchive;
  return !!(g && g.status === 'confirmed' && g.basis && g.basis !== 'none' && g.textScope === 'headline-and-summary' &&
    typeof g.textScopeClause === 'string' && g.textScopeClause.trim().length >= 10 &&
    a && a.status === 'archived' && /^[0-9a-f]{64}$/.test(a.sha256 || ''));
}

// What the pipeline may use and show for one item.
export function applyRights(item, source) {
  return {
    ...item,
    display: {
      headline: confirmed(source, 'headline') ? item.title : null,                    // renderer: not shown if null
      excerpt: confirmed(source, 'excerpt') && item.summary ? truncateExcerpt(item.summary, source.rights.excerpt.maxChars) : null,
    },
    analyseText: confirmed(source, 'analyse') ? `${item.title} ${item.summary}` : null, // ranking: metadata only if null
    groupText: confirmed(source, 'group') ? item.title : null,                          // grouping: exact URL only if null
    groupSummary: confirmed(source, 'group') && summaryGroupingAllowed(source) && item.summary ? item.summary : null, // grouping text scope: headline only unless evidenced
    categories: confirmed(source, 'analyse') ? (item.categories || []) : [],             // tagging: publisher categories need the analyse right
    sourceType: source.sourceType,
    ownerGroup: source.ownerGroup,
    sections: source.sections,
  };
}
