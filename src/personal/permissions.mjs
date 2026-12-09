// P2. Observable Personal: purpose-specific permissions for ordinary personal news reading.
//
// Each Personal source declares, per PURPOSE, a status (confirmed | pending | not-permitted | absent), a basis, a clause and optional dates.
// A purpose is effective only when it is confirmed, evidenced (the existing engine: src/sources/eligibility.mjs `rightEvidenced`), and neither
// withdrawn nor expired on the as-of date. A FEATURE needs a set of effective purposes; a source that lacks one loses only that feature.
// Nothing is inferred: a purpose that is pending, prohibited, absent, withdrawn or expired leaves its features unavailable, and a user
// attestation grants nothing. This module has no default policy: every function takes the configuration explicitly (config.mjs), so Personal
// can never inherit Public defaults by omission. Nothing here reads or changes the Public register, holds or evidence.
import { needsItemPolicy } from './item-restrictions.mjs';
import { rightEvidenced, RIGHT_STATES } from '../sources/eligibility.mjs';

export const PURPOSES = Object.freeze(['read-display', 'fetch', 'transient', 'store', 'excerpt', 'categorise', 'group', 'analyse', 'images']);
export const PURPOSE_LABELS = Object.freeze({
  'read-display': 'Ordinary reading: headline and link shown in the person\'s own reader',
  fetch: 'Automated retrieval of the feed',
  transient: 'Necessary transient (in-memory) processing',
  store: 'Persistent local storage and retention',
  excerpt: 'Excerpt display',
  categorise: 'Categorisation',
  group: 'Grouping of related items',
  analyse: 'Other analysis',
  images: 'Images',
});

// What a feature needs. Each feature is assessed separately; none implies another.
export const FEATURES = Object.freeze({
  'read-headlines':   { label: 'Read headlines and links',               needs: ['read-display'] },
  'auto-refresh':     { label: 'Retrieve the feed automatically',        needs: ['read-display', 'fetch'] },
  'local-retention':  { label: 'Keep headlines and links on this computer', needs: ['read-display', 'store'] },
  'show-excerpts':    { label: 'Show excerpts',                          needs: ['read-display', 'excerpt'] },
  'categorise':       { label: 'Categorise items',                       needs: ['read-display', 'transient', 'categorise'] },
  'group':            { label: 'Group related items',                    needs: ['read-display', 'transient', 'group'] },
  'analyse':          { label: 'Other analysis',                         needs: ['read-display', 'transient', 'analyse'] },
  'show-images':      { label: 'Show images (not supported in V1: no image is ever fetched)', needs: ['read-display', 'images'], v1Disabled: true },
});

// The only way a Public record may support a Personal purpose, and only where that Public right is itself confirmed and evidenced
// for the use. `store` has no Public counterpart (Public retention is the publisher-of-record's own business), so it is never inherited.
export const PUBLIC_RIGHT_FOR = Object.freeze({ 'read-display': 'headline', fetch: 'fetch', excerpt: 'excerpt', categorise: 'analyse', group: 'group', analyse: 'analyse', images: 'images' });

export class PermissionRefused extends Error {
  constructor(code, detail = '') { super(`personal permissions refused: ${code}${detail ? ` (${detail})` : ''}`); this.name = 'PermissionRefused'; this.code = code; }
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const isRealDate = d => { if (typeof d !== 'string' || !DATE.test(d)) return false; const t = Date.parse(`${d}T00:00:00Z`); return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d; };
const asOfOf = d => { if (!isRealDate(d)) throw new PermissionRefused('as-of-date-required', 'pass an explicit real asOf date (YYYY-MM-DD)'); return d; };
export const DEFAULT_RETENTION_DAYS = 14;   // the project default; applies only where the source's evidence permits it (scope.defaultRetentionPermitted) and never exceeds a shorter source limit

// The retention limit in force for a source, in days, or null when none can be established (then `store` is not effective).
export function retentionDays(source) {
  const sc = source.scope || {};
  const own = Number.isInteger(sc.maxRetentionDays) && sc.maxRetentionDays > 0 ? sc.maxRetentionDays : null;
  if (own !== null) return Math.min(own, DEFAULT_RETENTION_DAYS);
  return sc.defaultRetentionPermitted === true ? DEFAULT_RETENTION_DAYS : null;
}
export const MAX_EXCERPT_CHARS = 240;   // the project limit; a shorter source limit prevails
export const excerptLimit = source => { const n = source.scope && source.scope.maxExcerptChars; return Number.isInteger(n) && n > 0 ? Math.min(n, MAX_EXCERPT_CHARS) : null; };
// Which text analysis may read: the headline alone unless the evidence names the summary too.
export const analysisTextScope = source => (source.scope && source.scope.analysisText === 'headline-summary' ? 'headline-summary' : 'headline');

// Does a Personal assessment of a Public record's clause support `purpose`? Returns { ok, reason }.
function reuseAssessment(source, purpose, pub, asOf) {
  const list = Array.isArray(source.reusePublicEvidence) ? source.reusePublicEvidence : [];
  const a = list.find(x => x && x.purpose === purpose);
  if (!a) return { ok: false, reason: 'public-reuse-not-assessed' };
  if (!source.sharedWithPublic || !pub || pub.id !== source.sharedWithPublic || a.publicRecord !== pub.id) return { ok: false, reason: 'public-record-mismatch' };
  if (typeof a.clause !== 'string' || !a.clause || typeof a.scope !== 'string' || !a.scope || !Array.isArray(a.conditions) || !isRealDate(a.reviewedAt) || typeof a.basis !== 'string' || !a.basis) return { ok: false, reason: 'public-reuse-assessment-incomplete' };
  if (a.reviewedAt > asOf) return { ok: false, reason: 'public-reuse-assessment-dated-in-the-future' };
  if (a.scopeResolved !== true) return { ok: false, reason: 'public-reuse-scope-unresolved' };
  const r = pub.rights && pub.rights[PUBLIC_RIGHT_FOR[purpose]];
  if (!r || r.status !== 'confirmed') return { ok: false, reason: 'public-right-not-confirmed' };
  if ((pub.heldRights || []).includes(PUBLIC_RIGHT_FOR[purpose]) || r.held === true) return { ok: false, reason: 'public-right-held' };
  if (r.withdrawnAt && r.withdrawnAt <= asOf) return { ok: false, reason: 'public-right-withdrawn' };
  if (r.expiresAt && r.expiresAt < asOf) return { ok: false, reason: 'public-right-expired' };
  const reg = { rights: { x: r }, evidence: pub.evidence };
  if (!rightEvidenced(reg, 'x')) return { ok: false, reason: 'public-right-unevidenced' };
  if (pub.fictional === true && source.fictional !== true) return { ok: false, reason: 'fictional-evidence-cannot-establish-a-real-permission' };
  return { ok: true };
}

// The state of one purpose for one source, on `asOf`. `effective` is the only thing a feature may rely on.
export function purposeState(source, purpose, { asOf, publicSource = null, publicRecords = null, itemPolicyReady = null } = {}) {
  asOfOf(asOf);
  if (!publicSource && publicRecords && source.sharedWithPublic) publicSource = publicRecords[source.sharedWithPublic] || null;
  if (!PURPOSES.includes(purpose)) throw new PermissionRefused('unknown-purpose', purpose);
  const p = source.permissions && source.permissions[purpose];
  let state = p && RIGHT_STATES.includes(p.status) ? p.status : (p ? 'pending' : 'absent');
  let evidenced = false, via = 'personal', reuse = null;
  if (state === 'confirmed') {
    const reg = { rights: { x: { status: p.status, basis: p.basis } }, evidence: source.evidence };
    evidenced = rightEvidenced(reg, 'x');
    if (evidenced && !(isRealDate(p.reviewedAt) && p.reviewedAt <= asOf)) { evidenced = false; reuse = 'review-date-missing-malformed-or-in-the-future'; }
    if (evidenced && source.fictional !== true && source.evidence && source.evidence.fictional === true) { evidenced = false; reuse = 'fictional-evidence-cannot-establish-a-real-permission'; }
  }
  if (!(state === 'confirmed' && evidenced) && p && p.status === 'not-permitted') { /* a Personal prohibition is final: nothing is inherited over it */ }
  else if (!(state === 'confirmed' && evidenced) && PUBLIC_RIGHT_FOR[purpose] && (source.reusePublicEvidence || []).some(x => x && x.purpose === purpose)) {
    const r = reuseAssessment(source, purpose, publicSource, asOf);
    if (r.ok) { state = 'confirmed'; evidenced = true; via = `public:${publicSource.id}`; reuse = null; } else reuse = r.reason;
  }
  let effective = state === 'confirmed' && evidenced;
  let reason = effective ? 'effective' : state === 'confirmed' ? (reuse || 'confirmed-without-evidence') : (reuse && state !== 'not-permitted' ? reuse : state);
  if (effective && p) {
    if (p.withdrawnAt && p.withdrawnAt <= asOf) { effective = false; reason = 'withdrawn'; }
    else if (p.expiresAt && p.expiresAt < asOf) { effective = false; reason = 'expired'; }
  }
  // Unknown item-level restrictions fail closed: a source whose feed may carry restricted items is unusable without a current item policy.
  if (effective && needsItemPolicy(source) && !(typeof itemPolicyReady === 'function' && itemPolicyReady(source.id, asOf))) { effective = false; reason = 'item-level-policy-required'; }
  // Scope limits: a confirmed purpose that needs a limit is not effective without one.
  if (effective && purpose === 'store' && retentionDays(source) === null) { effective = false; reason = 'retention-limit-required'; }
  if (effective && purpose === 'excerpt' && excerptLimit(source) === null) { effective = false; reason = 'excerpt-limit-required'; }
  return { purpose, state, evidenced, effective, reason, via };
}

export function purposeStates(source, opts) { return Object.fromEntries(PURPOSES.map(p => [p, purposeState(source, p, opts)])); }

export function featureStatus(source, feature, opts) {
  const f = FEATURES[feature]; if (!f) throw new PermissionRefused('unknown-feature', feature);
  if (f.v1Disabled) return { feature, available: false, missing: [{ purpose: 'v1', reason: 'not-supported-in-v1' }] };
  const missing = f.needs.map(p => purposeState(source, p, opts)).filter(s => !s.effective).map(s => ({ purpose: s.purpose, reason: s.reason }));
  return { feature, available: missing.length === 0, missing };
}
export const capabilities = (source, opts) => Object.fromEntries(Object.keys(FEATURES).map(f => [f, featureStatus(source, f, opts)]));

// What the pipeline may use and show for ONE item of this source. Analogue of the Public applyRights, with Personal purposes and scope.
export function viewItem(item, source, opts) {
  const can = f => featureStatus(source, f, opts).available;
  const read = can('read-headlines');
  const lim = excerptLimit(source);
  const analyse = can('analyse');
  return {
    id: item.id, source: source.id,
    url: read ? item.url : null,
    headline: read ? item.title : null,
    excerpt: read && can('show-excerpts') && item.summary && lim ? clip(item.summary, lim) : null,
    categoryText: can('categorise') ? item.title : null,
    groupText: can('group') ? item.title : null,
    analysisText: analyse ? (analysisTextScope(source) === 'headline-summary' ? `${item.title} ${item.summary || ''}`.trim() : item.title) : null,
    image: null,                       // V1 fetches no images
    retainable: can('local-retention'),
  };
}
export function clip(text, max) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1), sp = cut.lastIndexOf(' ');
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,.;:–—-]+$/, '') + '…';
}
