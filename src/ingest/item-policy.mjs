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
//   4. EVERY ORGANISATION MUST BE RESOLVED. An item can name more than one publishing organisation (a joint publication).
//      Each one needs an applicable, evidenced, unexpired profile. An explicit exclusion on any of them excludes the item;
//      one unknown, missing or unsupported organisation excludes it; only when every organisation is approved does the
//      narrowest of their rights apply. One approved organisation never carries an unknown one with it.
//   5. NOTHING IS INFERRED. The organisation is read from one declared feed field and matched EXACTLY (after trimming,
//      collapsing spaces, Unicode compatibility folding and lower-casing). No substring, no domain, no similarity.
//      A feed's generic categories are NOT organisation names: a category field is used only through a declared prefix
//      (organisation.categoryPrefix), and only the categories carrying it are read as organisations.
//   6. RETAINED ITEMS FOLLOW THE CURRENT PERMISSION. sweepState re-decides every stored item against the current register
//      and policy: a narrowed right strips what it no longer allows; a withdrawn or unknown permission removes the item.
//
// A source with no entry in the policy is untouched: its source-level rights apply as before.
import { needsByline } from '../sources/attribution.mjs';
import { readFileSync } from 'node:fs';
import { cleanTimes } from './revisions.mjs';
// The register's right names. Duplicated here so this module imports nothing from the register (which uses it for
// eligibility); a test asserts the two lists are identical.
export const RIGHTS = ['fetch', 'analyse', 'group', 'headline', 'excerpt', 'images', 'embed'];

// A3: the right to RETAIN and show previous headlines. It is deliberately NOT in RIGHTS above: it is not a purpose
// prerequisite, never counts towards a usable right, readiness or coverage, and is absent for every source and profile unless a
// reviewer records it. It is effective only where the item's headline right is effective (see effectiveHistory).
export const HISTORY_RIGHT = 'headline-history';
export const POLICY_VERSION = 1;
// Order of strictness. Narrowing takes the lesser of two statuses.
export const RIGHT_RANK = Object.freeze({ 'not-permitted': 0, absent: 1, pending: 2, confirmed: 3 });
const STATUSES = Object.keys(RIGHT_RANK);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const realDay = d => typeof d === 'string' && DATE.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d);
export const ymd = ms => new Date(ms).toISOString().slice(0, 10);

// Grouping needs every prerequisite of the readiness purpose "grouping" (src/sources/eligibility.mjs PURPOSES.grouping): the
// feed is fetched, its text may be analysed, and grouping is permitted. Duplicated here (this module imports nothing from the
// register) and asserted identical by a test, so an actual grouping decision and readiness eligibility cannot drift apart.
export const GROUPING_REQUIRES = Object.freeze(['fetch', 'analyse', 'group']);
export const mayGroup = rights => !!rights && GROUPING_REQUIRES.every(r => rights[r] === 'confirmed');

export const normaliseOrg = s => String(s).normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
const statusOf = (rights, r) => (rights && rights[r] && STATUSES.includes(rights[r].status ?? rights[r]) ? (rights[r].status ?? rights[r]) : 'absent');
const lesser = (a, b) => (RIGHT_RANK[a] <= RIGHT_RANK[b] ? a : b);
// The source's own right as recorded in the register. Evidence for a confirmed right is a register-level invariant, checked
// for the real register in CI (test A4-22) and by the launch gate; the pipeline reads the recorded status.
const srcStatus = (source, r) => statusOf(source.rights, r);
// A3: the default for any caller that passes no reviewed correction-signal mappings: nothing is supported, so a stored
// signal is dropped. The production mappings are config/correction-signals.json (src/ingest/revisions.mjs).
export const NO_SIGNALS = Object.freeze({ supports: () => false });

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
    // A feed's generic categories are not organisation names. A category field is usable only through a declared prefix,
    // so that only the categories that carry it are read as organisations.
    if (org && org.status === 'resolved' && org.from === 'category' && !(typeof org.categoryPrefix === 'string' && normaliseOrg(org.categoryPrefix))) errs.push(`${at}.organisation.categoryPrefix is required when from is "category": generic categories are not organisation names`);
    if (org && org.from === 'author' && org.categoryPrefix !== undefined) errs.push(`${at}.organisation.categoryPrefix applies only to a category field`);
    if (!Array.isArray(e.profiles)) { errs.push(`${at}.profiles must be a list`); continue; }
    const ids = new Set(), seenValue = new Map();
    e.profiles.forEach((p, i) => {
      const pa = `${at}.profiles[${i}]`;
      if (!p || typeof p !== 'object') { errs.push(`${pa}: must be an object`); return; }
      if (!/^[a-z0-9][a-z0-9-]*$/.test(p.id || '')) errs.push(`${pa}.id must be lower-case letters, digits and hyphens`);
      else if (ids.has(p.id)) errs.push(`${pa}.id "${p.id}" is repeated`); else ids.add(p.id);
      if (!Array.isArray(p.match) || !p.match.length || p.match.some(m => typeof m !== 'string' || !normaliseOrg(m))) errs.push(`${pa}.match must list exact organisation values`);
      else for (const m of p.match) {
        const k = normaliseOrg(m);
        if (seenValue.has(k) && seenValue.get(k) !== p.id) errs.push(`${pa}: "${m}" is already matched by profile "${seenValue.get(k)}": one organisation, one profile (conflicting profiles are refused, not merged)`);
        else seenValue.set(k, p.id);
      }
      if (!['allow', 'exclude'].includes(p.action)) errs.push(`${pa}.action must be "allow" or "exclude"`);
      if (p.action === 'exclude' && !(typeof p.reason === 'string' && p.reason.trim())) errs.push(`${pa}: an exclusion needs a reason`);
      if (p.action === 'allow') {
        const ev = p.evidence;
        if (!ev || typeof ev.ref !== 'string' || !ev.ref.trim() || !realDay(ev.reviewedAt)) errs.push(`${pa}: an allowing profile needs evidence {ref, reviewedAt} (a profile with none is unresolved, so its items are excluded)`);
        if (p.expires !== undefined && !realDay(p.expires)) errs.push(`${pa}.expires must be YYYY-MM-DD`);
        if (realDay(p.expires) && ev && realDay(ev.reviewedAt) && p.expires < ev.reviewedAt) errs.push(`${pa}.expires is before the evidence was reviewed`);
        if (!p.rights || typeof p.rights !== 'object') errs.push(`${pa}.rights must say, right by right, what is kept`);
        else for (const [r, st] of Object.entries(p.rights)) {
          if (!RIGHTS.includes(r) && r !== HISTORY_RIGHT) errs.push(`${pa}.rights.${r}: not a register right`);
          if (!STATUSES.includes(st)) errs.push(`${pa}.rights.${r}: unknown status "${st}"`);
        }
      }
    });
    if (org && org.status === 'unresolved' && e.profiles.some(p => p && p.action === 'allow')) errs.push(`${at}: an allowing profile cannot sit beside an unresolved organisation field: nothing can be matched, so it would never apply`);
  }
  return errs;
}

// How a source's organisation is read, as one comparable string. It is stored with every item's organisation, so a later
// change of field or prefix can never be mistaken for the field the stored value came from.
export const selectorOf = org => (org.from === 'author' ? 'author' : `category:${normaliseOrg(org.categoryPrefix || '')}`);

// A validated, frozen policy. Throws on any error: a policy that is not understood must never be half-applied.
export function loadItemPolicy(raw, register = null) {
  const errs = validateItemPolicy(raw, register);
  if (errs.length) throw new Error(`item policy rejected:\n  ${errs.join('\n  ')}`);
  const sources = new Map();
  for (const [sid, e] of Object.entries(raw.sources)) {
    sources.set(sid, Object.freeze({
      from: e.organisation.from, resolved: e.organisation.status === 'resolved',
      prefix: e.organisation.from === 'category' ? normaliseOrg(e.organisation.categoryPrefix || '') : null,
      selector: selectorOf(e.organisation),
      profiles: Object.freeze(e.profiles.map(p => Object.freeze({ ...p, keys: new Set(p.match.map(normaliseOrg)) }))),
    }));
  }
  return Object.freeze({ version: POLICY_VERSION, sources });
}
export const NO_ITEM_POLICY = Object.freeze({ version: POLICY_VERSION, sources: new Map() });
export const requiresItemPolicy = (policy, sourceId) => !!policy && policy.sources.has(sourceId);

// ---------- the decision ----------

// The organisation values an item offers, normalised and de-duplicated. `entry` is the source's compiled policy entry.
// Author: the one author value. Category: only categories that carry the declared prefix, with the prefix removed; a
// prefixed category with nothing after the prefix is kept as an empty value, which matches no profile (unresolved), so it
// can never be silently dropped. Other categories are ignored: they are not organisation names.
export function orgValues(raw, entry) {
  if (!raw || !entry) return [];
  if (entry.from === 'author') return [...new Set([raw.author].filter(v => typeof v === 'string').map(normaliseOrg).filter(Boolean))];
  const out = [];
  for (const c of raw.categories || []) {
    if (typeof c !== 'string') continue;
    const n = normaliseOrg(c);
    if (entry.prefix && n.startsWith(entry.prefix)) out.push(n.slice(entry.prefix.length).trim());
  }
  return [...new Set(out)];
}

// The source's right narrowed by one profile's, never widened. 
function narrowed(source, profileRights) {
  const out = {};
  for (const r of RIGHTS) out[r] = lesser(srcStatus(source, r), profileRights ? statusOf(profileRights, r) : 'confirmed');
  return out;
}
export function sourceRightsMap(source) { const out = {}; for (const r of RIGHTS) out[r] = srcStatus(source, r); return out; }

// A3. Whether previous headlines may be kept and shown for an item, given the decision made for it. The lesser of the
// source's and every applicable profile's `headline-history`; a profile that does not name the right gives none. It is
// 'absent' unless the item is allowed, its feed is fetched and its HEADLINE right is effective, so it can never keep or show
// anything the headline right does not, and it widens nothing A4 grants. `decision` is a decideItem / decideCopies result.
export function effectiveHistory({ source, decision, policy }) {
  if (!decision || decision.decision !== 'allow' || !decision.rights) return 'absent';
  if (decision.rights.fetch !== 'confirmed' || decision.rights.headline !== 'confirmed') return 'absent';
  let h = statusOf(source.rights, HISTORY_RIGHT);
  const entry = policy && policy.sources.get(source.id);
  if (entry) {
    const ids = new Set(decision.profile || []);
    const used = entry.profiles.filter(p => ids.has(p.id));
    if (!used.length) return 'absent';
    for (const p of used) h = lesser(h, statusOf(p.rights, HISTORY_RIGHT));
  }
  return h;
}

const exclude = reason => ({ decision: 'exclude', reason, rights: null, profile: null, org: [], orgFrom: null });

// Whether a profile can be relied on at a given UTC day: evidenced, the evidence not dated in the future, and not past its
// expiry. The expiry day itself is still valid (inclusive whole UTC days). Returns null when usable, else the reason.
export function profileUnusable(p, day) {
  if (p.action !== 'allow') return null;
  const ev = p.evidence;
  if (!ev || !realDay(ev.reviewedAt)) return `profile-unevidenced:${p.id}`;
  if (ev.reviewedAt > day) return `profile-evidence-future:${p.id}`;
  if (p.expires !== undefined && !realDay(p.expires)) return `profile-expiry-invalid:${p.id}`;
  if (p.expires && day > p.expires) return `profile-expired:${p.id}`;
  return null;
}

// decideItem: pure. For an item just read from a feed pass `raw`. To re-decide a STORED item pass its recorded `org` and
// `orgFrom` (how it was read); the record carries no other trace of the feed. Every organisation must be resolved.
export function decideItem({ source, raw = null, org = null, orgFrom = null, policy, now = Date.now() }) {
  if (!source || !source.rights) return exclude('unknown-source');
  const entry = policy && policy.sources.get(source.id);
  const base = sourceRightsMap(source);
  if (!entry) return { decision: 'allow', reason: 'source-level', rights: base, profile: null, org: [], orgFrom: null };
  if (!entry.resolved) return exclude('organisation-unresolved');
  let values;
  if (org !== null && org !== undefined) {
    // A stored decision stands only if it was read the way the policy reads it now. A value recorded from the author
    // field is not evidence for a policy that now reads categories (or a different prefix), and vice versa.
    if (!Array.isArray(org) || orgFrom !== entry.selector) return exclude('organisation-provenance');
    values = [...new Set(org.filter(v => typeof v === 'string').map(normaliseOrg))];
  } else values = orgValues(raw, entry);
  if (!values.length) return exclude('organisation-missing');
  const day = ymd(now);
  const per = values.map(v => entry.profiles.filter(p => p.keys.has(v)));
  // 1. An explicit exclusion on any organisation wins over everything.
  for (const ps of per) { const ex = ps.find(p => p.action === 'exclude'); if (ex) return exclude(`excluded:${ex.id}`); }
  // 2. Every organisation must have an applicable profile: one unknown organisation excludes the whole item.
  if (per.some(ps => !ps.length)) return exclude('organisation-unknown');
  // 3. Every applicable profile must be usable today (evidenced, not future-dated, not expired).
  const used = new Set();
  for (const ps of per) for (const p of ps) { const why = profileUnusable(p, day); if (why) return exclude(why); used.add(p); }
  // 4. All approved: the narrowest of their rights applies, and the item must still have a usable right.
  let rights = { ...base };
  for (const p of used) { const n = narrowed(source, p.rights); for (const r of RIGHTS) rights[r] = lesser(rights[r], n[r]); }
  if (rights.fetch !== 'confirmed') return exclude('fetch-not-permitted');
  if (rights.headline !== 'confirmed' && !mayGroup(rights)) return exclude('no-usable-right');
  const ids = [...used].map(p => p.id).sort();
  return { decision: 'allow', reason: `profile:${ids.join('+')}`, rights, profile: ids, org: values, orgFrom: entry.selector };
}

// SAME-SOURCE COPIES of one item (one URL listed more than once by one source in one collection run). They are decided
// together, before any admission or grouping, so that the order the copies arrive in can never decide permission:
//   * an explicit exclusion, or any unresolved or unusable permission, on ANY copy excludes the item: an allowing copy does
//     not rescue it;
//   * where every copy is permitted but their effective rights differ, the narrowest right of each kind applies, the
//     organisations are the union of those the copies named, and the combined rights must still leave a usable right;
//   * the exclusion reason is the alphabetically first one, so counts by reason do not depend on order either.
// A copy from ANOTHER source is never part of this: that source's own permission is its own (collect.mjs decides per source).
export function decideCopies({ source, raws, policy, now = Date.now() }) {
  const ds = raws.map(raw => decideItem({ source, raw, policy, now }));
  const ex = ds.filter(d => d.decision === 'exclude');
  if (ex.length) return { ...exclude(ex.map(d => d.reason).sort()[0]), copies: ds.length, conflict: ex.length !== ds.length };
  if (ds.length === 1) return { ...ds[0], copies: 1, conflict: false };
  const rights = { ...ds[0].rights };
  for (const d of ds.slice(1)) for (const r of RIGHTS) rights[r] = lesser(rights[r], d.rights[r]);
  const differ = ds.some(d => RIGHTS.some(r => d.rights[r] !== rights[r]));
  const entry = policy && policy.sources.get(source.id);
  if (rights.fetch !== 'confirmed') return { ...exclude('fetch-not-permitted'), copies: ds.length, conflict: true };
  if (entry && rights.headline !== 'confirmed' && !mayGroup(rights)) return { ...exclude('no-usable-right'), copies: ds.length, conflict: true };
  const profile = [...new Set(ds.flatMap(d => d.profile || []))].sort();
  const org = [...new Set(ds.flatMap(d => d.org || []))].sort();
  return { decision: 'allow', reason: entry ? `profile:${profile.join('+')}` : 'source-level', rights, profile: profile.length ? profile : null, org, orgFrom: ds[0].orgFrom, copies: ds.length, conflict: differ };
}

// POTENTIAL eligibility of a source under its item policy, for the readiness figures and the launch gate: which single
// profiles could let items through on `asOf`. It says what the policy permits in principle, not that any item is actually
// available: whether items exist is a fact about the feed, found item by item by decideItem. A purpose is met only when ONE
// usable profile (its rights narrowed by the source's) holds every prerequisite for it; rights of different organisations
// are never combined into a purpose that no single profile permits. `asOf` is a YYYY-MM-DD day or a time in milliseconds.
export function itemPolicyStatus(source, policy, asOf = Date.now()) {
  const entry = policy && policy.sources.get(source.id);
  if (!entry) return { required: false };
  const day = typeof asOf === 'number' ? ymd(asOf) : asOf;
  const usable = entry.resolved
    ? entry.profiles.filter(p => p.action === 'allow' && !profileUnusable(p, day)).map(p => ({ id: p.id, rights: narrowed(source, p.rights) })).filter(p => p.rights.fetch === 'confirmed')
    : [];
  return { required: true, potential: true, organisationResolved: entry.resolved, allowingProfiles: usable.length, profiles: usable, asOf: day };
}

// ---------- retained state ----------

// What a stored record may keep under a decision: the text fields follow the rights, exactly as compact() does at
// ingest. Returns the record with anything no longer permitted removed.
export function narrowRecord(rec, rights, history = 'absent') {
  const out = { ...rec };
  // A3: previous titles (and the time each was seen) need the history right; the publisher-stated time and any correction
  // signal need the headline right they are displayed under.
  if (history !== 'confirmed') { delete out.rev; delete out.ts; delete out.hp; }
  if (rights.headline !== 'confirmed') { delete out.stated; delete out.by; }   // `by`: an author credit, shown only with the headline it credits
  // A correction signal is read from the category field (analysis input) for one reviewed purpose, showing the publisher's own
  // mark; it therefore needs the headline right it is shown under AND the analyse right the field is read under. A mapping
  // grants neither (revisions.mjs).
  if (rights.headline !== 'confirmed' || rights.analyse !== 'confirmed') delete out.corr;
  if (rights.headline !== 'confirmed' && !mayGroup(rights)) delete out.title;
  if (!mayGroup(rights)) delete out.sh;
  if (rights.excerpt !== 'confirmed') delete out.excerpt;
  if (rights.analyse !== 'confirmed') delete out.cats;
  return out;
}

// Applies a decision to ONE stored record. Returns { rec } (possibly narrowed), or { drop: reason }. An item whose group
// right is no longer confirmed leaves its group: it takes a group of its own, so its stored hash and group id stop
// carrying a use that is no longer permitted. The other members of the group are not regrouped (group ids stay stable);
// that limit is documented in docs/attribution/A4-ITEM-PERMISSIONS.md.
export function applyDecisionToRecord(state, rec, source, policy, now, allocateGroupId = null, signals = NO_SIGNALS) {
  const entry = policy && policy.sources.get(source.id);
  if (sourceRightsMap(source).fetch !== 'confirmed') return { drop: 'fetch-withdrawn' };   // use stops at once, before anything else is read
  let rights, decision;
  if (entry) {
    if (!Array.isArray(rec.org)) return { drop: 'organisation-not-recorded' };
    const d = decideItem({ source, org: rec.org, orgFrom: rec.orgFrom ?? null, policy, now });
    if (d.decision === 'exclude') return { drop: d.reason };
    rights = d.rights; decision = d;
  } else { rights = sourceRightsMap(source); decision = { decision: 'allow', rights, profile: null }; }
  if (rights.fetch !== 'confirmed') return { drop: 'fetch-withdrawn' };
  const history = effectiveHistory({ source, decision, policy });
  let next = narrowRecord(rec, rights, history);
  if (next.by !== undefined && !needsByline(source)) { next = { ...next }; delete next.by; }   // the source no longer asks for an author credit
  // A stored correction signal stays only while the reviewed mapping that produced it is still evidenced and current.
  if (next.corr && !signals.supports(next.corr, source.id, now)) delete next.corr;
  // Every stored time is checked again by the one shared rule, whatever an earlier run kept.
  const cleaned = cleanTimes(next, now);
  let changed = Object.keys(cleaned).length !== Object.keys(rec).length || cleaned !== next;
  next = cleaned;
  // The new group id comes from `allocateGroupId` when the caller owns a live grouping index (the collector's Grouper), so
  // that one counter hands out every id in a run; otherwise from the stored counter (the sweep, before any index exists).
  if (rec.sh !== undefined && !mayGroup(rights) && rec.groupId) {
    if (allocateGroupId) next.groupId = allocateGroupId(); else { const gid = state.nextGroupId || 1; state.nextGroupId = gid + 1; next.groupId = `g${gid}`; }
    changed = true;
  }
  return { rec: next, changed, rights, history };
}

// Re-decides every stored item against the CURRENT register and policy. Mutates state.items and returns counts only.
// A source that is gone, or whose fetch right is no longer confirmed, loses all its items (use stops at once). An item
// of a policy source with no recorded organisation, or read by a different rule, is removed: its permission cannot be
// established.
export function sweepState(state, register, policy, now = Date.now(), signals = NO_SIGNALS) {
  const sources = new Map(register.sources.map(s => [s.id, s]));
  const byReason = {}; let removed = 0, narrowedCount = 0, ungrouped = 0;
  const drop = (id, reason) => { delete state.items[id]; removed++; byReason[reason] = (byReason[reason] || 0) + 1; };
  for (const [id, rec] of Object.entries(state.items)) {
    const source = sources.get(rec.sourceId);
    if (!source) { drop(id, 'unknown-source'); continue; }
    const r = applyDecisionToRecord(state, rec, source, policy, now, null, signals);
    if (r.drop) { drop(id, r.drop); continue; }
    if (r.changed) { if (r.rec.groupId !== rec.groupId) ungrouped++; state.items[id] = r.rec; narrowedCount++; }
  }
  for (const [reason, n] of Object.entries(byReason)) state.quarantine[`removed:${reason}`] = (state.quarantine[`removed:${reason}`] || 0) + n;
  // Source health entries for sources that are no longer permitted carry nothing worth keeping.
  for (const sid of Object.keys(state.sources || {})) { const s = sources.get(sid); if (!s || srcStatus(s, 'fetch') !== 'confirmed') delete state.sources[sid]; }
  return { removed, narrowed: narrowedCount, ungrouped, byReason };
}

// The production policy, config/item-policy.json. Read and validated on first use; a missing or invalid file throws, so
// the pipeline stops rather than running without the protection.
let cached = null;
export function productionItemPolicy() {
  if (!cached) cached = loadItemPolicy(JSON.parse(readFileSync(new URL('../../config/item-policy.json', import.meta.url), 'utf8')));
  return cached;
}
