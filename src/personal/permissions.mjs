// P2. Observable Personal: purpose-specific permissions for ordinary personal news reading.
//
// Each Personal source declares, per PURPOSE, a status (confirmed | pending | not-permitted | absent), a basis, a clause and optional dates.
// A purpose is effective only when it is confirmed, evidenced (the existing engine: src/sources/eligibility.mjs `rightEvidenced`), and neither
// withdrawn nor expired on the as-of date. A FEATURE needs a set of effective purposes; a source that lacks one loses only that feature.
// Nothing is inferred: a purpose that is pending, prohibited, absent, withdrawn or expired leaves its features unavailable, and a user
// attestation grants nothing. This module has no default policy: every function takes the configuration explicitly (config.mjs), so Personal
// can never inherit Public defaults by omission. Nothing here reads or changes the Public register, holds or evidence.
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
  'show-images':      { label: 'Show images',                            needs: ['read-display', 'images'] },
});

// The only way a Public record may support a Personal purpose, and only where that Public right is itself confirmed and evidenced
// for the use. `store` has no Public counterpart (Public retention is the publisher-of-record's own business), so it is never inherited.
export const PUBLIC_RIGHT_FOR = Object.freeze({ 'read-display': 'headline', fetch: 'fetch', excerpt: 'excerpt', categorise: 'analyse', group: 'group', analyse: 'analyse', images: 'images' });

export class PermissionRefused extends Error {
  constructor(code, detail = '') { super(`personal permissions refused: ${code}${detail ? ` (${detail})` : ''}`); this.name = 'PermissionRefused'; this.code = code; }
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const asOfOf = d => { if (typeof d !== 'string' || !DATE.test(d)) throw new PermissionRefused('as-of-date-required', 'pass an explicit asOf date (YYYY-MM-DD)'); return d; };

// The state of one purpose for one source, on `asOf`. `effective` is the only thing a feature may rely on.
export function purposeState(source, purpose, { asOf, publicSource = null, publicRecords = null } = {}) {
  asOfOf(asOf);
  // The Public record is supplied by the caller, either directly or as a map by id; it is only ever read.
  if (!publicSource && publicRecords && source.sharedWithPublic) publicSource = publicRecords[source.sharedWithPublic] || null;
  if (!PURPOSES.includes(purpose)) throw new PermissionRefused('unknown-purpose', purpose);
  const p = source.permissions && source.permissions[purpose];
  let state = p && RIGHT_STATES.includes(p.status) ? p.status : (p ? 'pending' : 'absent');
  let evidenced = false;
  let via = 'personal';
  if (state === 'confirmed') {
    const reg = { rights: { x: { status: p.status, basis: p.basis } }, evidence: source.evidence };
    evidenced = rightEvidenced(reg, 'x');
  }
  // Public evidence is reusable only where it is named, and only where the Public right actually covers this use.
  if (!(state === 'confirmed' && evidenced) && publicSource && (source.reusePublicEvidence || []).includes(purpose) && PUBLIC_RIGHT_FOR[purpose]) {
    const r = publicSource.rights && publicSource.rights[PUBLIC_RIGHT_FOR[purpose]];
    const reg = { rights: { x: r || {} }, evidence: publicSource.evidence };
    if (r && r.status === 'confirmed' && rightEvidenced(reg, 'x') && !(p && (p.status === 'not-permitted'))) { state = 'confirmed'; evidenced = true; via = `public:${publicSource.id}`; }
  }
  let effective = state === 'confirmed' && evidenced;
  let reason = effective ? 'effective' : state === 'confirmed' ? 'confirmed-without-evidence' : state;
  if (effective && p) {
    if (p.withdrawnAt && p.withdrawnAt <= asOf) { effective = false; reason = 'withdrawn'; }
    else if (p.expiresAt && p.expiresAt < asOf) { effective = false; reason = 'expired'; }
  }
  return { purpose, state, evidenced, effective, reason, via };
}

export function purposeStates(source, opts) { return Object.fromEntries(PURPOSES.map(p => [p, purposeState(source, p, opts)])); }

export function featureStatus(source, feature, opts) {
  const f = FEATURES[feature]; if (!f) throw new PermissionRefused('unknown-feature', feature);
  const missing = f.needs.map(p => purposeState(source, p, opts)).filter(s => !s.effective).map(s => ({ purpose: s.purpose, reason: s.reason }));
  return { feature, available: missing.length === 0, missing };
}
export const capabilities = (source, opts) => Object.fromEntries(Object.keys(FEATURES).map(f => [f, featureStatus(source, f, opts)]));

// What the pipeline may use and show for ONE item of this source. Analogue of the Public applyRights, with Personal purposes.
export function viewItem(item, source, opts) {
  const can = f => featureStatus(source, f, opts).available;
  const read = can('read-headlines');
  return {
    id: item.id, source: source.id,
    url: read ? item.url : null,
    headline: read ? item.title : null,
    excerpt: read && can('show-excerpts') && item.summary ? item.summary : null,
    categoryText: can('categorise') ? item.title : null,
    groupText: can('group') ? item.title : null,
    analysisText: can('analyse') ? `${item.title} ${item.summary || ''}`.trim() : null,
    image: read && can('show-images') ? item.image || null : null,
    retainable: can('local-retention'),
  };
}
