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
// The compact time on the bar (U1 refinement, 14 December): "01:06" today, "yesterday 22:07", or "5 Dec 22:07". The zone is given in Details.
export function shortWhen(ms, now) {
  const a = londonParts(ms), b = londonParts(now);
  const days = Math.round((Date.parse(`${a.dayKey}T12:00:00Z`) - Date.parse(`${b.dayKey}T12:00:00Z`)) / 86_400_000), hm = `${a.hour}:${a.minute}`;
  return days === 0 ? hm : days === -1 ? `yesterday ${hm}` : `${a.day} ${a.month.slice(0, 3)} ${hm}`;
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
// `trigger` (Refresh on open): 'press' (the Refresh button) or 'open' (the one Refresh made when a standing session started). A record without it,
// from before Refresh on open, reads as a press.
export const TRIGGERS = ['press', 'open'];
export const triggerOf = a => (a && a.trigger === 'open' ? 'open' : 'press');
export function attemptRecord({ at, counts = null, refused = null, reason = null, trigger = 'press' }) {
  const c = counts ? Object.fromEntries(COUNT_KEYS.map(k => [k, Math.max(0, Math.min(MAX_COUNT, Math.floor(Number(counts[k]) || 0)))])) : zeroCounts();
  const outcome = refused ? 'refused' : classifyAttempt(c), why = refused || reason;
  return { at: new Date(at).toISOString(), outcome, counts: c, ...(why && CODE.test(String(why)) ? { reason: String(why) } : {}), trigger: trigger === 'open' ? 'open' : 'press' };
}
// Strict: anything that is not exactly the record above reads as null (no attempt recorded). Nothing is repaired or rewritten here.
export function validAttempt(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const keys = Object.keys(x); if (keys.some(k => !['at', 'outcome', 'counts', 'reason', 'trigger'].includes(k))) return null;
  if (x.trigger !== undefined && !TRIGGERS.includes(x.trigger)) return null;
  if (!isIso(x.at) || !OUTCOMES.includes(x.outcome)) return null;
  if (!x.counts || typeof x.counts !== 'object' || Array.isArray(x.counts) || Object.keys(x.counts).length !== COUNT_KEYS.length) return null;
  for (const k of COUNT_KEYS) { const n = x.counts[k]; if (!Number.isInteger(n) || n < 0 || n > MAX_COUNT) return null; }
  if (x.reason !== undefined && (typeof x.reason !== 'string' || !CODE.test(x.reason))) return null;
  if (x.outcome !== 'refused' && classifyAttempt(x.counts) !== x.outcome) return null;
  return { at: x.at, outcome: x.outcome, counts: { ...x.counts }, ...(x.reason ? { reason: x.reason } : {}), ...(x.trigger ? { trigger: x.trigger } : {}) };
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
// One sentence for an attempt, e.g. "Refreshed 1 of 2 eligible sources; 1 failed, 1 not due yet". An attempt that STOPPED EARLY for a recorded reason
// (a retrieval record that could not be saved) says so: the reason is part of the words (U1 corrections, finding B), not only of the record.
export const stoppedEarly = a => !!(a && a.reason && a.outcome !== 'refused');
export function attemptWords(a) {
  const c = a.counts, e = eligibleOf(c), extra = [];
  if (a.outcome !== 'not-due' && c.notDue) extra.push(`${c.notDue} not due yet`);
  if (c.failed) extra.push(`${c.failed} failed`);
  if (c.deferred) extra.push(`${c.deferred} deferred to the next refresh`);
  if (c.cancelled) extra.push(`${c.cancelled} cancelled`);
  if (c.held) extra.push(`${c.held} suspended or held for review`);
  if (c.blocked) extra.push(`${c.blocked} not permitted now`);
  const tail = extra.length ? `; ${extra.join(', ')}` : '';
  const stop = stoppedEarly(a) ? `. Stopped early: ${reasonWords(a.reason)}, so nothing more was requested` : '';
  // The one Refresh made when the session started says so (Refresh on open), so it is never mistaken for a press.
  const open = triggerOf(a) === 'open', on = t => (open ? `Refresh on open: ${t.replace(/^./, x => x.toLowerCase())}` : t);
  switch (a.outcome) {
    case 'refreshed': case 'partial': return on(`Refreshed ${c.read} of ${plural(e, 'eligible source')}${tail}${stop}`);
    case 'not-due': return on(`No sources were due, so nothing was requested${tail}${stop}`);
    case 'unsuccessful': return on(`Refresh unsuccessful${tail}${stop}`);
    case 'unavailable': return on(`No source could be refreshed${tail}${stop}`);
    case 'refused': return open ? `Refresh on open did not run: ${reasonWords(a.reason)}` : `Refresh did not run: ${reasonWords(a.reason)}`;
    default: return on(`No source is set up for refreshing${stop}`);
  }
}

// ---- Refresh on open, in Details: the setting, the sources it covers and what this session did with it (never a request) ----
// `roo`: { state: 'off' | 'on' | 'unreadable' | 'unknown', covered, uncovered, session: 'started' | 'skipped' | 'not-started' | 'trial' | null }.
// Returns { text, canTurnOff } or null (a preview session: no such setting).
export function refreshOnOpenView(roo) {
  if (!roo) return null;
  if (roo.session === 'trial') return { text: 'Refresh on open does not apply to a trial session: it never collects on its own.', canTurnOff: false };
  const n = roo.covered || 0, u = roo.uncovered || 0;
  const uncov = u ? ` ${plural(u, 'source')} with a standing approval ${u === 1 ? 'is' : 'are'} not covered until you confirm again: npm run personal:real -- refresh-on-open --enable.` : '';
  const sess = roo.session === 'skipped' ? ' Skipped for this session (started with --no-refresh).' : roo.session === 'started' ? ' This session pressed Refresh once when it started.' : '';
  switch (roo.state) {
    case 'on': return n
      ? { text: `Refresh on open: on, for ${plural(n, 'source')}. Starting Observable counts as one press of Refresh; nothing is collected later on its own.${sess}${uncov}`, canTurnOff: true }
      : { text: `Refresh on open: on, but it covers no source now, so starting Observable collects nothing.${uncov || ' Confirm it again: npm run personal:real -- refresh-on-open --enable.'}`, canTurnOff: true };
    case 'unreadable': return { text: 'Refresh on open: off, because its setting could not be read. Turn it on again with npm run personal:real -- refresh-on-open --enable.', canTurnOff: true };
    case 'unknown': return { text: 'Refresh on open: on, but the standing approvals cannot be read, so it covers no source now.', canTurnOff: true };
    default: return { text: 'Refresh on open: off. Nothing is collected until you press Refresh.', canTurnOff: false };
  }
}

// ---- readiness: what a press would do now, from the persisted restrictions (never a request) ----
// { kind, state, due, notDue, held, blocked, next (ms or null), reasons: [code], unknown?: code }
//   state 'ready'       at least one source is due (preliminary: the Refresh itself plans the batches and may defer some);
//         'not-due'     none is due, and at least one will be at `next` (its interval, back-off or origin batch period);
//         'unavailable' none is due or will become due by waiting (suspended, held for review, not approved or not permitted);
//         'none'        no subscribed source at all;
//         'unknown'     the state cannot be worked out (`unknown` names why); no time is invented;
//         'trial'       a single-use trial session.
export function readinessFrom(perSource, { kind, estimatedRequests = null, maxRequests = null } = {}) {
  const r = { kind, state: 'none', due: 0, notDue: 0, held: 0, blocked: 0, deferred: 0, next: null, reasons: [], mismatchRisk: 0, mayDefer: false, maxRequests };
  for (const v of Object.values(perSource)) {
    if (v.sharedOriginMismatch) r.mismatchRisk++;
    if (v.state === 'due') r.due++;
    else if (v.state === 'not-due') { r.notDue++; const u = Date.parse(v.until); if (Number.isFinite(u) && (r.next === null || u < r.next)) r.next = u; }
    else if (v.state === 'held') r.held++;
    else if (v.state === 'deferred') r.deferred++;
    else { r.blocked++; if (v.reason && !r.reasons.includes(v.reason)) r.reasons.push(v.reason); }
  }
  // A source deferred past the 19th feed at its address is due, just not in the next Refresh: it keeps the state "ready".
  r.state = r.due || r.deferred ? 'ready' : r.notDue ? (r.next === null ? 'unknown' : 'not-due') : (r.held || r.blocked) ? 'unavailable' : 'none';
  if (r.state === 'unknown') r.unknown = 'next-time-unknown';
  r.mayDefer = Number.isInteger(estimatedRequests) && Number.isInteger(maxRequests) && estimatedRequests > maxRequests;
  return r;
}
const BLOCK_WORDS = { 'no-standing-approval': 'no standing approval', 'permission-not-effective': 'its permission is not in effect', 'same-origin-mismatch': 'its limits differ from another source at the same address', 'approval-withdrawn': 'its standing approval was withdrawn', 'approval-needs-review': 'its standing approval needs review', 'approval-lapsed': 'its standing approval has lapsed', 'identifier-inactive': 'the operator identifier is not active', 'identifier-contact-url-required': 'it needs a contact URL in the operator identifier', 'identifier-monitored-contact-required': 'it needs a monitored contact route' };
const blockWord = code => BLOCK_WORDS[code] || (/^identifier-/.test(code) ? 'the operator identifier cannot be used for it' : /^approval-/.test(code) ? `its approval ${code.slice(9).replace(/-/g, ' ')}` : /^eligibility-not-verified/.test(code) ? 'its trial evidence could not be verified' : 'not permitted now');
const cap = t => t.replace(/^./, c => c.toUpperCase());

// ---- the view the frame shows ----
// A short hierarchy (U1 corrections, finding C), the same at every width:
//   line   the state, in a few words ("No sources are due yet.");
//   key    the one most relevant fact, usually a time ("Next eligible refresh: today, 02:55 GMT.");
//   warn   anything that needs attention: always shown in full, never clipped or folded away, with its link;
//   more   everything else, in a Details disclosure (keyboard and screen-reader accessible, no script needed).
// `alert` flags the bar; `lineAlert` marks the line itself when the state is the problem. `sub` is all of it in order, for the page script and tests.
// U1 refinement (14 December): the bar itself shows only `short` (the last successful refresh time, or what is happening now) and, when something
// needs attention, `flag` (a few words, never clipped); everything above is the content of the Details disclosure (`details`, in reading order).
export const NOT_DUE_NOTICE_MS = 90_000;
export function frameView({ now, refreshing = false, building = false, progress = null, adopted = 0, readiness = null, attempt = null, lastSuccess = null, trialUsed = false,
  attemptUnsaved = false, buildProblem = null, presentationStale = false, pagesBuiltAt = null, roo = null }) {
  const v = { state: 'idle', line: '', key: '', warn: [], more: [], link: null, linkIn: null, busy: false, alert: false, lineAlert: false, sub: [], short: '', flag: '', flagLevel: '', details: [], roo: refreshOnOpenView(roo) };
  const rel = ms => relativeWhen(ms, now);
  const success = lastSuccess ? `Last successful refresh: ${rel(Date.parse(lastSuccess))}.` : 'Not refreshed successfully yet.';
  const done = () => { v.sub = [...v.warn, ...(v.key ? [v.key] : []), ...v.more]; compact(); return v; };
  // The compact bar. A not-due press is answered on the bar for a short while ("Nothing due until 02:55"); after that the bar shows the last
  // successful refresh again. Flags, most important first; one is shown, with how many more Details holds.
  const compact = () => {
    const a = attempt, rd = readiness, pressedRecently = a && a.outcome === 'not-due' && now - Date.parse(a.at) >= 0 && now - Date.parse(a.at) < NOT_DUE_NOTICE_MS;
    v.short = v.state === 'refreshing' ? 'Refreshing news…' : v.state === 'building' ? 'Updating pages…' : v.state === 'trial' ? (trialUsed ? 'Trial run used' : 'Trial session')
      : pressedRecently ? (rd && Number.isFinite(rd.next) ? `Nothing due until ${shortWhen(rd.next, now)}` : 'Nothing due yet')
      : lastSuccess ? `Refreshed ${shortWhen(Date.parse(lastSuccess), now)}` : 'Not refreshed yet';
    const flags = [];
    if (buildProblem && !building) flags.push('Pages not updated');
    if (a && v.state !== 'refreshing') {
      if (a.outcome === 'refused') flags.push('Refresh did not run');
      else if (a.reason === 'retrieval-state-write-failed') flags.push('Refresh stopped: retrieval record could not be saved');
      else if (stoppedEarly(a)) flags.push('Refresh stopped early');
      else if (a.outcome === 'unsuccessful') flags.push('Refresh failed');
      else if (a.counts && a.counts.failed > 0) flags.push(`${plural(a.counts.failed, 'source')} failed`);
    }
    if (rd && rd.held && v.state !== 'refreshing') flags.push(`${plural(rd.held, 'source')} held for review`);
    if (v.state === 'unknown') flags.push('Refresh status unavailable');
    v.flagLevel = flags.length ? 'warn' : '';
    if (!flags.length && v.state === 'unavailable') { flags.push('No source can be refreshed now'); v.flagLevel = 'info'; }
    if (!flags.length && v.state === 'none') { flags.push('No sources set up'); v.flagLevel = 'info'; }
    v.flag = flags.length ? `${flags[0]}${flags.length > 1 ? ` (${flags.length - 1} more in Details)` : ''}` : '';
    v.details = [v.line, ...v.warn, ...(v.key ? [v.key] : []), ...v.more, ...(v.roo ? [v.roo.text] : [])].filter(Boolean);
  };
  const sources = { href: '/sources/', text: 'See Sources' };
  if (refreshing) {
    v.busy = true; v.state = 'refreshing'; v.line = 'Refreshing your sources…';
    v.key = progress && Number.isInteger(progress.eligible) ? `${progress.read} of ${plural(progress.eligible, 'planned source')} read so far.` : 'Starting.';
    if (adopted > 0) { v.key += ` ${plural(adopted, 'story', 'stories')} ready to read.`; v.link = { href: '/live/', text: 'Open Reading now' }; v.linkIn = 'key'; }
    return done();
  }
  // A failed page build is said apart from the collection, which succeeded or not on its own; it stays until a build succeeds.
  const buildWarn = () => {
    if (!buildProblem || building) return;
    v.alert = true;
    if (buildProblem.code === 'build-superseded') v.warn.push('Pages not updated: what may be shown changed while they were being rebuilt.');
    else v.warn.push(`Pages not updated: the rebuild failed. The pages shown were built ${pagesBuiltAt ? rel(Date.parse(pagesBuiltAt)) : 'earlier'}.${presentationStale ? ' Refresh or restart to try again.' : ''}`);
  };
  if (building) {
    v.state = 'building'; v.line = 'Updating your pages…';
    if (presentationStale) v.more.push('The pages are being rebuilt with this version\'s layout, from what is kept on this computer. Nothing is requested.');
  } else {
    const r = readiness || { state: 'unknown', unknown: 'not-known' };
    if (r.state === 'trial') { v.state = 'trial'; v.line = trialUsed ? 'The approved trial run has been used.' : 'Single-use trial session.'; v.key = trialUsed ? 'A further refresh needs a new, separately approved run.' : 'Refresh runs the approved plan once.'; }
    else if (r.state === 'ready') { v.state = 'ready'; v.line = 'Ready to refresh.'; v.more.push(`${plural(r.due, 'source')} ${r.due === 1 ? 'is' : 'are'} due now.`); }
    else if (r.state === 'not-due') { v.state = 'not-due'; v.line = 'No sources are due yet.'; v.key = `Next eligible refresh: ${rel(r.next)}.`; }
    else if (r.state === 'unavailable') {
      v.state = 'unavailable'; v.line = 'No source can be refreshed now.';
      const parts = []; if (r.held) parts.push(`${r.held} suspended or held for review`); if (r.blocked) parts.push(`${r.blocked} not refreshable: ${r.reasons.map(blockWord).join('; ')}`);
      if (r.held) { v.alert = v.lineAlert = true; v.warn.push(`${cap(parts.join(', '))}.`); v.link = sources; v.linkIn = 'warn'; } else { v.key = `${cap(parts.join(', '))}.`; v.link = sources; v.linkIn = 'more'; }
    } else if (r.state === 'none') { v.state = 'none'; v.line = 'No source is set up for refreshing.'; v.link = { href: '/subscriptions/', text: 'See Subscriptions' }; v.linkIn = 'more'; }
    else { v.state = 'unknown'; v.line = 'Refresh status is not available.'; v.alert = v.lineAlert = true; v.warn.push(`${cap(reasonWords(r.unknown))}.`); v.link = sources; v.linkIn = 'warn'; }
    // What is known but not certain is said as such (finding D): readiness is preliminary; the Refresh plans and may defer.
    if (['ready', 'not-due'].includes(r.state)) {
      if (r.held) { v.alert = true; v.warn.push(`${plural(r.held, 'source')} suspended or held for review.`); v.link = sources; v.linkIn = 'warn'; }
      if (r.blocked) { v.more.push(`${r.blocked} not refreshable now: ${r.reasons.map(blockWord).join('; ')}.`); if (!v.link) { v.link = sources; v.linkIn = 'more'; } }
      if (r.deferred) v.more.push(`${plural(r.deferred, 'source')} will wait for a later refresh (more than 19 feeds at one address).`);
      if (r.mayDefer) v.more.push(`A refresh sends at most ${r.maxRequests} requests, so some due sources may wait for a later refresh.`);
      if (r.mismatchRisk) v.more.push(`${plural(r.mismatchRisk, 'source')} share${r.mismatchRisk === 1 ? 's' : ''} an address with a source that has different limits, so they cannot all be read in the same refresh.`);
    }
  }
  // An attempt older than the last success is not the latest (its successor's record could not be saved, finding B): it is not shown as "last attempt".
  if (attempt && lastSuccess && Date.parse(lastSuccess) > Date.parse(attempt.at) + 60_000) attempt = null;
  if (attempt) {
    const a = attempt, at = Date.parse(a.at), words = attemptWords(a);
    const problem = a.counts.failed > 0 || ['unsuccessful', 'refused'].includes(a.outcome) || stoppedEarly(a);
    const sameAsSuccess = lastSuccess && ['refreshed', 'partial'].includes(a.outcome) && Math.abs(at - Date.parse(lastSuccess)) < 10 * 60_000;
    const sentence = sameAsSuccess ? `${success} ${words}.` : `Last attempt: ${rel(at)}. ${words}.`;
    if (problem) { v.alert = true; v.warn.unshift(sentence); if (!sameAsSuccess && v.key !== success) v.more.push(success); if (!v.link || v.linkIn !== 'warn') { v.link = sources; v.linkIn = 'warn'; } }
    else { if (!v.key) v.key = sentence; else v.more.unshift(sentence); if (!sameAsSuccess && v.key !== success) v.more.push(success); if (a.outcome === 'partial' && !v.link) { v.link = sources; v.linkIn = 'more'; } }
    if (attemptUnsaved) v.more.push('This attempt could not be recorded on this computer: it is shown here until Observable Personal closes.');
  } else if (v.state !== 'trial') { if (!v.key) v.key = success; else if (v.key !== success) v.more.push(success); }
  if (!v.key && v.state === 'building') v.key = success;
  buildWarn();
  return done();
}

// ---- the frame's parts as HTML, and the fill the server applies to every page it serves ----
const linkHtml = l => `<a class="hl" href="${esc(l.href)}">${esc(l.text)}</a>`;
export function frameParts(v) {
  // Each item of Details on its own line (the panel keeps line breaks), so a list of facts is not one run-on paragraph.
  const withLink = (texts, where) => `${texts.map(esc).join('\n')}${v.link && v.linkIn === where ? `${texts.length ? ' ' : ''}${linkHtml(v.link)}` : ''}`;
  return { line: esc(v.line), key: withLink(v.key ? [v.key] : [], 'key'), warn: withLink(v.warn, 'warn'), more: withLink(v.more, 'more'),
    hasWarn: v.warn.length > 0, hasMore: v.more.length > 0 || (v.link && v.linkIn === 'more'), hasKey: !!v.key || (v.link && v.linkIn === 'key'),
    short: esc(v.short || ''), flag: esc(v.flag || ''), roo: v.roo ? `${esc(v.roo.text)}${v.roo.canTurnOff ? ` ${ROO_OFF_BUTTON}` : ''}` : '' };
}
// Turning Refresh on open off from the page (the page script sends it with the session token). There is no control that turns it on.
export const ROO_OFF_BUTTON = '<button type="button" class="pbar-roo-off" data-roo-off>Turn off</button>';
// Kept for the page script and older callers: the whole detail as one line.
export const subHtml = v => { const p = frameParts(v); return [p.warn, p.key, p.more].filter(Boolean).join(' '); };
export function fillFrame(html, v, now) {
  const p = frameParts(v);
  return html
    .replace(/<span\b[^>]*\bdata-obs="today"[^>]*>[^<]*<\/span>/g, () => `<span data-obs="today">${esc(todayLong(now))}</span>`)
    .replace(/<span\b[^>]*\bdata-obs="today-short"[^>]*>[^<]*<\/span>/g, () => `<span class="mhead-date" data-obs="today-short">${esc(todayShort(now))}</span>`)
    .replace(/<div\b[^>]*\bdata-obs="status"[^>]*>/g, () => `<div class="pbar-status" data-obs="status" data-personal-status role="status" data-state="${esc(v.state)}"${v.flagLevel === 'warn' ? ' data-bad' : ''}>`)
    .replace(/<span\b[^>]*\bdata-obs="short"[^>]*>[^<]*<\/span>/g, () => `<span class="pbar-short" data-obs="short">${p.short}</span>`)
    .replace(/<span\b[^>]*\bdata-obs="flag"[^>]*>[^<]*<\/span>/g, () => `<span class="pbar-flag" data-obs="flag"${v.flagLevel ? ` data-level="${v.flagLevel}"` : ' hidden'}>${p.flag}</span>`)
    .replace(/<(p|span)\b[^>]*\bdata-obs="line"[^>]*>[^<]*<\/\1>/g, (m, tag) => `<${tag} class="pbar-state" data-obs="line">${p.line}</${tag}>`)
    .replace(/<(p|span)\b[^>]*\bdata-obs="key"[^>]*>[\s\S]*?<\/\1>/g, (m, tag) => `<${tag} class="pbar-key" data-obs="key"${p.hasKey ? '' : ' hidden'}>${p.key}</${tag}>`)
    .replace(/<p\b[^>]*\bdata-obs="warn"[^>]*>[\s\S]*?<\/p>/g, () => `<p class="pbar-warn" data-obs="warn"${p.hasWarn ? '' : ' hidden'}>${p.warn}</p>`)
    .replace(/<p\b[^>]*\bdata-obs="moretext"[^>]*>[\s\S]*?<\/p>/g, () => `<p class="pbar-more-in" data-obs="moretext"${p.hasMore ? '' : ' hidden'}>${p.more}</p>`)
    .replace(/<p\b[^>]*\bdata-obs="roo"[^>]*>[\s\S]*?<\/p>/g, () => `<p class="pbar-roo" data-obs="roo"${p.roo ? '' : ' hidden'}>${p.roo}</p>`)
    .replace(/<p\b[^>]*\bdata-obs="sub"[^>]*>[\s\S]*?<\/p>/g, () => `<p class="pbar-sub" data-obs="sub">${subHtml(v)}</p>`)   // a page made by the first U1 draft
    .replace(/<button\b[^>]*\bdata-obs="refresh"[^>]*>/g, () => `<button type="button" class="pbtn" data-personal-refresh data-obs="refresh"${v.busy ? ' aria-disabled="true"' : ''}>`)
    .replace(/<span\b[^>]*\bdata-obs="label"[^>]*>[^<]*<\/span>/g, () => `<span data-obs="label">${v.busy ? 'Refreshing…' : 'Refresh'}</span>`);
}

// The bar's markup. The Astro component in the Personal copy of the site (patches.mjs, PERSONAL_BAR) carries the same markers; this one is used where
// no generated layout of this version exists (the first-run page, and pages made before U1 until they are rebuilt).
export const REFRESH_ICON = '<svg class="pbtn-i" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M20 12a8 8 0 1 1-2.34-5.66" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M20 4v5h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
// The bar (U1 refinement): one slim row. On wider screens it is the masthead's utility strip (today's date and "Private reader" on the left); on a phone
// it sits under the compact wordmark. The live region holds only the short status and its flag; the full account is in Details, which opens over
// the page below the row and is changed by the page script only where its words change (it stays open and keeps focus across polls).
export const BAR_INNER = `<p class="pbar-meta"><span data-obs="today">Today</span><span class="pbar-meta-x"> · Private reader · No background collection</span></p><div class="pbar-status" data-obs="status" data-personal-status role="status"><span class="pbar-short" data-obs="short">Not refreshed yet</span><span class="pbar-flag" data-obs="flag" hidden></span></div><details class="pbar-more" data-obs="more"><summary>Details<span class="sr"> about refreshing</span></summary><div class="pbar-panel"><p class="pbar-state" data-obs="line">Status not known yet.</p><p class="pbar-warn" data-obs="warn" hidden></p><p class="pbar-key" data-obs="key" hidden></p><p class="pbar-more-in" data-obs="moretext" hidden></p><p class="pbar-roo" data-obs="roo" hidden></p><p class="pbar-src"><a class="hl" href="/sources/">Sources and health</a></p></div></details><button type="button" class="pbtn" data-personal-refresh data-obs="refresh">${REFRESH_ICON}<span data-obs="label">Refresh</span></button>`;
export const BAR_MARKUP = `<div class="pbar" role="region" aria-label="Observable Personal: refresh and status"><div class="wrap pbar-in">${BAR_INNER}</div></div>`;
