// Headline revisions, publisher-stated times and explicit correction signals (M2A step A3).
// Design: docs/attribution/A3-CORRECTIONS-PROPOSAL.md. Principles, each one tested:
//   * The CURRENT headline always follows the publisher's exact wording; that needs only the headline right.
//   * PREVIOUS headlines are kept only under the separate `headline-history` right (item-policy.effectiveHistory), at most
//     five titles per item in all: the current one, the first recorded, and up to three others. Nothing is inferred.
//   * A change that vanishes under normalisation (case, spacing, Unicode form, punctuation spacing) updates the current
//     headline silently and is NOT a revision.
//   * Observed times (`ts`, `seen`) are the time of an Observable run and never described as when the publisher changed
//     anything; the publisher-stated time (`stated`) is separate and accepted only when it validates.
//   * A correction or retraction is shown ONLY from a reviewed, evidenced mapping of an exact feed field and value.
//     Wording, a changed headline, a missing item or an unavailable article never produce one.
import { readFileSync } from 'node:fs';

export const MAX_REVISIONS = 99;       // cap on the count `n`
export const RECENT_KEPT = 3;          // previous titles kept besides the first

// ---------- ONE timestamp rule, used by the collector, the sweep, the snapshot and the validator ----------
// Every time an item carries is checked by the two functions below and nowhere else.
//   * A PUBLISHER time (`stated`, the publisher's own time for a version) must parse, be strictly after the item's
//     publication time, and be no later than the checking time plus CLOCK_SKEW_MS.
//   * An OBSERVED time (`ts`, a stored `seen`, a correction's `seen`: the time of an Observable run) must parse, be no
//     earlier than the publication time less PUBLICATION_LEAD_MS, and be no later than the checking time plus CLOCK_SKEW_MS.
// CLOCK_SKEW_MS (5 minutes) is the one small allowance for clocks that disagree (the publisher's, the collector's, the
// builder's); it is applied only to "not in the future" and never to "after publication". PUBLICATION_LEAD_MS (1 hour) is
// not a second skew: it is the admission tolerance the collector already applies (normalise.mjs accepts a publication time
// up to an hour ahead), so an item admitted that way is seen before its stated publication time. "Checking time" is the run
// time in the collector and the sweep, and the build time in the snapshot and the validator. A value that fails is dropped
// and never shown; a stored value is never trusted because an earlier run kept it.
export const CLOCK_SKEW_MS = 5 * 60_000;
export const PUBLICATION_LEAD_MS = 60 * 60_000;
const TIME_FLOOR = Date.UTC(1990, 0, 1);
const instantMs = v => { if (typeof v !== 'string') return null; const ms = Date.parse(v); return Number.isFinite(ms) && ms >= TIME_FLOOR ? ms : null; };
export function validPublisherTime(v, publishedAtIso, now) {
  const u = instantMs(v), p = instantMs(publishedAtIso);
  if (u === null || p === null || u <= p || u > now + CLOCK_SKEW_MS) return null;
  return new Date(u).toISOString();
}
export function validObservedTime(v, publishedAtIso, now) {
  const u = instantMs(v), p = instantMs(publishedAtIso);
  if (u === null || p === null || u < p - PUBLICATION_LEAD_MS || u > now + CLOCK_SKEW_MS) return null;
  return new Date(u).toISOString();
}
export const validStated = validPublisherTime;   // the name normalise.mjs uses
const okPub = (v, pub, now) => validPublisherTime(v, pub, now) === v;       // a STORED value must also be in canonical form
const okObs = (v, pub, now) => validObservedTime(v, pub, now) === v;

// A stored record with every invalid time removed (a correction label whose observation time is invalid is removed whole:
// it cannot be shown without a time it can stand behind). Returns the same object when nothing changes.
export function cleanTimes(rec, now) {
  const pub = rec.publishedAt; let out = rec;
  const set = (k, v) => { if (out === rec) out = { ...rec }; if (v === undefined) delete out[k]; else out[k] = v; };
  if (rec.stated !== undefined && !okPub(rec.stated, pub, now)) set('stated', undefined);
  if (rec.ts !== undefined && !okObs(rec.ts, pub, now)) set('ts', undefined);
  if (rec.corr && !okObs(rec.corr.seen, pub, now)) set('corr', undefined);
  if (rec.rev) {
    const fix = e => { if (!e) return e; let x = e; if (e.stated !== undefined && !okPub(e.stated, pub, now)) { x = { ...x }; delete x.stated; } if (e.seen !== undefined && !okObs(e.seen, pub, now)) { x = { ...x }; delete x.seen; } return x; };
    const first = fix(rec.rev.first), recent = rec.rev.recent.map(fix);
    if (first !== rec.rev.first || recent.some((x, i) => x !== rec.rev.recent[i])) set('rev', { ...rec.rev, first, recent });
  }
  return out;
}
// The same rule applied to a SNAPSHOT item (fields at, stated, seenAt, rev.earlier[], corr). Returns problem strings.
export function snapshotTimeProblems(it, now) {
  const e = [], pub = it.at;
  if (it.stated !== undefined && !okPub(it.stated, pub, now)) e.push('publisher time invalid, not after publication, or in the future');
  if (it.seenAt !== undefined && !okObs(it.seenAt, pub, now)) e.push('observed time invalid, before publication, or in the future');
  if (it.corr && !okObs(it.corr.seen, pub, now)) e.push('correction observation time invalid, before publication, or in the future');
  for (const x of (it.rev && it.rev.earlier) || []) {
    if (x.stated !== undefined && !okPub(x.stated, pub, now)) e.push('an earlier headline has an invalid publisher time');
    if (x.seen !== undefined && !okObs(x.seen, pub, now)) e.push('an earlier headline has an invalid observed time');
  }
  return e;
}

// Comparison key for "is this a different headline?": NFKC, whitespace collapsed, case folded, spaces around punctuation
// removed. Two titles with the same key are the same wording for revision purposes; the displayed headline is still the
// publisher's exact text.
export function titleKey(t) {
  return String(t).normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase()
    .replace(/\s+([.,;:!?)\]”’%])/g, '$1').replace(/([(\[“‘])\s+/g, '$1');
}

const keyOf = e => titleKey(e.t);
// `hp` is the count of revisions whose titles were dropped to fit the state budget (enforceHistoryBudget). While it is set, the
// oldest title kept is NOT the first Observable recorded: a later revision starts a `partial` history, never a claim to a first.
function pushRevision(rec, prev, nowTitle) {
  const rev = rec.rev;
  const first = rev ? rev.first : prev;
  const fk = keyOf(first);
  // Chronological previous titles after the first; a title is never kept twice (the first is never repeated, a repeated
  // title keeps its latest place), and the title that is now current is not kept as "earlier".
  const seenKeys = new Set([fk]); const recent = [];
  for (const e of [...(rev ? rev.recent : []), prev].reverse()) { const k = keyOf(e); if (seenKeys.has(k) || k === titleKey(nowTitle)) continue; seenKeys.add(k); recent.unshift(e); }
  const base = rev ? rev.n : (rec.hp || 0);
  const out = { n: Math.min(MAX_REVISIONS, base + 1), first, recent: recent.slice(-RECENT_KEPT) };
  if (rev ? rev.partial : rec.hp) out.partial = true;
  return out;
}

// Applies what the feed says now to a stored record whose title is held. `history` is the item's effective history right,
// `stated` an already validated publisher time (or null). Returns a new record; the input is not changed.
export function applyTitle(rec, title, { now, history, stated = null }) {
  const out = { ...rec }; const nowIso = new Date(now).toISOString();
  if (rec.title !== title) {
    if (history === 'confirmed' && titleKey(rec.title) !== titleKey(title)) {
      const prev = { t: rec.title }; if (rec.ts) prev.seen = rec.ts; if (rec.stated) prev.stated = rec.stated;
      out.rev = pushRevision(rec, prev, title);
      delete out.hp;
      out.ts = nowIso;
    }
    out.title = title;
    if (!stated) delete out.stated;       // the stated time described the previous version
  }
  if (stated) out.stated = stated;
  if (history === 'confirmed') { if (!out.ts) out.ts = nowIso; } else { delete out.rev; delete out.ts; delete out.hp; }
  return out;
}

// What a brand-new stored record carries for these features, read from the item as normalised. The publisher time is display
// metadata under the headline right, so it is carried only where the item's effective headline right is confirmed; the
// observed time only with the history right (which itself needs the headline right).
export function newRecordExtras({ history, headline, stated, now }) {
  const x = {};
  if (headline === 'confirmed' && stated) x.stated = stated;
  if (headline === 'confirmed' && history === 'confirmed') x.ts = new Date(now).toISOString();
  return x;
}

// Keeps the serialised state within `limit` bytes by dropping HISTORY only, never current data and never raising the limit.
// Tier 1 drops previous titles, oldest-published first; the record keeps `hp` (how many revisions it had) so that a later
// revision does not claim a newly retained title is the first one recorded. Tier 2, only if that is not enough, drops the
// observed time of the current headline, oldest-published first. Returns how many records lost previous titles.
export function enforceHistoryBudget(state, limit) {
  // The state is measured once; each change then adjusts the total by exactly the change in that one record's serialised length
  // (the key and separator around a record do not change), so this is linear in the number of records, not quadratic.
  const bytes = o => Buffer.byteLength(JSON.stringify(o));
  let total = bytes(state);
  if (total <= limit) return 0;
  const byAge = (a, b) => (a.publishedAt < b.publishedAt ? -1 : a.publishedAt > b.publishedAt ? 1 : a.id < b.id ? -1 : 1);
  const change = (r, f) => { const before = bytes(r); f(r); total += bytes(r) - before; };
  let dropped = 0;
  for (const r of Object.values(state.items).filter(r => r.rev).sort(byAge)) {
    change(r, x => { x.hp = x.rev.n; delete x.rev; }); dropped++;
    if (total <= limit) return dropped;
  }
  for (const r of Object.values(state.items).filter(r => r.ts !== undefined).sort(byAge)) { change(r, x => { delete x.ts; }); if (total <= limit) break; }
  return dropped;
}

// ---------- correction signals ----------
// config/correction-signals.json: { version: 1, sources: { <sourceId>: [mapping, ...] } }. A mapping is:
//   { id, version, purpose: 'display-publisher-mark', field: 'category', values: [exact category value, ...],
//     kind: 'correction'|'retraction', evidence: { ref, reviewedAt }, expires? }
// No source has a mapping today. A mapping names an exact feed field and the exact values the publisher itself uses, for ONE
// reviewed purpose: showing the publisher's own mark on the item's story page. It is not permission to analyse, classify,
// store or reuse the category field for anything else: the collector reads a feed copy only where the item's effective
// fetch, headline AND analyse rights are confirmed (the category field is analysis input), and what is stored is the mapping
// id and version, the kind, and the observation time, never a category value.
//
// MATCHING IS EXACT. A feed copy's category values are those the feed parser produced (markup decoded, whitespace trimmed,
// at most 8 values of at most 60 characters, duplicates removed; see feed.mjs). A mapping value matches a category value only
// if the two strings are identical: no case folding, no Unicode normalisation, no trimming, no punctuation or whitespace
// rules. A reviewer who wants "Correction" and "correction" must list both. A value may belong to only one mapping of a source.
export const SIGNAL_VERSION = 1;
export const SIGNAL_PURPOSE = 'display-publisher-mark';
const dateOk = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
const day = ms => new Date(ms).toISOString().slice(0, 10);
export function validateSignals(raw) {
  const errs = [];
  if (!raw || typeof raw !== 'object' || raw.version !== SIGNAL_VERSION) return [`version must be ${SIGNAL_VERSION}`];
  if (!raw.sources || typeof raw.sources !== 'object' || Array.isArray(raw.sources)) return ['sources must be an object keyed by source id'];
  for (const [sid, list] of Object.entries(raw.sources)) {
    if (!Array.isArray(list)) { errs.push(`${sid}: must be a list`); continue; }
    const ids = new Set(), valueOwner = new Map();
    list.forEach((m, i) => {
      const at = `${sid}[${i}]`;
      if (!m || typeof m !== 'object') { errs.push(`${at}: must be an object`); return; }
      if (!/^[a-z0-9][a-z0-9-]*$/.test(m.id || '')) errs.push(`${at}.id must be lower-case letters, digits and hyphens`); else if (ids.has(m.id)) errs.push(`${at}.id repeated`); else ids.add(m.id);
      if (!Number.isInteger(m.version) || m.version < 1) errs.push(`${at}.version must be a positive integer`);
      if (m.purpose !== SIGNAL_PURPOSE) errs.push(`${at}.purpose must be "${SIGNAL_PURPOSE}" (a mapping is for showing the publisher's own mark and nothing else)`);
      if (m.field !== 'category') errs.push(`${at}.field must be "category" (the only field a mapping may read)`);
      if (!Array.isArray(m.values) || !m.values.length || m.values.some(v => typeof v !== 'string' || !v.length || v !== v.trim() || v.length > 60)) errs.push(`${at}.values must list exact values: non-empty, no leading or trailing space, at most 60 characters`);
      else for (const v of m.values) { if (valueOwner.has(v) && valueOwner.get(v) !== m.id) errs.push(`${at}: value "${v}" is already used by mapping ${valueOwner.get(v)}`); else if (valueOwner.get(v) === m.id) errs.push(`${at}: value "${v}" is listed twice`); valueOwner.set(v, m.id); }
      if (!['correction', 'retraction'].includes(m.kind)) errs.push(`${at}.kind must be "correction" or "retraction"`);
      if (!m.evidence || typeof m.evidence.ref !== 'string' || !m.evidence.ref.trim() || !dateOk(m.evidence.reviewedAt)) errs.push(`${at}: a mapping needs evidence {ref, reviewedAt} with a real date`);
      if (m.expires !== undefined) { if (!dateOk(m.expires)) errs.push(`${at}.expires must be a real YYYY-MM-DD date`); else if (m.evidence && dateOk(m.evidence.reviewedAt) && m.expires < m.evidence.reviewedAt) errs.push(`${at}.expires is before the evidence was reviewed`); }
    });
  }
  return errs;
}

// A mapping that names a source the register does not have could never apply; it is an error, not a silent no-op.
export function signalSourceProblems(signals, register) {
  const ids = new Set(register.sources.map(s => s.id));
  return [...signals.bySource.keys()].filter(id => !ids.has(id)).map(id => `correction mapping names unknown source ${id}`);
}

export function loadSignals(raw) {
  const errs = validateSignals(raw);
  if (errs.length) throw new Error(`correction signals rejected:\n  ${errs.join('\n  ')}`);
  const bySource = new Map(Object.entries(raw.sources).map(([sid, list]) => [sid, list.map(m => Object.freeze({ ...m, valueSet: new Set(m.values) }))]));
  const usable = (m, now) => m.evidence.reviewedAt <= day(now) && !(m.expires && day(now) > m.expires);
  return Object.freeze({
    bySource,
    // What ONE feed copy says, by the reviewed mappings only, in exactly one of three states:
    //   { state: 'none' }       no usable mapping matches a category of this copy;
    //   { state: 'signal', kind, signal: 'id@version' }   exactly one usable mapping matches;
    //   { state: 'ambiguous' }  more than one matches (for example one correction value and one retraction value): nothing is guessed.
    read(sourceId, categories, now) {
      const hits = [];
      for (const m of bySource.get(sourceId) || []) if (usable(m, now) && (categories || []).some(c => m.valueSet.has(c))) hits.push(m);
      if (!hits.length) return { state: 'none' };
      if (hits.length > 1) return { state: 'ambiguous' };
      return { state: 'signal', kind: hits[0].kind, signal: `${hits[0].id}@${hits[0].version}` };
    },
    // A stored signal is still supported only by the SAME mapping id and version, evidenced and unexpired today.
    supports(corr, sourceId, now) {
      if (!corr || typeof corr.signal !== 'string') return false;
      const m = (bySource.get(sourceId) || []).find(x => `${x.id}@${x.version}` === corr.signal);
      return !!m && m.kind === corr.kind && usable(m, now);
    },
  });
}
export const NO_SIGNAL_MAPPINGS = loadSignals({ version: SIGNAL_VERSION, sources: {} });

let cached = null;
export function productionSignals() {
  if (!cached) cached = loadSignals(JSON.parse(readFileSync(new URL('../../config/correction-signals.json', import.meta.url), 'utf8')));
  return cached;
}
