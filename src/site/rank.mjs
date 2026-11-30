// Deterministic ranking of story groups (architecture, Content tiers:
// "Homepage essentials: deterministic ranking of story groups by independent
// coverage, freshness, section quotas and diversity. Single-source groups are
// never the lead."). Arithmetic on metadata only; the same inputs always give
// the same order, with ties broken by a stable hash of the group id.
import { createHash } from 'node:crypto';
import { describeAttribution, ownerRows } from './attribution.mjs';
import { coverageLabel } from './wording.mjs';

export const RANK_RULES_VERSION = 'rank-1';
export const TIER = { 'independent-news': 1, institution: 2, government: 2, company: 3 };
export const stableHash = s => parseInt(createHash('sha256').update(String(s)).digest('hex').slice(0, 8), 16);

// Summary of a group from its displayable items (items sorted oldest first).
// COUNTS (M2A A2): every count a reader sees is derived by the shared attribution rule (attribution.mjs):
//   articles   reports in the group
//   feeds      distinct register sources (kept for audit; never shown as a publisher count)
//   publishers distinct publishing organisations (distinct ownerGroup)
//   owners     the same number as publishers, kept so earlier consumers keep working
//   independent distinct independent-news organisations
export function describeGroup(id, items, sources) {
  const src = it => sources.get(it.src);
  const a = describeAttribution(items, sources);
  const rows = ownerRows(items, sources);
  // Lead: the highest-tier source, then the earliest report.
  const lead = [...items].sort((a, b) => (TIER[src(a).sourceType] - TIER[src(b).sourceType]) || (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))[0];
  return {
    id, items: items.map(it => it.id), lead: lead.id, first: items[0].id,
    articles: items.length, feeds: a.feeds, publishers: a.publishers, owners: a.publishers, independent: a.independent,
    coverage: coverageLabel({ articles: items.length, publishers: a.publishers, publisherName: rows.length === 1 ? rows[0].single : null }),
    byOwner: rows.map(r => ({ owner: r.owner, label: r.label, items: r.itemIds })),
    firstSeen: items[0].at, lastSeen: items[items.length - 1].at,
    updated: items.length > 1 && Date.parse(items[items.length - 1].at) - Date.parse(items[0].at) >= 30 * 60_000,
  };
}

// Score: independent coverage counts most; other owners count less; freshness
// decays over about a working day; single-source groups are penalised.
export function score(g, now, sources, itemsById) {
  const hours = Math.max(0, (now - Date.parse(g.lastSeen)) / 3_600_000);
  const leadTier = TIER[sources.get(itemsById.get(g.lead).src).sourceType];
  return 3 * g.independent + 1.5 * (g.owners - g.independent) + (leadTier === 1 ? 1 : 0) + 8 * Math.exp(-hours / 8) - (g.owners < 2 ? 4 : 0);
}

export function rankGroups(groups, now, sources, itemsById) {
  return groups.map(g => ({ g, s: score(g, now, sources, itemsById) }))
    .sort((a, b) => (b.s - a.s) || (stableHash(a.g.id) - stableHash(b.g.id)))
    .map(x => ({ ...x.g, score: Math.round(x.s * 1000) / 1000 }));
}

// Homepage selection: a lead with at least two owners, then top stories with
// at most two per section among the first nine, from the last 36 hours.
export function homepage(ranked, now, sectionOf) {
  const recent = ranked.filter(g => now - Date.parse(g.lastSeen) <= 36 * 3_600_000);
  const lead = recent.find(g => g.owners >= 2) || null;
  const rest = recent.filter(g => g !== lead);
  const picked = [], perSection = new Map();
  for (const g of rest) {
    const sec = sectionOf(g) || 'none';
    if (picked.length < 9 && (perSection.get(sec) || 0) >= 2) continue;
    picked.push(g); perSection.set(sec, (perSection.get(sec) || 0) + 1);
    if (picked.length >= 14) break;
  }
  // "Just in": the newest multi-source group first reported in the last hour, if not already featured.
  const justIn = rest.filter(g => g.owners >= 2 && now - Date.parse(g.firstSeen) <= 3_600_000).sort((a, b) => a.firstSeen < b.firstSeen ? 1 : -1)[0] || null;
  return { lead: lead && lead.id, top: picked.map(g => g.id), justIn: justIn && justIn.id };
}
