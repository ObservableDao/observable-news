// SYNTHETIC grouping-benchmark register: 16 fictional publishers owned by 13
// organisations (three owners publish two titles each). Links use .example.
// `groupText` records what the (fictional) permission evidence allows grouping
// to read: 'headline' or 'headline-and-summary' (decision 1, 30 Nov 2026).
// These permissions are synthetic and never apply to real sources.
// `style` notes the headline style the corpus imitates; `summaries: false` means
// the feed carries no description at all.
import { createHash } from 'node:crypto';
const C = (on, extra = {}) => ({ status: on ? 'confirmed' : 'pending', basis: 'synthetic', ...extra });
const sha = s => createHash('sha256').update(s).digest('hex');

const P = [
  // id, name, owner, type, style, groupText, summaries
  ['example-wire', 'Example Wire', 'example-wire', 'independent-news', 'wire, sentence case', 'headline-and-summary', true],
  ['demo-dispatch', 'Demo Dispatch', 'demo-dispatch', 'independent-news', 'national daily', 'headline-and-summary', true],
  ['specimen-times', 'Specimen Times', 'sample-media-group', 'independent-news', 'Title Case', 'headline', false],
  ['placeholder-post', 'Placeholder Post', 'sample-media-group', 'independent-news', 'tabloid, punchy', 'headline', true],
  ['open-ledger', 'Open Ledger', 'open-ledger', 'independent-news', 'business, figures first', 'headline-and-summary', true],
  ['trial-tribune', 'Trial Tribune', 'trial-tribune', 'independent-news', 'national daily, quotes', 'headline', true],
  ['sample-gazette', 'Sample Gazette', 'sample-gazette', 'independent-news', 'regional, place first', 'headline-and-summary', true],
  ['northgate-daily', 'Northgate Daily', 'northgate-media', 'independent-news', 'national daily, live updates', 'headline-and-summary', true],
  ['northgate-evening', 'Northgate Evening', 'northgate-media', 'independent-news', 'evening paper', 'headline-and-summary', true],
  ['atlas-wire', 'Atlas Wire', 'atlas-group', 'independent-news', 'wire, terse', 'headline', true],
  ['atlas-business', 'Atlas Business', 'atlas-group', 'independent-news', 'Title Case, business', 'headline', true],
  ['model-monitor', 'Model Monitor', 'model-monitor', 'independent-news', 'tech trade', 'headline', true],
  ['prototype-press', 'Prototype Press', 'prototype-press', 'independent-news', 'science magazine', 'headline-and-summary', true],
  ['pilot-herald', 'Pilot Herald', 'pilot-herald', 'independent-news', 'questions and angles', 'headline', false],
  ['frontier-review', 'Frontier Review', 'frontier-review', 'independent-news', 'aerospace and defence trade', 'headline', true],
  ['sample-government', 'Sample Government Office', 'sample-government', 'government', 'press release', 'headline-and-summary', true],
];

export const publishers = P.map(([id, name, owner, type, style, groupText, summaries]) => ({ id, name, owner, type, style, groupText, summaries }));
export const byId = new Map(publishers.map(p => [p.id, p]));
// The text a report offers to grouping: 'summary' only where the publisher's
// evidence permits it and its feed carries one.
export const textAvailability = p => (p.groupText === 'headline-and-summary' && p.summaries ? 'summary-permitted' : 'headline-only');

// A register in the real schema, so the benchmark runs the real collect() path.
export const register = {
  _comment: 'SYNTHETIC grouping-benchmark register. Fictional publishers only; never shown on the site.',
  version: 1, synthetic: true,
  sections: ['uk', 'world', 'science-space', 'technology-ai', 'business'],
  sources: publishers.map(p => ({
    id: p.id, name: p.name, ownerGroup: p.owner, sourceType: p.type, typeLabel: p.style, sections: ['uk', 'world', 'science-space', 'technology-ai', 'business'],
    homepage: `https://${p.id}.example/`, termsUrl: `https://${p.id}.example/terms`, licence: null,
    feeds: [{ url: `https://${p.id}.example/feed.xml`, verified: true }],
    // Summary scope comes with the evidence the real register requires: the
    // permitting clause and an archived terms record (both fictional here).
    rights: { fetch: C(true), analyse: C(true), headline: C(true), excerpt: C(false), images: C(false), embed: C(false),
      group: C(true, p.groupText === 'headline-and-summary' ? { textScope: p.groupText, textScopeClause: 'SYNTHETIC: the fictional terms permit automated reading of feed summaries to group reports.' } : { textScope: 'headline' }) },
    conditions: [], evidence: { termsArchive: { status: 'archived', sha256: sha(`synthetic-terms:${p.id}`), textSha256: sha(`synthetic-text:${p.id}`), retrievedAt: '2026-11-30T00:00:00Z', url: `https://${p.id}.example/terms` }, writtenPermission: { status: 'not-requested' } },
    summary: 'Fictional publisher for the grouping benchmark.', reviewedBy: 'fixture', reviewedAt: '2026-11-30', nextReviewAt: '2027-05-30',
  })),
};
