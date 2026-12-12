// Standing per-source approvals, PR 1: what a standing approval binds (its SCOPE), how two scopes compare, and how old the terms evidence is.
// Design: "Observable Personal: standing per-source approvals", approved by Dream on 11 December 2026 (D1 to D6, amendments A to H).
//
// A scope is a content-free snapshot of everything that decides collection of ONE source, computed from the reviewed record in the Personal home:
//   protocol        COLLECTION_PROTOCOL: raised only when what goes on the wire changes (robots handling, headers, identifier format, the meaning of a limit)
//   source          id, name, ownerGroup
//   endpoints       the exact feed address and each origin's /robots.txt
//   linkHosts       where Reading now and Saved may link
//   purposes        every purpose's reviewed state (status, basis, clause, dates) and whether it is effective on the day
//   handling        the retention, excerpt and analysis limits in force
//   itemPolicy      the item-restriction mode and basis, and this source's whole item-policy entry (organisations, profiles, rights, expiry, evidence)
//   conditions, attribution
//   identification  product token, identifier format, requirement and its basis, and the contact details where the requirement uses them
//   evidence        the terms archive (hash, address, retrieval date) and written-permission state
//   limits          the per-source interval and the collection limits a standing collection would use
//   other           every field the comparison does not recognise: any change to one needs review (unknown fails closed)
// The application version is NOT bound (D5): an ordinary release that only moves the truthful version number keeps every approval.
//
// compareScopes(ceiling, current) classifies every difference as NARROWER (applies at once and lowers the persisted ceiling) or WIDER (the approval
// needs review). Anything not classified with certainty is WIDER. Nothing here reads or writes a file, and nothing here makes a request.
import { createHash } from 'node:crypto';
import { PURPOSES, purposeState, retentionDays, excerptLimit, analysisTextScope } from '../permissions.mjs';
import { identificationOf } from '../identification.mjs';
import { restrictionOf } from '../item-restrictions.mjs';
import { normaliseOrg, RIGHT_RANK } from '../../ingest/item-policy.mjs';
import { PRODUCT_TOKEN, identifierStatus } from './operator-id.mjs';
import { normaliseFeedUrl } from './run-plan.mjs';
import { PROJECT_POLICY } from './project-policy.mjs';
import { opts } from './register.mjs';

// Raise when request behaviour changes. A test (standing-approvals SA-11) pins the identifier format, the request headers and the limits to this
// number, so a change to any of them without raising it fails CI. Raising it moves every standing approval to "needs review".
export const COLLECTION_PROTOCOL = 1;
export const IDENTIFIER_FORMAT = 1;
// The limits a standing collection uses (the same as the approved RUSI trial plans). Each is at or beyond the project floors.
export const STANDING_LIMITS = Object.freeze({ maxBytes: 2_097_152, timeoutMs: 20_000, maxRedirects: 0, globalMinSpacingMs: 2000, originBatchMinutes: 60, defaultBackoffMinutes: 60 });
// Which way is stricter for each limit: +1 a larger value is stricter, -1 a smaller value is stricter.
const LIMIT_STRICTER = Object.freeze({ minIntervalMinutes: +1, maxBytes: -1, timeoutMs: -1, maxRedirects: -1, globalMinSpacingMs: +1, originBatchMinutes: +1, defaultBackoffMinutes: +1 });

const KNOWN_SOURCE = ['id', 'name', 'ownerGroup', 'permissions', 'scope', 'evidence'];
const KNOWN_SCOPE = ['feedUrls', 'linkHosts', 'minRefreshMinutes', 'maxRetentionDays', 'defaultRetentionPermitted', 'analysisText', 'maxExcerptChars', 'attribution', 'conditions', 'itemRestrictions', 'identification'];
const KNOWN_EVIDENCE = ['termsArchive', 'writtenPermission'];
const KNOWN_ENTRY = ['requires', 'organisation', 'profiles'];
const KNOWN_ORG = ['from', 'status', 'categoryPrefix', 'evidence'];
const KNOWN_PROFILE = ['id', 'match', 'action', 'reason', 'evidence', 'expires', 'rights'];
export const SCOPE_ELEMENTS = Object.freeze(['protocol', 'source', 'endpoints', 'linkHosts', 'purposes', 'handling', 'itemPolicy', 'conditions', 'attribution', 'identification', 'evidence', 'limits', 'other']);

const stable = v => Array.isArray(v) ? v.map(stable) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, stable(v[k])])) : v;
const canon = v => JSON.stringify(stable(v === undefined ? null : v));
const same = (a, b) => canon(a) === canon(b);
const clone = v => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
const pick = (o, keys) => Object.fromEntries(Object.keys(o || {}).filter(k => keys.includes(k)).map(k => [k, clone(o[k])]));
const rest = (o, keys) => Object.fromEntries(Object.keys(o || {}).filter(k => !keys.includes(k)).sort().map(k => [k, clone(o[k])]));
const sorted = a => [...new Set(a)].sort();

export const scopeDigest = scope => createHash('sha256').update(canon(scope)).digest('hex');
export const scopeCode = digest => String(digest).slice(0, 8);

function feedOf(u) { try { return normaliseFeedUrl(u); } catch { return `unnormalisable:${u}`; } }
function originOf(u) { try { return new URL(u).origin; } catch { return null; } }

// One source's item-policy entry, keyed by the normalised organisation values it matches, so organisations compare one by one.
function itemEntry(e) {
  if (e === undefined || e === null) return null;
  if (!e || typeof e !== 'object' || Array.isArray(e)) return { malformed: clone(e) };
  const org = e.organisation && typeof e.organisation === 'object' ? e.organisation : {};
  const orgs = {}, unmatched = [];
  for (const p of Array.isArray(e.profiles) ? e.profiles : []) {
    if (!p || typeof p !== 'object') { unmatched.push(clone(p)); continue; }
    const view = { profileId: p.id ?? null, action: p.action ?? null, reason: p.action === 'exclude' ? (p.reason ?? null) : null, rights: p.action === 'allow' && p.rights && typeof p.rights === 'object' ? stable(p.rights) : null,
      expires: p.expires ?? null, evidence: p.evidence === undefined ? null : clone(p.evidence), extra: rest(p, KNOWN_PROFILE) };
    const keys = Array.isArray(p.match) ? p.match.filter(m => typeof m === 'string').map(normaliseOrg) : [];
    if (!keys.length) unmatched.push(view);
    for (const k of keys) orgs[k] = view;
  }
  return { requires: e.requires ?? null, organisation: { from: org.from ?? null, status: org.status ?? null, categoryPrefix: org.from === 'category' && typeof org.categoryPrefix === 'string' ? normaliseOrg(org.categoryPrefix) : (org.categoryPrefix ?? null), evidence: org.evidence ?? null, extra: rest(org, KNOWN_ORG) },
    orgs: stable(orgs), unmatched, extra: rest(e, KNOWN_ENTRY) };
}

// The scope of `source` on the day `asOf` (YYYY-MM-DD). `cfg` is the loaded configuration (with its compiled item policy), `itemPolicyRaw` the home's
// item-policy file as read (or null) and `identifierRecord` the operator-identifier record (or null).
export function scopeSnapshot({ cfg, source, itemPolicyRaw = null, identifierRecord = null, asOf }) {
  const o = opts(cfg, asOf), sc = source.scope || {}, req = identificationOf(source), idr = sc.identification || null, ids = identifierStatus(identifierRecord);
  const feeds = sorted((sc.feedUrls || []).map(feedOf));
  const purposes = {};
  for (const p of sorted([...PURPOSES, ...Object.keys(source.permissions || {})])) {
    const raw = (source.permissions || {})[p] || null;
    let st; try { st = purposeState(source, p, o); } catch { st = { effective: false, via: null }; }
    purposes[p] = { status: raw ? (raw.status ?? null) : 'absent', basis: raw ? (raw.basis ?? null) : null, clause: raw ? (raw.clause ?? null) : null, reviewedAt: raw ? (raw.reviewedAt ?? null) : null,
      expiresAt: raw ? (raw.expiresAt ?? null) : null, withdrawnAt: raw ? (raw.withdrawnAt ?? null) : null, effective: !!st.effective, via: st.effective ? st.via : null };
  }
  const restr = restrictionOf(source);
  const usesContact = req === 'contact-url' || req === 'monitored-contact';
  const pub = source.sharedWithPublic ? (cfg.publicRecords || []).find(r => r && r.id === source.sharedWithPublic) || null : null;
  return {
    protocol: COLLECTION_PROTOCOL,
    source: { id: source.id, name: source.name ?? null, ownerGroup: source.ownerGroup ?? null },
    endpoints: { feeds, robots: sorted(feeds.map(originOf).filter(Boolean).map(x => `${x}/robots.txt`)) },
    linkHosts: sorted(sc.linkHosts || []),
    purposes,
    handling: { retentionDays: retentionDays(source), excerptChars: excerptLimit(source), analysisText: analysisTextScope(source) },
    itemPolicy: { mode: restr ? (restr.mode ?? null) : null, basis: restr ? (restr.basis ?? null) : null, policyVersion: itemPolicyRaw && typeof itemPolicyRaw === 'object' ? (itemPolicyRaw.version ?? null) : null,
      entry: itemEntry(itemPolicyRaw && itemPolicyRaw.sources && typeof itemPolicyRaw.sources === 'object' ? itemPolicyRaw.sources[source.id] : null) },
    conditions: clone(sc.conditions || []),
    attribution: clone(sc.attribution || []),
    identification: { productToken: PRODUCT_TOKEN, format: IDENTIFIER_FORMAT, requirement: req, basis: idr ? (idr.basis ?? null) : null, reviewedAt: idr ? (idr.reviewedAt ?? null) : null, identifierActive: !!ids.active,
      contactUrl: usesContact && ids.active ? (ids.contactUrl || null) : null, contactRouteMonitored: req === 'monitored-contact' && ids.active ? ids.contactRouteMonitored : null },
    evidence: { termsArchive: clone((source.evidence || {}).termsArchive ?? null), writtenPermission: clone((source.evidence || {}).writtenPermission ?? null), extra: rest(source.evidence, KNOWN_EVIDENCE) },
    limits: { minIntervalMinutes: Math.max(Number.isInteger(sc.minRefreshMinutes) ? sc.minRefreshMinutes : 0, PROJECT_POLICY.minFeedIntervalMinutes), ...STANDING_LIMITS },
    other: { source: rest(source, KNOWN_SOURCE), scope: rest(sc, KNOWN_SCOPE), publicRecord: clone(pub) },
  };
}

// ---- comparison ----
const W = (element, path, detail) => ({ element, path, direction: 'wider', detail });
const N = (element, path, detail) => ({ element, path, direction: 'narrower', detail });

function setChange(out, element, path, a, b) {
  const A = new Set(Array.isArray(a) ? a : []), B = new Set(Array.isArray(b) ? b : []);
  if (!Array.isArray(a) || !Array.isArray(b)) { out.push(W(element, path, 'not a list')); return; }
  const added = [...B].filter(x => !A.has(x)), removed = [...A].filter(x => !B.has(x));
  if (added.length) out.push(W(element, path, `added: ${added.join(', ')}`));
  else if (removed.length) out.push(N(element, path, `removed: ${removed.join(', ')}`));
}
// A date that ends something (expiry, withdrawal): adding one or moving it earlier narrows; removing one or moving it later widens.
function endDate(out, element, path, a, b) {
  if (a === b) return;
  if (a === null) out.push(N(element, path, `set to ${b}`));
  else if (b === null) out.push(W(element, path, `removed (was ${a})`));
  else if (typeof a !== 'string' || typeof b !== 'string') out.push(W(element, path, 'not a date'));
  else out.push(b < a ? N(element, path, `${a} → ${b}`) : W(element, path, `${a} → ${b}`));
}
function purposeChanges(out, a, b) {
  const keys = sorted([...Object.keys(a || {}), ...Object.keys(b || {})]);
  for (const k of keys) {
    const x = a[k], y = b[k], path = `purposes.${k}`;
    if (!x || !y) { out.push(W('purposes', path, x ? 'no longer listed' : 'newly listed')); continue; }
    if (!x.effective && !y.effective) { if (!same(x, y)) out.push(N('purposes', path, 'changed while not effective (grants nothing)')); continue; }
    if (x.effective && !y.effective) { out.push(N('purposes', path, `no longer effective (${y.status}${y.withdrawnAt ? `, withdrawn ${y.withdrawnAt}` : ''}${y.expiresAt ? `, expires ${y.expiresAt}` : ''})`)); continue; }
    if (!x.effective && y.effective) { out.push(W('purposes', path, 'newly effective, or restored')); continue; }
    for (const f of ['status', 'basis', 'clause', 'reviewedAt', 'via']) if (!same(x[f], y[f])) out.push(W('purposes', `${path}.${f}`, 'changed'));
    endDate(out, 'purposes', `${path}.expiresAt`, x.expiresAt, y.expiresAt);
    endDate(out, 'purposes', `${path}.withdrawnAt`, x.withdrawnAt, y.withdrawnAt);
    for (const f of Object.keys({ ...x, ...y })) if (!['status', 'basis', 'clause', 'reviewedAt', 'via', 'expiresAt', 'withdrawnAt', 'effective'].includes(f) && !same(x[f], y[f])) out.push(W('purposes', `${path}.${f}`, 'unrecognised field changed'));
  }
}
// null (nothing permitted) is the narrowest; otherwise a smaller number is narrower.
function limitOrNull(out, path, a, b) {
  if (a === b) return;
  if (b === null) out.push(N('handling', path, `${a} → none`));
  else if (a === null) out.push(W('handling', path, `none → ${b}`));
  else if (typeof a !== 'number' || typeof b !== 'number') out.push(W('handling', path, 'not a number'));
  else out.push(b < a ? N('handling', path, `${a} → ${b}`) : W('handling', path, `${a} → ${b}`));
}
const TEXT_RANK = { headline: 0, 'headline-summary': 1 };
function handlingChanges(out, a, b) {
  limitOrNull(out, 'handling.retentionDays', a.retentionDays, b.retentionDays);
  limitOrNull(out, 'handling.excerptChars', a.excerptChars, b.excerptChars);
  if (a.analysisText !== b.analysisText) { const ra = TEXT_RANK[a.analysisText], rb = TEXT_RANK[b.analysisText]; out.push(ra !== undefined && rb !== undefined && rb < ra ? N('handling', 'handling.analysisText', `${a.analysisText} → ${b.analysisText}`) : W('handling', 'handling.analysisText', `${a.analysisText} → ${b.analysisText}`)); }
  for (const f of Object.keys({ ...a, ...b })) if (!['retentionDays', 'excerptChars', 'analysisText'].includes(f) && !same(a[f], b[f])) out.push(W('handling', `handling.${f}`, 'unrecognised field changed'));
}
const allows = v => !!v && v.action === 'allow';
function profileChanges(out, key, x, y) {
  const path = `itemPolicy.organisations.${key}`;
  if (!allows(x) && !allows(y)) { if (!same(x, y)) out.push(N('itemPolicy', path, 'changed while not allowed (grants nothing)')); return; }
  if (allows(x) && !allows(y)) { out.push(N('itemPolicy', path, y ? 'now excluded' : 'removed')); return; }
  if (!allows(x) && allows(y)) { out.push(W('itemPolicy', path, x ? 're-allowed' : 'added')); return; }
  if (x.profileId !== y.profileId) out.push(W('itemPolicy', `${path}.profileId`, `${x.profileId} → ${y.profileId}`));
  const rights = sorted([...Object.keys(x.rights || {}), ...Object.keys(y.rights || {})]);
  for (const r of rights) {
    const ra = RIGHT_RANK[(x.rights || {})[r] ?? 'absent'], rb = RIGHT_RANK[(y.rights || {})[r] ?? 'absent'];
    if (ra === undefined || rb === undefined) { out.push(W('itemPolicy', `${path}.rights.${r}`, 'unknown status')); continue; }
    if (rb < ra) out.push(N('itemPolicy', `${path}.rights.${r}`, `${(x.rights || {})[r] ?? 'absent'} → ${(y.rights || {})[r] ?? 'absent'}`));
    else if (rb > ra) out.push(W('itemPolicy', `${path}.rights.${r}`, `${(x.rights || {})[r] ?? 'absent'} → ${(y.rights || {})[r] ?? 'absent'}`));
  }
  endDate(out, 'itemPolicy', `${path}.expires`, x.expires, y.expires);
  if (!same(x.evidence, y.evidence)) out.push(W('itemPolicy', `${path}.evidence`, 'changed'));
  if (!same(x.extra, y.extra)) out.push(W('itemPolicy', `${path}.extra`, 'unrecognised field changed'));
  for (const f of Object.keys({ ...x, ...y })) if (!['profileId', 'action', 'reason', 'rights', 'expires', 'evidence', 'extra'].includes(f) && !same(x[f], y[f])) out.push(W('itemPolicy', `${path}.${f}`, 'unrecognised field changed'));
}
function itemPolicyChanges(out, a, b) {
  for (const f of ['mode', 'basis', 'policyVersion']) if (!same(a[f], b[f])) out.push(W('itemPolicy', `itemPolicy.${f}`, 'changed'));
  const x = a.entry, y = b.entry;
  if (same(x, y)) return;
  if (x === null) { out.push(W('itemPolicy', 'itemPolicy.entry', 'an item-policy entry was added')); return; }
  if (y === null) { out.push(N('itemPolicy', 'itemPolicy.entry', 'the item-policy entry was removed (the source is unusable without one)')); return; }
  if (x.malformed !== undefined || y.malformed !== undefined) { out.push(W('itemPolicy', 'itemPolicy.entry', 'not understood')); return; }
  for (const f of ['requires', 'organisation', 'unmatched', 'extra']) if (!same(x[f], y[f])) out.push(W('itemPolicy', `itemPolicy.entry.${f}`, 'changed'));
  for (const k of sorted([...Object.keys(x.orgs || {}), ...Object.keys(y.orgs || {})])) profileChanges(out, k, (x.orgs || {})[k] || null, (y.orgs || {})[k] || null);
  for (const f of Object.keys({ ...x, ...y })) if (!['requires', 'organisation', 'orgs', 'unmatched', 'extra'].includes(f) && !same(x[f], y[f])) out.push(W('itemPolicy', `itemPolicy.entry.${f}`, 'unrecognised field changed'));
}
function identificationChanges(out, a, b) {
  for (const f of sorted([...Object.keys(a), ...Object.keys(b)])) {
    if (same(a[f], b[f])) continue;
    if (f === 'identifierActive' && a[f] === true && b[f] === false) out.push(N('identification', 'identification.identifierActive', 'the operator identifier is no longer active'));
    else if ((f === 'contactUrl' || f === 'contactRouteMonitored') && a.identifierActive === true && b.identifierActive === false && b[f] === null) { /* inactive: no contact details are in use; covered by identifierActive */ }
    else out.push(W('identification', `identification.${f}`, `${JSON.stringify(a[f])} → ${JSON.stringify(b[f])}`));
  }
}
function limitChanges(out, a, b) {
  for (const f of sorted([...Object.keys(a), ...Object.keys(b)])) {
    if (a[f] === b[f]) continue;
    const dir = LIMIT_STRICTER[f];
    if (!dir || typeof a[f] !== 'number' || typeof b[f] !== 'number') { out.push(W('limits', `limits.${f}`, 'unrecognised limit or value')); continue; }
    out.push((b[f] - a[f]) * dir > 0 ? N('limits', `limits.${f}`, `${a[f]} → ${b[f]}`) : W('limits', `limits.${f}`, `${a[f]} → ${b[f]}`));
  }
}

// Every difference between the ceiling and the current scope, classified. `current === null` means the source is no longer in the configuration.
export function compareScopes(ceiling, current) {
  const out = [];
  if (current === null || current === undefined) return { changes: [W('source', 'source', 'the source is no longer in the reviewed configuration')], wider: true, narrower: false, equal: false };
  if (!ceiling || typeof ceiling !== 'object' || typeof current !== 'object') return { changes: [W('scope', 'scope', 'not understood')], wider: true, narrower: false, equal: false };
  for (const k of sorted([...Object.keys(ceiling), ...Object.keys(current)])) if (!SCOPE_ELEMENTS.includes(k) && !same(ceiling[k], current[k])) out.push(W('scope', k, 'unrecognised element'));
  const a = ceiling, b = current, has = k => a[k] !== undefined && b[k] !== undefined && a[k] !== null && b[k] !== null && typeof a[k] === 'object' === (typeof b[k] === 'object');
  if (a.protocol !== b.protocol) out.push(W('protocol', 'protocol', `collection protocol ${a.protocol} → ${b.protocol}`));
  for (const k of ['source', 'conditions', 'attribution', 'evidence', 'other']) if (!same(a[k], b[k])) out.push(W(k, k, 'changed'));
  if (!has('endpoints')) out.push(W('endpoints', 'endpoints', 'not understood'));
  else { setChange(out, 'endpoints', 'endpoints.feeds', a.endpoints.feeds, b.endpoints.feeds); setChange(out, 'endpoints', 'endpoints.robots', a.endpoints.robots, b.endpoints.robots); if (!same(rest(a.endpoints, ['feeds', 'robots']), rest(b.endpoints, ['feeds', 'robots']))) out.push(W('endpoints', 'endpoints', 'unrecognised field changed')); }
  setChange(out, 'linkHosts', 'linkHosts', a.linkHosts, b.linkHosts);
  if (!has('purposes')) out.push(W('purposes', 'purposes', 'not understood')); else purposeChanges(out, a.purposes, b.purposes);
  if (!has('handling')) out.push(W('handling', 'handling', 'not understood')); else handlingChanges(out, a.handling, b.handling);
  if (!has('itemPolicy')) out.push(W('itemPolicy', 'itemPolicy', 'not understood')); else itemPolicyChanges(out, a.itemPolicy, b.itemPolicy);
  if (!has('identification')) out.push(W('identification', 'identification', 'not understood')); else identificationChanges(out, a.identification, b.identification);
  if (!has('limits')) out.push(W('limits', 'limits', 'not understood')); else limitChanges(out, a.limits, b.limits);
  const wider = out.some(c => c.direction === 'wider');
  // A difference that is not reflected in any classified change cannot be lowered into the ceiling: it fails closed.
  if (!wider && !out.length && !same(a, b)) out.push(W('scope', 'scope', 'a difference the comparison did not classify'));
  return { changes: out, wider: out.some(c => c.direction === 'wider'), narrower: out.length > 0 && !out.some(c => c.direction === 'wider'), equal: out.length === 0 };
}

// ---- evidence age (D1, amendment A): project policy, measured only from the reviewed terms archive's retrieval date ----
export const EVIDENCE_REMINDER_MONTHS = 12, EVIDENCE_BACKSTOP_MONTHS = 24;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export function addMonths(day, n) {
  const [y, m, d] = day.split('-').map(Number), t = (m - 1) + n, Y = y + Math.floor(t / 12), M = ((t % 12) + 12) % 12;
  const last = new Date(Date.UTC(Y, M + 1, 0)).getUTCDate();
  return `${String(Y).padStart(4, '0')}-${String(M + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}
// `scope` is a snapshot (its evidence element). Returns { state: 'current' | 'reminder' | 'lapsed' | 'none', retrievedAt, reminderFrom, lapsesOn }.
export function evidenceAge(scope, today) {
  const t = scope && scope.evidence && scope.evidence.termsArchive;
  const at = t && t.status === 'archived' && typeof t.retrievedAt === 'string' && DAY.test(t.retrievedAt) && !Number.isNaN(Date.parse(`${t.retrievedAt}T00:00:00Z`)) ? t.retrievedAt : null;
  if (!at) return { state: 'none', retrievedAt: null, reminderFrom: null, lapsesOn: null };
  const reminderFrom = addMonths(at, EVIDENCE_REMINDER_MONTHS), lapsesOn = addMonths(at, EVIDENCE_BACKSTOP_MONTHS);
  return { state: today >= lapsesOn ? 'lapsed' : today >= reminderFrom ? 'reminder' : 'current', retrievedAt: at, reminderFrom, lapsesOn };
}

// What the person reads before granting: EVERY element of the scope, in plain words, so that nothing the digest binds is hidden. The digest the person
// confirms is the digest of exactly this scope (standing-ledger.mjs confirmGrant). A test (SA-1c) checks that every value in the scope appears here.
const PURPOSE_WORDS = { 'read-display': 'show the headline and link', fetch: 'retrieve the feed automatically', transient: 'process items in memory', store: 'keep stories on this computer',
  excerpt: 'show excerpts', categorise: 'categorise stories', group: 'group related stories', analyse: 'other analysis', images: 'images' };
const RIGHT_WORDS = { fetch: 'retrieve', headline: 'headline', excerpt: 'excerpt', analyse: 'analyse', group: 'group', images: 'images', embed: 'embed', 'headline-history': 'keep previous headlines' };
// Any value the comparison binds but has no wording of its own (unrecognised fields), shown as path: value so it is never hidden.
function flatten(v, path, out) {
  if (v === null || v === undefined) return out;
  if (Array.isArray(v)) { if (!v.length) return out; if (v.every(x => typeof x !== 'object' || x === null)) out.push(`${path}: ${v.join(' | ')}`); else v.forEach((x, i) => flatten(x, `${path}[${i}]`, out)); return out; }
  if (typeof v === 'object') { for (const k of Object.keys(v).sort()) flatten(v[k], path ? `${path}.${k}` : k, out); return out; }
  out.push(`${path}: ${v}`); return out;
}
function purposeLine(k, p) {
  const bits = [`${k} (${PURPOSE_WORDS[k] || k}): ${p.status}`];
  if (p.basis && p.basis !== 'none') bits.push(`basis ${p.basis}`);
  if (p.reviewedAt) bits.push(`reviewed ${p.reviewedAt}`);
  if (p.via && p.effective) bits.push(`resting on ${p.via === 'personal' ? 'this source\'s own reviewed record' : p.via} (via ${p.via})`);
  if (p.expiresAt) bits.push(`expires ${p.expiresAt}`);
  if (p.withdrawnAt) bits.push(`withdrawn from ${p.withdrawnAt}`);
  return `  ${bits.join('; ')}${p.clause ? `\n      clause: "${p.clause}"` : ''}`;
}
function itemPolicyLines(ip) {
  const L = [`Item-level restrictions: ${ip.mode || 'undeclared'}${ip.basis ? ` (basis: ${ip.basis})` : ''}`];
  if (ip.mode !== 'policy-required') { L.push('  The reviewed permission applies to every item the feed carries; no item policy is used.'); if (ip.policyVersion !== null) L.push(`  (the home's item-policy file, version ${ip.policyVersion}, has no entry for this source)`); return L; }
  if (ip.policyVersion !== null) L.push(`  Item policy version ${ip.policyVersion}.`);
  const e = ip.entry;
  if (!e) { L.push('  No item-policy entry for this source: every item is excluded, so nothing would be collected.'); return L; }
  if (e.malformed !== undefined) { L.push(`  The item-policy entry is not understood: ${JSON.stringify(e.malformed)}`); return L; }
  const o = e.organisation;
  L.push(`  Each item's organisation is read from the ${o.from === 'category' ? `category field, from categories starting "${o.categoryPrefix}"` : `${o.from} field`} (${o.status}${o.evidence ? `; ${o.evidence}` : ''}); every item must match ${e.requires === 'profile' ? 'a profile' : e.requires}.`);
  // One line per profile, naming every organisation value it matches (the comparison itself is per value).
  const groups = new Map();
  for (const [k, p] of Object.entries(e.orgs || {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) { const g = canon(p); if (!groups.has(g)) groups.set(g, { p, keys: [] }); groups.get(g).keys.push(k); }
  for (const { p, keys } of groups.values()) {
    const who = keys.map(k => `"${k}"`).join(', ');
    if (p.action === 'allow') {
      const order = Object.keys(RIGHT_WORDS), rights = Object.entries(p.rights || {}).sort(([a], [b]) => ((order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99)) || (a < b ? -1 : 1)).map(([r, st]) => `${RIGHT_WORDS[r] || r} (${r}) ${st}`).join(', ') || 'none';
      L.push(`  - ${who}: allowed under profile ${p.profileId}; rights: ${rights}${p.expires ? `; until ${p.expires}` : '; no expiry'}${p.evidence ? `; evidence ${p.evidence.ref}, reviewed ${p.evidence.reviewedAt}` : ''}`);
    } else L.push(`  - ${who}: ${p.action === 'exclude' ? 'excluded' : p.action} under profile ${p.profileId}${p.reason ? ` (${p.reason})` : ''}`);
    for (const x of flatten(p.extra, `profile ${p.profileId}`, [])) L.push(`    also recorded: ${x}`);
  }
  for (const x of flatten({ unmatched: e.unmatched, entry: e.extra, organisation: o.extra }, '', [])) L.push(`  also recorded: ${x}`);
  L.push('  Any other organisation, or an item whose organisation is missing or unknown, is excluded before anything is shown or kept.');
  return L;
}
export function describeScope(scope, { digest, today, eligibility = null, exampleUserAgent = null, changes = null } = {}) {
  const P = scope.purposes, eff = k => !!(P[k] && P[k].effective), H = scope.handling, id = scope.identification, ev = scope.evidence, age = evidenceAge(scope, today), Lm = scope.limits;
  const effective = Object.keys(P).filter(eff), not = Object.keys(P).filter(k => !eff(k));
  const analysed = ['categorise', 'group', 'analyse'].filter(eff);
  const L = [`Standing approval for ${scope.source.id} (${scope.source.name})${scope.source.ownerGroup ? `, owner group ${scope.source.ownerGroup}` : ''}`,
    `Scope code ${scopeCode(digest)}  (scope digest ${digest}; collection protocol ${scope.protocol})`,
    '',
    'Requests it allows, and no others:', ...scope.endpoints.feeds.map(u => `  feed       ${u}`), ...scope.endpoints.robots.map(u => `  robots.txt ${u}`),
    `  at most once every ${Lm.minIntervalMinutes} minutes; at most ${Lm.maxBytes} bytes per response; ${Lm.timeoutMs} ms time limit; at least ${Lm.globalMinSpacingMs} ms between requests; one origin batch per ${Lm.originBatchMinutes} minutes; ${Lm.defaultBackoffMinutes} minutes back-off when the publisher gives no Retry-After; ${Lm.maxRedirects} redirects followed`,
    `Links may point to: ${scope.linkHosts.join(', ') || '(none)'}`,
    '',
    'What may be done with its stories (effective today):', ...(effective.length ? effective.map(k => purposeLine(k, P[k])) : ['  nothing']),
    'Not permitted, or not effective today:', ...(not.length ? not.map(k => purposeLine(k, P[k])) : ['  (none)']),
    '',
    'Handling:',
    eff('store') ? `  Kept on this computer for at most ${H.retentionDays} days, then removed.` : `  Not kept: reading only. Stories are held in memory while the session is open and discarded when it closes${H.retentionDays !== null ? ` (a retention limit of ${H.retentionDays} days is recorded, but keeping is not permitted)` : ''}.`,
    eff('excerpt') && H.excerptChars !== null ? `  Excerpts: at most ${H.excerptChars} characters.` : `  Excerpts: none shown${H.excerptChars !== null ? ` (a limit of ${H.excerptChars} characters is recorded, but excerpts are not permitted)` : ''}.`,
    analysed.length ? `  Analysis: ${analysed.join(', ')}, reading the ${H.analysisText === 'headline-summary' ? 'headline and summary (headline-summary)' : 'headline only (headline)'}.` : `  Analysis: none (no categorisation, grouping or other analysis; the recorded analysis text scope is ${H.analysisText}).`,
    '  Images: never fetched (not supported).',
    ...itemPolicyLines(scope.itemPolicy),
    '',
    `Conditions: ${scope.conditions.join(' | ') || '(none)'}`, `Attribution: ${scope.attribution.join(' | ') || '(none)'}`,
    `Identification: requirement ${id.requirement || 'unresolved'}${id.basis ? ` (basis: ${id.basis}${id.reviewedAt ? `; reviewed ${id.reviewedAt}` : ''})` : ''}; product ${id.productToken}, identifier format ${id.format}; operator identifier ${id.identifierActive ? 'active' : 'inactive'}${id.contactUrl ? `; contact ${id.contactUrl}` : ''}${id.contactRouteMonitored !== null ? `; contact route monitored: ${id.contactRouteMonitored ? 'yes' : 'no'}` : ''}${exampleUserAgent ? `; today it sends "${exampleUserAgent}" (the version number may change with releases)` : ''}`,
    ev.termsArchive ? `Terms evidence: ${ev.termsArchive.status} copy of ${ev.termsArchive.url || '(no address)'}, SHA-256 ${ev.termsArchive.sha256 || '(none)'}, retrieved and reviewed ${ev.termsArchive.retrievedAt || '(no date)'}${ev.termsArchive.note ? `; note: ${ev.termsArchive.note}` : ''}` : 'Terms evidence: no archived terms copy',
    `Written permission: ${ev.writtenPermission ? `${ev.writtenPermission.status}${ev.writtenPermission.ref ? ` (${ev.writtenPermission.ref})` : ''}` : 'none recorded'}`,
    age.state === 'none' ? 'Terms evidence age: no reviewed terms archive date (a grant is refused)' : `Terms evidence age (project policy, not a publisher requirement): reminder from ${age.reminderFrom}, backstop ${age.lapsesOn} (${age.state}). A grant never resets it.`];
  const other = [...flatten(ev.extra, 'evidence', []), ...flatten(scope.other, '', [])];
  if (other.length) L.push('Other recorded fields this approval binds (any change to one needs review):', ...other.map(x => `  ${x}`));
  if (eligibility) L.push(`Trial eligibility: run ${eligibility.runRecord}, plan ${eligibility.planHash}, single-use approval ${eligibility.approval} (consumed), at ${eligibility.feedUrl}`);
  if (changes && changes.length) L.push('Changed since the current ceiling:', ...changes.map(c => `  [${c.direction}] ${c.path}: ${c.detail}`));
  return L.join('\n');
}
