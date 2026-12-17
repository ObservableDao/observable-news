// P3: the Public-engine register the shared pipeline reads, DERIVED from the Personal permissions on a date. It carries only what each source's
// effective purposes allow; nothing here grants anything. Used for collection and for the snapshot builder, both stamped Personal.
import { featureStatus, excerptLimit, capabilities } from '../permissions.mjs';

const R = (on, extra = {}) => ({ status: on ? 'confirmed' : 'not-permitted', basis: on ? 'public-licence-terms' : 'none', clause: on ? 'Personal reading (effective purposes)' : '', ...extra });
export function opts(cfg, asOf) { return { asOf, publicRecords: Object.fromEntries((cfg.publicRecords || []).map(r => [r.id, r])), itemPolicyReady: cfg.itemPolicyReady || null }; }

export function derivedSource(s, o) {
  const f = n => featureStatus(s, n, o).available;
  const lim = excerptLimit(s);
  return {
    id: s.id, name: s.name, ownerGroup: s.ownerGroup || s.id, sourceType: s.sourceType || 'independent-news', typeLabel: null,
    // Without the categorise purpose a source stays under its reviewed source-level section (the first one listed), never an inferred one.
    sections: (s.sections && s.sections.length ? (f('categorise') ? s.sections : s.sections.slice(0, 1)) : ['world']), homepage: s.homepage || `https://${s.id}.example/`, termsUrl: null, licence: null,
    linkHosts: (s.scope && s.scope.linkHosts) || [],
    feeds: ((s.scope && s.scope.feedUrls) || []).map(url => ({ url, verified: true })),
    rights: {
      fetch: R(f('auto-refresh')), headline: R(f('read-headlines')),
      // A pass-through lane's description travels through the collection's scratch state (never persisted) unclipped, to be shown as supplied in
      // memory only (refresh.mjs). The Personal excerpt purpose stays unavailable for it: nothing is clipped, kept or shown elsewhere.
      excerpt: s.lane === 'pass-through' ? R(f('read-headlines'), { maxChars: 20_000 }) : R(f('show-excerpts'), lim ? { maxChars: lim } : { maxChars: 1 }),
      analyse: R(f('categorise') || f('analyse') || f('group')), group: R(f('group')),
      images: R(false), embed: R(false),
    },
    conditions: [], evidence: { termsArchive: { status: 'synthetic' }, writtenPermission: { status: 'synthetic' } },
    summary: 'Personal source', reviewedBy: 'personal', reviewedAt: o.asOf, nextReviewAt: o.asOf,
  };
}
export const derivedRegister = (cfg, asOf, ids = null) => { const o = opts(cfg, asOf); return { version: 1, assumptions: { nonCommercial: 'Personal reading' }, sections: ['world'], sources: cfg.sources.filter(s => !ids || ids.has(s.id)).map(s => derivedSource(s, o)) }; };
export const capsOf = (cfg, asOf) => { const o = opts(cfg, asOf); return Object.fromEntries(cfg.sources.map(s => [s.id, capabilities(s, o)])); };

// What each source may be used for by the shared engine's classification steps: the Personal purposes themselves, not the shared right.
export const purposesOf = (cfg, asOf) => { const o = opts(cfg, asOf); return Object.fromEntries(cfg.sources.map(s => [s.id, { categorise: featureStatus(s, 'categorise', o).available, analyse: featureStatus(s, 'analyse', o).available }])); };
