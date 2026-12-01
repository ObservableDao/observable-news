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
export const STATED_SKEW_MS = 5 * 60_000;

// Comparison key for "is this a different headline?": NFKC, whitespace collapsed, case folded, spaces around punctuation
// removed. Two titles with the same key are the same wording for revision purposes; the displayed headline is still the
// publisher's exact text.
export function titleKey(t) {
  return String(t).normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase()
    .replace(/\s+([.,;:!?)\]”’%])/g, '$1').replace(/([(\[“‘])\s+/g, '$1');
}

// A publisher-stated time is kept only if it is a valid instant, strictly after publication, and not in the future
// (a few minutes' skew allowed). Otherwise it is dropped and never shown.
export function validStated(updatedIso, publishedAtIso, now) {
  if (!updatedIso) return null;
  const u = Date.parse(updatedIso), p = Date.parse(publishedAtIso);
  if (!Number.isFinite(u) || !Number.isFinite(p)) return null;
  if (u <= p || u > now + STATED_SKEW_MS) return null;
  return new Date(u).toISOString();
}

const keyOf = e => titleKey(e.t);
function pushRevision(rev, prev, nowTitle) {
  const first = rev ? rev.first : prev;
  const fk = keyOf(first);
  // Chronological previous titles after the first; a title is never kept twice (the first is never repeated, a repeated
  // title keeps its latest place), and the title that is now current is not kept as "earlier".
  const seenKeys = new Set([fk]); const recent = [];
  for (const e of [...(rev ? rev.recent : []), prev].reverse()) { const k = keyOf(e); if (seenKeys.has(k) || k === titleKey(nowTitle)) continue; seenKeys.add(k); recent.unshift(e); }
  return { n: Math.min(MAX_REVISIONS, (rev ? rev.n : 0) + 1), first, recent: recent.slice(-RECENT_KEPT) };
}

// Applies what the feed says now to a stored record whose title is held. `history` is the item's effective history right,
// `stated` an already validated publisher time (or null). Returns a new record; the input is not changed.
export function applyTitle(rec, title, { now, history, stated = null }) {
  const out = { ...rec }; const nowIso = new Date(now).toISOString();
  if (rec.title !== title) {
    if (history === 'confirmed' && titleKey(rec.title) !== titleKey(title)) {
      const prev = { t: rec.title }; if (rec.ts) prev.seen = rec.ts; if (rec.stated) prev.stated = rec.stated;
      out.rev = pushRevision(rec.rev, prev, title);
      out.ts = nowIso;
    }
    out.title = title;
    if (!stated) delete out.stated;       // the stated time described the previous version
  }
  if (stated) out.stated = stated;
  if (history === 'confirmed') { if (!out.ts) out.ts = nowIso; } else { delete out.rev; delete out.ts; }
  return out;
}

// What a brand-new stored record carries for these features, read from the item as normalised.
export function newRecordExtras({ history, stated, now }) {
  const x = {};
  if (stated) x.stated = stated;
  if (history === 'confirmed') x.ts = new Date(now).toISOString();
  return x;
}

// Drops previous titles, oldest-published first, until the serialised state fits `limit` bytes. Previous titles go first;
// current data is never dropped and the limit is never raised. Returns how many records lost their history.
export function enforceHistoryBudget(state, limit) {
  const size = () => Buffer.byteLength(JSON.stringify(state));
  if (size() <= limit) return 0;
  const withRev = Object.values(state.items).filter(r => r.rev).sort((a, b) => (a.publishedAt < b.publishedAt ? -1 : 1));
  let dropped = 0;
  for (const r of withRev) { delete r.rev; dropped++; if (size() <= limit) break; }
  return dropped;
}

// ---------- correction signals ----------
// config/correction-signals.json: { version: 1, sources: { <sourceId>: [mapping, ...] } }. A mapping is:
//   { id, version, field: 'category', values: [exact category value, ...], kind: 'correction'|'retraction',
//     evidence: { ref, reviewedAt }, expires? }
// No source has a mapping today. A mapping names an exact feed field and exact values the publisher itself uses; nothing
// is matched by meaning.
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const day = ms => new Date(ms).toISOString().slice(0, 10);
export const SIGNAL_VERSION = 1;
export function validateSignals(raw) {
  const errs = [];
  if (!raw || typeof raw !== 'object' || raw.version !== SIGNAL_VERSION) return [`version must be ${SIGNAL_VERSION}`];
  if (!raw.sources || typeof raw.sources !== 'object' || Array.isArray(raw.sources)) return ['sources must be an object keyed by source id'];
  for (const [sid, list] of Object.entries(raw.sources)) {
    if (!Array.isArray(list)) { errs.push(`${sid}: must be a list`); continue; }
    const ids = new Set();
    list.forEach((m, i) => {
      const at = `${sid}[${i}]`;
      if (!m || typeof m !== 'object') { errs.push(`${at}: must be an object`); return; }
      if (!/^[a-z0-9][a-z0-9-]*$/.test(m.id || '')) errs.push(`${at}.id must be lower-case letters, digits and hyphens`); else if (ids.has(m.id)) errs.push(`${at}.id repeated`); else ids.add(m.id);
      if (!Number.isInteger(m.version) || m.version < 1) errs.push(`${at}.version must be a positive integer`);
      if (m.field !== 'category') errs.push(`${at}.field must be "category" (the only field a mapping may read)`);
      if (!Array.isArray(m.values) || !m.values.length || m.values.some(v => typeof v !== 'string' || !v.trim())) errs.push(`${at}.values must list exact values`);
      if (!['correction', 'retraction'].includes(m.kind)) errs.push(`${at}.kind must be "correction" or "retraction"`);
      if (!m.evidence || typeof m.evidence.ref !== 'string' || !m.evidence.ref.trim() || !DATE.test(m.evidence.reviewedAt || '')) errs.push(`${at}: a mapping needs evidence {ref, reviewedAt}`);
      if (m.expires !== undefined && !DATE.test(m.expires)) errs.push(`${at}.expires must be YYYY-MM-DD`);
    });
  }
  return errs;
}

export function loadSignals(raw) {
  const errs = validateSignals(raw);
  if (errs.length) throw new Error(`correction signals rejected:\n  ${errs.join('\n  ')}`);
  const bySource = new Map(Object.entries(raw.sources).map(([sid, list]) => [sid, list.map(m => Object.freeze({ ...m, keys: new Set(m.values.map(v => titleKey(v))) }))]));
  const usable = (m, now) => m.evidence.reviewedAt <= day(now) && !(m.expires && day(now) > m.expires);
  return Object.freeze({
    bySource,
    // The signal an item's feed copy carries, from the reviewed mappings only. A copy that names both a correction and a
    // retraction value carries neither: it is ambiguous, and nothing is guessed.
    read(sourceId, categories, now) {
      const hits = new Set(); let which = null;
      for (const m of bySource.get(sourceId) || []) {
        if (!usable(m, now)) continue;
        if ((categories || []).some(c => m.keys.has(titleKey(c)))) { hits.add(m.kind); which = m; }
      }
      return hits.size === 1 ? { kind: which.kind, signal: `${which.id}@${which.version}` } : null;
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
