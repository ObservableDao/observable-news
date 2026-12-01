// Item-level permissions (M2A step A4).
//
// A source-level right says what Observable may do with a FEED. Some feeds mix publishing organisations whose
// terms differ (a government portal carries many departments), so a right recorded for the feed as a whole can be
// broader than the right that applies to one item. This module decides, per item, what the item's own applicable
// permission allows. Obtaining a feed response and having permission to use an item inside it are different things.
//
// Rules, each one tested:
//   1. NARROW ONLY. An item's effective right is the lesser of the source's recorded right and the item profile's.
//      A profile can never grant what the source does not already confirm.
//   2. FAIL CLOSED. If an item's applicable permission is unresolved, the item is excluded: the organisation field is
//      unresolved, the item has no organisation, the organisation matches no profile, or a matching profile has no
//      evidence, has expired, or leaves no usable right. Unknown is never allowed.
//   3. EXCLUDE FIRST. Exclusion happens before analysis, grouping, storage or display. An excluded item is not stored,
//      not grouped, not counted. Only a count by reason survives. Its text is never written anywhere.
//   4. EXCLUDE WINS. If an item matches several profiles (a joint publication), any exclusion excludes it, and
//      otherwise the narrowest of the allowing profiles applies.
//   5. NOTHING IS INFERRED. The organisation is read from one declared feed field and matched EXACTLY (after trimming,
//      collapsing spaces, Unicode compatibility folding and lower-casing). No substring, no domain, no similarity.
//   6. RETAINED ITEMS FOLLOW THE CURRENT PERMISSION. sweepState re-decides every stored item against the current register
//      and policy: a narrowed right strips what it no longer allows; a withdrawn or unknown permission removes the item.
//
// A source with no entry in the policy is untouched: its source-level rights apply as before.
import { readFileSync } from 'node:fs';
// The register's right names. Duplicated here so this module imports nothing from the register (which uses it for
// eligibility); a test asserts the two lists are identical.
export const RIGHTS = ['fetch', 'analyse', 'group', 'headline', 'excerpt', 'images', 'embed'];

export const POLICY_VERSION = 1;
// Order of strictness. Narrowing takes the lesser of two statuses.
export const RIGHT_RANK = Object.freeze({ 'not-permitted': 0, absent: 1, pending: 2, confirmed: 3 });
const STATUSES = Object.keys(RIGHT_RANK);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const realDay = d => typeof d === 'string' && DATE.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d);
export const ymd = ms => new Date(ms).toISOString().slice(0, 10);

export const normaliseOrg = s => String(s).normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
const statusOf = (rights, r) => (rights && rights[r] && STATUSES.includes(rights[r].status ?? rights[r]) ? (rights[r].status ?? rights[r]) : 'absent');
const lesser = (a, b) => (RIGHT_RANK[a] <= RIGHT_RANK[b] ? a : b);

// ---------- validation ----------

export function validateItemPolicy(raw, register = null) {
  const errs = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return ['the item policy must be an object'];
  if (raw.version !== POLICY_VERSION) errs.push(`version must be ${POLICY_VERSION}`);
  if (!raw.sources || typeof raw.sources !== 'object' || Array.isArray(raw.sources)) { errs.push('sources must be an object keyed by source id'); return errs; }
  const known = register ? new Set(register.sources.map(s => s.id)) : null;
  for (const [sid, e] of Object.entries(raw.sources)) {
    const at = `sources.${sid}`;
    if (known && !known.has(sid)) errs.push(`${at}: not in the register`);
    if (!e || typeof e !== 'object') { errs.push(`${at}: must be an object`); continue; }
    if (e.requires !== 'profile') errs.push(`${at}.requires must be "profile": every item needs an applicable profile`);
    const org = e.organisation;
    if (!org || !['author', 'category'].includes(org.from)) errs.push(`${at}.organisation.from must be "author" or "category"`);
    if (!org || !['resolved', 'unresolved'].includes(org.status)) errs.push(`${at}.organisation.status must be "resolved" or "unresolved"`);
    if (org && org.status === 'resolved' && !(typeof org.evidence === 'string' && org.evidence.trim())) errs.push(`${at}.organisation: a resolved field needs a written evidence note (where it was observed, and when)`);
    if (!Array.isArray(e.profiles)) { errs.push(`${at}.profiles must be a list`); continue; }
    const ids = new Set();
    e.profiles.forEach((p, i) => {
      const pa = `${at}.profiles[${i}]`;
      if (!p || typeof p !== 'object') { errs.push(`${pa}: must be an object`); return; }
      if (!/^[a-z0-9][a-z0-9-]*$/.test(p.id || '')) errs.push(`${pa}.id must be lower-case letters, digits and hyphens`);
      else if (ids.has(p.id)) errs.push(`${pa}.id "${p.id}" is repeated`); else ids.add(p.id);
      if (!Array.isArray(p.match) || !p.match.length || p.match.some(m => typeof m !== 'string' || !normaliseOrg(m))) errs.push(`${pa}.match must list exact organisation values`);
      if (!['allow', 'exclude'].includes(p.action)) errs.push(`${pa}.action must be "allow" or "exclude"`);
      if (p.action === 'exclude' && !(typeof p.reason === 'string' && p.reason.trim())) errs.push(`${pa}: an exclusion needs a reason`);
      if (p.action === 'allow') {
        const ev = p.evidence;
        if (!ev || typeof ev.ref !== 'string' || !ev.ref.trim() || !realDay(ev.reviewedAt)) errs.push(`${pa}: an allowing profile needs evidence {ref, reviewedAt} (a profile with none is unresolved, so its items are excluded)`);
        if (p.expires !== undefined && !realDay(p.expires)) errs.push(`${pa}.expires must be YYYY-MM-DD`);
        if (!p.rights || typeof p.rights !== 'object') errs.push(`${pa}.rights must say, right by right, what is kept`);
        else for (const [r, st] of Object.entries(p.rights)) {
          if (!RIGHTS.includes(r)) errs.push(`${pa}.rights.${r}: not a register right`);
          if (!STATUSES.includes(st)) errs.push(`${pa}.rights.${r}: unknown status "${st}"`);
        }
      }
    });
    if (org && org.status === 'unresolved' && e.profiles.some(p => p && p.action === 'allow')) errs.push(`${at}: an allowing profile cannot sit beside an unresolved organisation field: nothing can be matched, so it would never apply`);
  }
  return errs;
}

// A validated, frozen policy. Throws on any error: a policy that is not understood must never be half-applied.
export function loadItemPolicy(raw, register = null) {
  const errs = validateItemPolicy(raw, register);
  if (errs.length) throw new Error(`item policy rejected:\n  ${errs.join('\n  ')}`);
  const sources = new Map();
  for (const [sid, e] of Object.entries(raw.sources)) {
    sources.set(sid, Object.freeze({
      from: e.organisation.from, resolved: e.organisation.status === 'resolved',
      profiles: Object.freeze(e.profiles.map(p => Object.freeze({ ...p, keys: new Set(p.match.map(normaliseOrg)) }))),
    }));
  }
  return Object.freeze({ version: POLICY_VERSION, sources });
}
export const NO_ITEM_POLICY = Object.freeze({ version: POLICY_VERSION, sources: new Map() });
export const requiresItemPolicy = (policy, sourceId) => !!policy && policy.sources.has(sourceId);

// ---------- the decision ----------

// The values a feed item offers for its organisation, normalised and de-duplicated. `raw` has author and categories.
export function orgValues(raw, from) {
  const list = from === 'author' ? [raw && raw.author] : (raw && raw.categories) || [];
  return [...new Set(list.filter(v => typeof v === 'string').map(normaliseOrg).filter(Boolean))];
}

// The effective right statuses for an item: source right narrowed by the profile's, never widened.
function narrowed(source, profileRights) {
  const out = {};
  for (const r of RIGHTS) out[r] = lesser(statusOf(source.rights, r), profileRights ? statusOf(profileRights, r) : 'confirmed');
  return out;
}
export function sourceRightsMap(source) { const out = {}; for (const r of RIGHTS) out[r] = statusOf(source.rights, r); return out; }

const exclude = (reason, org = []) => ({ decision: 'exclude', reason, rights: null, profile: null, org });

// decideItem: pure. org (optional) is a list of already-extracted values, for re-deciding a stored item.
export function decideItem({ source, raw = null, org = null, policy, now = Date.now() }) {
  if (!source || !source.rights) return exclude('unknown-source');
  const entry = policy && policy.sources.get(source.id);
  const base = sourceRightsMap(source);
  if (!entry) return { decision: 'allow', reason: 'source-level', rights: base, profile: null, org: [] };
  if (!entry.resolved) return exclude('organisation-unresolved');
  const values = org ?? orgValues(raw, entry.from);
  if (!values.length) return exclude('organisation-missing');
  const matched = entry.profiles.filter(p => values.some(v => p.keys.has(v)));
  if (!matched.length) return exclude('organisation-unknown', values);
  const ex = matched.find(p => p.action === 'exclude');
  if (ex) return exclude(`excluded:${ex.id}`, values);
  const today = ymd(now);
  for (const p of matched) if (p.expires && today > p.expires) return exclude(`profile-expired:${p.id}`, values);
  let rights = { ...base };
  for (const p of matched) { const n = narrowed(source, p.rights); for (const r of RIGHTS) rights[r] = lesser(rights[r], n[r]); }
  if (rights.fetch !== 'confirmed') return exclude('fetch-not-permitted', values);
  if (rights.headline !== 'confirmed' && rights.group !== 'confirmed') return exclude('no-usable-right', values);
  return { decision: 'allow', reason: `profile:${matched.map(p => p.id).sort().join('+')}`, rights, profile: matched.map(p => p.id).sort(), org: values };
}

// How much of a source's feed an item policy can currently let through, for the readiness figures.
// Returns { required, organisationResolved, allowingProfiles, rights }, where rights is the widest right any allowing
// profile retains (still narrowed by the source). A source with no entry is "not required" and unaffected.
export function itemPolicyStatus(source, policy) {
  const entry = policy && policy.sources.get(source.id);
  if (!entry) return { required: false };
  const base = sourceRightsMap(source);
  const allowing = entry.resolved ? entry.profiles.filter(p => p.action === 'allow' && !p.expires) : [];
  const rights = {};
  for (const r of RIGHTS) rights[r] = allowing.reduce((best, p) => (RIGHT_RANK[narrowed(source, p.rights)[r]] > RIGHT_RANK[best] ? narrowed(source, p.rights)[r] : best), 'not-permitted');
  for (const r of RIGHTS) rights[r] = lesser(rights[r], base[r]);
  return { required: true, organisationResolved: entry.resolved, allowingProfiles: allowing.length, rights };
}

// ---------- retained state ----------

// What a stored record may keep under a decision: the text fields follow the rights, exactly as compact() does at
// ingest. Returns the record with anything no longer permitted removed, or null when the item must go.
export function narrowRecord(rec, rights) {
  const out = { ...rec };
  if (rights.headline !== 'confirmed' && rights.group !== 'confirmed') delete out.title;
  if (rights.group !== 'confirmed') delete out.sh;
  if (rights.excerpt !== 'confirmed') delete out.excerpt;
  if (rights.analyse !== 'confirmed') delete out.cats;
  return out;
}

// Re-decides every stored item against the CURRENT register and policy. Mutates state.items and returns counts only.
// A source that is gone, or whose fetch right is no longer confirmed, loses all its items (use stops at once). An item
// of a policy source with no recorded organisation is removed: its permission cannot be established.
export function sweepState(state, register, policy, now = Date.now()) {
  const sources = new Map(register.sources.map(s => [s.id, s]));
  const byReason = {}; let removed = 0, narrowedCount = 0;
  const drop = (id, reason) => { delete state.items[id]; removed++; byReason[reason] = (byReason[reason] || 0) + 1; };
  for (const [id, rec] of Object.entries(state.items)) {
    const source = sources.get(rec.sourceId);
    if (!source) { drop(id, 'unknown-source'); continue; }
    if (statusOf(source.rights, 'fetch') !== 'confirmed') { drop(id, 'fetch-withdrawn'); continue; }
    const entry = policy && policy.sources.get(source.id);
    let rights;
    if (entry) {
      if (!Array.isArray(rec.org)) { drop(id, 'organisation-not-recorded'); continue; }
      const d = decideItem({ source, org: rec.org, policy, now });
      if (d.decision === 'exclude') { drop(id, d.reason); continue; }
      rights = d.rights;
    } else rights = sourceRightsMap(source);
    const next = narrowRecord(rec, rights);
    if (Object.keys(next).length !== Object.keys(rec).length) { state.items[id] = next; narrowedCount++; }
  }
  for (const [reason, n] of Object.entries(byReason)) state.quarantine[`removed:${reason}`] = (state.quarantine[`removed:${reason}`] || 0) + n;
  // Source health entries for sources that are no longer permitted carry nothing worth keeping.
  for (const sid of Object.keys(state.sources || {})) { const s = sources.get(sid); if (!s || statusOf(s.rights, 'fetch') !== 'confirmed') delete state.sources[sid]; }
  return { removed, narrowed: narrowedCount, byReason };
}

// The production policy, config/item-policy.json. Read and validated on first use; a missing or invalid file throws, so
// the pipeline stops rather than running without the protection.
let cached = null;
export function productionItemPolicy() {
  if (!cached) cached = loadItemPolicy(JSON.parse(readFileSync(new URL('../../config/item-policy.json', import.meta.url), 'utf8')));
  return cached;
}
