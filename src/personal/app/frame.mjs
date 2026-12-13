// Observable Personal's frame (usability milestone U1, 13 December 2026): the date, freshness and manual Refresh status shown on every page.
//
// Content-free by construction: everything here is made from times, counts and fixed reason codes. No headline, excerpt, link or publisher wording
// ever reaches it, so it may appear in the stored shell and in /api/state.
//
//   - Times are shown in Europe/London, with GMT or BST worked out from the offset (not from a locale's zone name). Stored times are unchanged.
//   - "Today" is the computer's date when the page is served, never the date a set of pages was built.
//   - The last successful refresh, the most recent attempt and the next eligible time are kept apart; a source inside its retrieval interval is
//     "not due", never a failure.
//   - The most recent attempt is kept in state/health.json as `lastRefreshAttempt`: a small, validated, content-free record. An older health file
//     without it reads as "no attempt recorded"; a malformed one is ignored (and replaced at the next attempt), and no other field changes meaning.
const TZ = 'Europe/London';
const PARTS = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: 'long', day: 'numeric', weekday: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// The London wall-clock parts of an instant, and its offset from UTC in minutes (0 in winter, 60 in summer).
export function londonParts(ms) {
  const t = Math.floor(Number(ms) / 60_000) * 60_000;
  const p = Object.fromEntries(PARTS.formatToParts(new Date(t)).filter(x => x.type !== 'literal').map(x => [x.type, x.value]));
  const monthNo = MONTHS.indexOf(p.month) + 1;
  const wall = Date.UTC(Number(p.year), monthNo - 1, Number(p.day), Number(p.hour), Number(p.minute));
  return { ...p, monthNo, offset: Math.round((wall - t) / 60_000), dayKey: `${p.year}-${String(monthNo).padStart(2, '0')}-${String(p.day).padStart(2, '0')}` };
}
export const zoneOf = ms => { const o = londonParts(ms).offset; return o === 0 ? 'GMT' : o === 60 ? 'BST' : `UTC${o < 0 ? '-' : '+'}${Math.abs(o / 60)}`; };
export const todayLong = ms => { const p = londonParts(ms); return `${p.weekday} ${p.day} ${p.month} ${p.year}`; };             // Sunday 13 December 2026
export const todayShort = ms => { const p = londonParts(ms); return `${p.weekday.slice(0, 3)} ${p.day} ${p.month.slice(0, 3)}`; };  // Sun 13 Dec
export const clockTime = ms => { const p = londonParts(ms); return `${p.hour}:${p.minute} ${zoneOf(ms)}`; };                     // 01:55 GMT
export const londonWhen = ms => { const p = londonParts(ms); return `${p.day} ${p.month.slice(0, 3)} ${p.year}, ${p.hour}:${p.minute} ${zoneOf(ms)}`; };  // 13 Dec 2026, 01:55 GMT
// "today, 01:55 GMT", "yesterday, 22:41 GMT", "tomorrow, 00:10 GMT", or the full date: by London calendar days, so a DST change does not move a day.
export function relativeWhen(ms, now) {
  const a = londonParts(ms), b = londonParts(now);
  const days = Math.round((Date.parse(`${a.dayKey}T12:00:00Z`) - Date.parse(`${b.dayKey}T12:00:00Z`)) / 86_400_000);
  const word = days === 0 ? 'today' : days === -1 ? 'yesterday' : days === 1 ? 'tomorrow' : null;
  return word ? `${word}, ${a.hour}:${a.minute} ${zoneOf(ms)}` : londonWhen(ms);
}

// ---- the most recent attempt: classification, words, and the persisted record ----
export const COUNT_KEYS = ['read', 'notDue', 'failed', 'deferred', 'held', 'blocked', 'cancelled'];
export const OUTCOMES = ['refreshed', 'partial', 'not-due', 'unsuccessful', 'unavailable', 'refused', 'none'];
const CODE = /^[a-z0-9][a-z0-9:-]{0,79}$/;
const MAX_COUNT = 10_000;
const isIso = s => typeof s === 'string' && !Number.isNaN(Date.parse(s)) && new Date(Date.parse(s)).toISOString() === s;
// Sources that were due and were (or were to be) requested: read, failed, deferred to the next refresh or cancelled during it. Not-due, held and
// blocked sources were never eligible in this refresh, so they are not counted against it.
export const eligibleOf = c => c.read + c.failed + c.deferred + c.cancelled;
export function classifyAttempt(c) {
  const total = COUNT_KEYS.reduce((n, k) => n + c[k], 0), eligible = eligibleOf(c);
  if (total === 0) return 'none';
  if (eligible === 0) return c.notDue > 0 ? 'not-due' : 'unavailable';
  if (c.read === eligible) return 'refreshed';
  return c.read > 0 ? 'partial' : 'unsuccessful';
}
const zeroCounts = () => Object.fromEntries(COUNT_KEYS.map(k => [k, 0]));
// Counts from a standing Refresh's outcome classes (real-run.mjs: read, not-due, deferred, blocked, held, cancelled, superseded, failed).
export function countsFromOutcomes(outcomes) {
  const c = zeroCounts(), map = { read: 'read', 'not-due': 'notDue', failed: 'failed', deferred: 'deferred', held: 'held', blocked: 'blocked', cancelled: 'cancelled', superseded: 'cancelled' };
  for (const v of Object.values(outcomes || {})) { const k = map[v && v.outcome] || 'failed'; c[k]++; }
  return c;
}
// Counts from a preview refresh or a trial run's per-source statuses (ok, skipped, unavailable, cancelled, error).
export function countsFromStatuses(sources) {
  const c = zeroCounts();
  for (const v of Object.values(sources || {})) {
    const why = String((v && (v.reason || v.code)) || '');
    if (v && v.status === 'ok') c.read++;
    else if (/suspended|manual-review|redirect-requires-review/.test(why)) c.held++;
    else if (v && v.status === 'skipped') c.notDue++;
    else if (v && v.status === 'unavailable') c.blocked++;
    else if (v && v.status === 'cancelled') c.cancelled++;
    else c.failed++;
  }
  return c;
}
// The record kept in state/health.json. `reason` is a fixed code (never publisher wording), for an attempt that did not run or stopped early.
export function attemptRecord({ at, counts = null, refused = null, reason = null }) {
  const c = counts ? Object.fromEntries(COUNT_KEYS.map(k => [k, Math.max(0, Math.min(MAX_COUNT, Math.floor(Number(counts[k]) || 0)))])) : zeroCounts();
  const outcome = refused ? 'refused' : classifyAttempt(c), why = refused || reason;
  return { at: new Date(at).toISOString(), outcome, counts: c, ...(why && CODE.test(String(why)) ? { reason: String(why) } : {}) };
}
// Strict: anything that is not exactly the record above reads as null (no attempt recorded). Nothing is repaired or rewritten here.
export function validAttempt(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const keys = Object.keys(x); if (keys.some(k => !['at', 'outcome', 'counts', 'reason'].includes(k))) return null;
  if (!isIso(x.at) || !OUTCOMES.includes(x.outcome)) return null;
  if (!x.counts || typeof x.counts !== 'object' || Array.isArray(x.counts) || Object.keys(x.counts).length !== COUNT_KEYS.length) return null;
  for (const k of COUNT_KEYS) { const n = x.counts[k]; if (!Number.isInteger(n) || n < 0 || n > MAX_COUNT) return null; }
  if (x.reason !== undefined && (typeof x.reason !== 'string' || !CODE.test(x.reason))) return null;
  if (x.outcome !== 'refused' && classifyAttempt(x.counts) !== x.outcome) return null;
  return { at: x.at, outcome: x.outcome, counts: { ...x.counts }, ...(x.reason ? { reason: x.reason } : {}) };
}
export const readLastAttempt = health => validAttempt(health && health.lastRefreshAttempt);
// The last successful refresh, as health.json has always kept it (unchanged meaning): null when absent or not a time.
export const readLastSuccess = health => (health && isIso(health.lastSuccessfulRefresh) ? health.lastSuccessfulRefresh : null);

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const REASON_WORDS = {
  'another-collection-running': 'another Observable window was collecting for this home',
  'already-refreshing': 'a refresh was already running',
  'collection-lock-ambiguous': 'an earlier collection lock could not be proved abandoned',
  'collection-lock-refused': 'the collection lock could not be taken',
  'unsupported-filesystem': 'this home is on a volume without hard links',
  'retrieval-state-unreadable': 'the retrieval record on this computer cannot be read',
  'retrieval-state-write-failed': 'the retrieval record on this computer could not be saved',
  'configuration-unusable': 'the configuration cannot be used',
  'ledger-unreadable': 'the standing approvals cannot be read',
  'no-approved-run': 'no approved run is available',
  superseded: 'a change was made while it ran, so nothing was kept',
  'session-closed': 'the session was closed',
  'next-time-unknown': 'the next eligible time cannot be worked out from the retrieval record',
  'not-known': 'the refresh state could not be read',
};
export const reasonWords = code => REASON_WORDS[code] || (code ? `it did not start or did not finish (${code})` : 'it did not start or did not finish');
// One sentence for an attempt, e.g. "Refreshed 1 of 2 eligible sources; 1 failed, 1 not due yet".
export function attemptWords(a) {
  const c = a.counts, e = eligibleOf(c), extra = [];
  if (a.outcome !== 'not-due' && c.notDue) extra.push(`${c.notDue} not due yet`);
  if (c.failed) extra.push(`${c.failed} failed`);
  if (c.deferred) extra.push(`${c.deferred} deferred to the next refresh`);
  if (c.cancelled) extra.push(`${c.cancelled} cancelled`);
  if (c.held) extra.push(`${c.held} suspended or held for review`);
  if (c.blocked) extra.push(`${c.blocked} not permitted now`);
  const tail = extra.length ? `; ${extra.join(', ')}` : '';
  switch (a.outcome) {
    case 'refreshed': case 'partial': return `Refreshed ${c.read} of ${plural(e, 'eligible source')}${tail}`;
    case 'not-due': return `No sources were due, so nothing was requested${tail}`;
    case 'unsuccessful': return `Refresh unsuccessful${tail}`;
    case 'unavailable': return `No source could be refreshed${tail}`;
    case 'refused': return `Refresh did not run: ${reasonWords(a.reason)}`;
    default: return 'No source is set up for refreshing';
  }
}

// ---- readiness: what a press would do now, from the persisted restrictions (never a request) ----
// { kind, state, due, notDue, held, blocked, next (ms or null), reasons: [code], unknown?: code }
//   state 'ready'       at least one source is due;
//         'not-due'     none is due, and at least one will be at `next` (its interval, back-off or origin batch period);
//         'unavailable' none is due or will become due by waiting (suspended, held for review, not approved or not permitted);
//         'none'        no subscribed source at all;
//         'unknown'     the state cannot be worked out (`unknown` names why); no time is invented;
//         'trial'       a single-use trial session.
export function readinessFrom(perSource, { kind }) {
  const r = { kind, state: 'none', due: 0, notDue: 0, held: 0, blocked: 0, next: null, reasons: [] };
  for (const v of Object.values(perSource)) {
    if (v.state === 'due') r.due++;
    else if (v.state === 'not-due') { r.notDue++; const u = Date.parse(v.until); if (Number.isFinite(u) && (r.next === null || u < r.next)) r.next = u; }
    else if (v.state === 'held') r.held++;
    else { r.blocked++; if (v.reason && !r.reasons.includes(v.reason)) r.reasons.push(v.reason); }
  }
  r.state = r.due ? 'ready' : r.notDue ? (r.next === null ? 'unknown' : 'not-due') : (r.held || r.blocked) ? 'unavailable' : 'none';
  if (r.state === 'unknown') r.unknown = 'next-time-unknown';
  return r;
}
const BLOCK_WORDS = { 'no-standing-approval': 'no standing approval', 'permission-not-effective': 'its permission is not in effect', 'same-origin-mismatch': 'its limits differ from others at the same address' };
const blockWord = code => BLOCK_WORDS[code] || (/^approval-/.test(code) ? `its approval ${code.slice(9).replace(/-/g, ' ')}` : /^eligibility-not-verified/.test(code) ? 'its trial evidence could not be verified' : 'not permitted now');

// ---- the view the frame shows, and its HTML ----
// `link` points to where the detail is (Sources, or Reading now while stories arrive). `alert` marks a state that needs attention.
export function frameView({ now, refreshing = false, building = false, progress = null, adopted = 0, readiness = null, attempt = null, lastSuccess = null, trialUsed = false }) {
  // `alert`: something needs attention (the bar is flagged); `lineAlert`: the state itself is the problem (its line is marked). A failure in the last
  // attempt flags the bar without marking a line that only says when the next refresh is possible.
  const sub = [], v = { line: '', sub, link: null, busy: false, alert: false, lineAlert: false, state: 'idle' };
  const success = lastSuccess ? `Last successful refresh: ${relativeWhen(Date.parse(lastSuccess), now)}.` : 'Not refreshed successfully yet.';
  if (refreshing) {
    v.busy = true; v.state = 'refreshing'; v.line = 'Refreshing your sources…';
    if (progress && Number.isInteger(progress.eligible)) sub.push(`${progress.read} of ${plural(progress.eligible, 'eligible source')} read so far.`);
    if (adopted > 0) { sub.push(`${plural(adopted, 'story', 'stories')} ready to read.`); v.link = { href: '/live/', text: 'Open Reading now' }; }
    return v;
  }
  if (building) { v.state = 'building'; v.line = 'Updating your pages…'; sub.push(success); return v; }
  const r = readiness || { state: 'unknown', unknown: 'not-known' };
  if (r.state === 'trial') { v.state = 'trial'; v.line = trialUsed ? 'The approved trial run has been used.' : 'Single-use trial session.'; sub.push(trialUsed ? 'A further refresh needs a new, separately approved run.' : 'Refresh runs the approved plan once.'); }
  else if (r.state === 'ready') { v.state = 'ready'; v.line = 'Ready to refresh.'; }
  else if (r.state === 'not-due') { v.state = 'not-due'; v.line = 'No sources are due yet.'; sub.push(`Next eligible refresh: ${relativeWhen(r.next, now)}.`); }
  else if (r.state === 'unavailable') {
    v.state = 'unavailable'; v.line = 'No source can be refreshed now.'; v.link = { href: '/sources/', text: 'See Sources' };
    const parts = []; if (r.held) parts.push(`${r.held} suspended or held for review`); if (r.blocked) parts.push(`${r.blocked} not refreshable: ${r.reasons.map(blockWord).join('; ')}`);
    sub.push(`${parts.join(', ')}.`); v.alert = v.lineAlert = r.held > 0;
  } else if (r.state === 'none') { v.state = 'none'; v.line = 'No source is set up for refreshing.'; v.link = { href: '/subscriptions/', text: 'See Subscriptions' }; }
  else { v.state = 'unknown'; v.line = 'Refresh status is not available.'; sub.push(`${(reasonWords(r.unknown)).replace(/^./, c => c.toUpperCase())}.`); v.alert = v.lineAlert = true; }
  if (['ready', 'not-due'].includes(r.state) && (r.held || r.blocked)) {   // the rest are said apart: waiting for an interval is not the same as being held
    const parts = []; if (r.held) parts.push(`${r.held} suspended or held for review`); if (r.blocked) parts.push(`${r.blocked} not refreshable now`);
    sub.push(`${parts.join(', ').replace(/^./, c => c.toUpperCase())}.`); v.link = { href: '/sources/', text: 'See Sources' }; v.alert = r.held > 0;
  }
  if (attempt) {
    const a = attempt, at = Date.parse(a.at), words = attemptWords(a);
    const sameAsSuccess = lastSuccess && ['refreshed', 'partial'].includes(a.outcome) && Math.abs(at - Date.parse(lastSuccess)) < 10 * 60_000;
    if (sameAsSuccess) sub.push(`Last successful refresh: ${relativeWhen(Date.parse(lastSuccess), now)}. ${words}.`);
    else { sub.push(`Last attempt: ${relativeWhen(at, now)}. ${words}.`); sub.push(success); }
    // A failure needs attention; a source deferred to the next refresh or cancelled by a withdrawal does not, though the detail is in Sources.
    if (a.counts.failed > 0 || ['unsuccessful', 'refused'].includes(a.outcome)) v.alert = true;
    if ((v.alert || a.outcome === 'partial') && !v.link) v.link = { href: '/sources/', text: 'See Sources' };
  } else if (r.state !== 'trial') sub.push(success);
  return v;
}

// The frame's parts as the server writes them into a page (the generated pages, the shell pages and the first-run page carry the same markers).
export const subHtml = v => `${v.sub.map(esc).join(' ')}${v.link ? `${v.sub.length ? ' ' : ''}<a class="hl" href="${esc(v.link.href)}">${esc(v.link.text)}</a>` : ''}`;
export function fillFrame(html, v, now) {
  return html
    .replace(/<span\b[^>]*\bdata-obs="today"[^>]*>[^<]*<\/span>/g, () => `<span data-obs="today">${esc(todayLong(now))}</span>`)
    .replace(/<span\b[^>]*\bdata-obs="today-short"[^>]*>[^<]*<\/span>/g, () => `<span class="mhead-date" data-obs="today-short">${esc(todayShort(now))}</span>`)
    .replace(/<div\b[^>]*\bdata-obs="status"[^>]*>/g, () => `<div class="pbar-status" data-obs="status" data-personal-status role="status" data-state="${esc(v.state)}"${v.alert ? ' data-bad' : ''}${v.lineAlert ? ' data-line-bad' : ''}>`)
    .replace(/<p\b[^>]*\bdata-obs="line"[^>]*>[^<]*<\/p>/g, () => `<p class="pbar-line" data-obs="line">${esc(v.line)}</p>`)
    .replace(/<p\b[^>]*\bdata-obs="sub"[^>]*>[\s\S]*?<\/p>/g, () => `<p class="pbar-sub" data-obs="sub">${subHtml(v)}</p>`)
    .replace(/<button\b[^>]*\bdata-obs="refresh"[^>]*>/g, () => `<button type="button" class="pbtn" data-personal-refresh data-obs="refresh"${v.busy ? ' aria-disabled="true"' : ''}>`)
    .replace(/<span\b[^>]*\bdata-obs="label"[^>]*>[^<]*<\/span>/g, () => `<span data-obs="label">${v.busy ? 'Refreshing…' : 'Refresh'}</span>`);
}

// The bar's markup. The Astro component in the Personal copy of the site (patches.mjs, PERSONAL_BAR) carries the same markers; this one is used
// where no generated layout exists yet (the first-run page).
export const REFRESH_ICON = '<svg class="pbtn-i" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M20 12a8 8 0 1 1-2.34-5.66" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M20 4v5h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
export const BAR_MARKUP = `<div class="pbar" role="region" aria-label="Observable Personal: refresh and status"><div class="wrap pbar-in"><div class="pbar-status" data-obs="status" data-personal-status><p class="pbar-line" data-obs="line">Status not known yet.</p><p class="pbar-sub" data-obs="sub"></p></div><button type="button" class="pbtn" data-personal-refresh data-obs="refresh">${REFRESH_ICON}<span data-obs="label">Refresh</span></button></div></div>`;
