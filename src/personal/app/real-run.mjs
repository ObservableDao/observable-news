// P5A: the one entry for a future approved real refresh. It takes a plan and the nonce of its approval and nothing else: no transport, no fetch
// function, no flag. Everything that can refuse does so BEFORE any request: the operator identifier (inactive today), the plan, the approval
// (bound to the plan's hash, this home, unexpired, unused), the configuration (every plan source must still be subscribed, permitted to
// refresh, at the address the reviewed configuration names, and no more often than its reviewed interval). The approval is consumed before the
// first request, so a replay cannot run.
//
// Nothing in this repository calls runApprovedRefresh with a real plan: the command-line tool does not import this file, no approval exists, and
// no identifier is active. A test-only transport cannot be selected here by any option, environment variable or file (tests/p5a pin this).
import { laneFactsOk } from './lane.mjs';
import { checkProjectPolicy } from './project-policy.mjs';
import { holdTransient } from './transient-handoff.mjs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../../product/context.mjs';
import { userAgentFor, IDENTIFIER_RECORD } from './operator-id.mjs';
import { identificationOf } from '../identification.mjs';
import { validatePlan, checkApproval, consumeApproval, planHash, approvalExpiry, PlanRefused } from './run-plan.mjs';
import { createProductionTransport } from './real-transport.mjs';
import { readFetchState, updateFetchState } from './fetch-state.mjs';
import { performance } from 'node:perf_hooks';
import { refresh, isoDate } from './refresh.mjs';
import { featureStatus } from '../permissions.mjs';
import { opts } from './register.mjs';
import { atomicWrite, loadConfig, loadUser, loadStore, readJson, withLockWaiting } from './home.mjs';
import { randomBytes } from 'node:crypto';
import { readLedger, currentRecord, approvalStatus, currentScopes, evaluateStanding, standingAuthorises, standingContentAuthorised, evaluateUnderHeldLock } from './standing-ledger.mjs';
import { verifyEligibility } from './trial-eligibility.mjs';
import { holdsFor } from './fetch-state.mjs';

export const programVersion = () => JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')).version;
export const RUNS_DIR = 'state/runs';

// Everything that must still be true of the configuration, checked before the approval is spent. Returns the set of source ids the run covers.
export function checkPlanAgainstConfiguration(ctx, plan, now) {   // `now`: a time in milliseconds
  const cfg = loadConfig(ctx), user = loadUser(ctx), O = opts(cfg, isoDate(now)), byId = new Map(cfg.sources.map(s => [s.id, s]));
  for (const p of plan.sources) {
    const s = byId.get(p.sourceId);
    if (!s) throw new PlanRefused('plan-names-an-unknown-source', p.sourceId);
    if (user.subscriptions[s.id] !== true) throw new PlanRefused('plan-names-an-unsubscribed-source', p.sourceId);
    const st = featureStatus(s, 'auto-refresh', O);
    if (!st.available) throw new PlanRefused('plan-names-a-source-that-may-not-be-refreshed', `${p.sourceId}: ${st.missing.map(m => `${m.purpose}: ${m.reason}`).join('; ')}`);
    const urls = (s.scope && s.scope.feedUrls) || [];
    if (!urls.includes(p.feedUrl)) throw new PlanRefused('plan-address-is-not-the-reviewed-address', p.sourceId);
    const reviewed = (s.scope && s.scope.minRefreshMinutes) || 0;
    if (p.minIntervalMinutes < reviewed) throw new PlanRefused('plan-is-more-frequent-than-the-source-allows', `${p.sourceId}: ${p.minIntervalMinutes} < ${reviewed}`);
    if (!identificationOf(s)) throw new PlanRefused('plan-names-a-source-whose-identification-is-unresolved', p.sourceId);
  }
  // One run identifies itself one way: every source in it must have the same reviewed identification requirement.
  const reqs = new Set(plan.sources.map(p => identificationOf(byId.get(p.sourceId))));
  if (reqs.size !== 1) throw new PlanRefused('plan-mixes-identification-requirements', [...reqs].join(', '));
  return new Set(plan.sources.map(p => p.sourceId));
}
// The run's identification requirement (checked by checkPlanAgainstConfiguration to be the same for every source in it).
export function runIdentification(ctx, plan) { const cfg = loadConfig(ctx); return identificationOf(cfg.sources.find(x => x.id === plan.sources[0].sourceId)); }

// Asked immediately before EVERY request the transport sends (robots.txt included), after any wait, with the clock the run uses (the real one in
// production). Everything that made the run lawful at its start must still be true: the identifier is still active, the plan and its approval have
// not expired, and for the source being requested the current configuration still names this exact address, the source is still subscribed and
// permitted to refresh, and the plan is not more frequent than the reviewed interval. Returns true, or { ok: false, code }. It reads the home
// afresh each time, so an outdated copy of the configuration or an approval that has since expired cannot enable a further request.
export function permitNow(ctx, plan, nonce, clock, { userAgent, version, requirement } = {}) {
  const no = code => ({ ok: false, code });
  return (sourceId, req = {}) => {
    try {
      const t = clock();
      // The identifier is decided again for the source being requested, from the CURRENT record and configuration: a deactivated record, a changed
      // requirement or a changed contact URL stops the run rather than sending a request identified the old way.
      let ua; try { ua = userAgentFor(readJson(ctx, IDENTIFIER_RECORD, null), version, requirement); } catch { return no('identifier-inactive'); }
      if (ua !== userAgent) return no('identifier-changed');
      if (t >= Date.parse(plan.expiresAt)) return no('plan-expired');
      const ax = approvalExpiry(ctx, nonce); if (ax === null || t >= ax) return no('approval-expired');
      const cfg = loadConfig(ctx), user = loadUser(ctx), s = cfg.sources.find(x => x.id === sourceId), p = plan.sources.find(x => x.sourceId === sourceId);
      if (!s || !p) return no('permission-withdrawn');
      if (user.subscriptions[s.id] !== true) return no('permission-withdrawn');
      if (!featureStatus(s, 'auto-refresh', opts(cfg, isoDate(t))).available) return no('permission-withdrawn');
      const urls = (s.scope && s.scope.feedUrls) || [];
      if (!urls.includes(p.feedUrl)) return no('endpoint-no-longer-approved');
      if (p.minIntervalMinutes < ((s.scope && s.scope.minRefreshMinutes) || 0)) return no('conditions-changed');
      if (identificationOf(s) !== requirement) return no('identification-changed');
      if (req.url) { const u = new URL(req.url); if (req.kind === 'feed' ? u.href !== p.feedUrl : u.href !== `${new URL(p.feedUrl).origin}/robots.txt`) return no('endpoint-no-longer-approved'); }
      return true;
    } catch { return no('permission-withdrawn'); }
  };
}
// Validators may be used for a source only while it keeps its stories (retention is effective now) and holds some: otherwise a "not modified"
// answer would leave the source without anything to show.
export function validatorsAllowed(ctx, clock) {
  return sourceId => {
    try {
      const cfg = loadConfig(ctx), s = cfg.sources.find(x => x.id === sourceId); if (!s) return false;
      if (!featureStatus(s, 'local-retention', opts(cfg, isoDate(clock()))).available) return false;
      return loadStore(ctx).items.some(i => i.source === sourceId);
    } catch { return false; }
  };
}

// Items dropped by the item-level policy (item-restrictions.mjs), as a count by reason only: nothing of an excluded item is kept.
const excludedOf = result => { const q = result.quarantine || {}; const o = Object.fromEntries(Object.entries(q).filter(([k, n]) => k.startsWith('excluded:') && Number.isInteger(n)).map(([k, n]) => [k.slice(9), n])); return Object.keys(o).length ? o : null; };

// The run record: counts, status classes and the plan hash, kept in the home. No headline, summary or address of the person's own.
// `requests` counts attempts (as the budget does). `wire` (from 11 December 2026) says what they became: `answered` (an HTTP response arrived),
// `refusedLocally` (refused inside this program before anything was sent) or `noAnswer` (no HTTP response; this does not establish that an HTTP
// request was sent or reached the publisher, since DNS, connection and TLS failures come before one). A record without `wire` (earlier runs)
// does not distinguish them.
function writeRunRecord(ctx, { at, plan, nonce, userAgent, result, stats }) {
  const record = { kind: 'trial', at, planHash: planHash(plan), approval: nonce, applicationVersion: programVersion(), userAgent, requests: stats.requests, ...(stats.wire ? { wire: stats.wire } : {}),
    sources: Object.fromEntries(Object.entries(result.sources || {}).map(([id, r]) => [id, { status: r.status, ...(r.reason ? { reason: r.reason } : {}), ...(r.fetched !== undefined ? { fetched: r.fetched, stored: r.stored, transient: r.transient } : {}), ...(laneFactsOk(r.lane) ? { lane: r.lane } : {}) }])),
    superseded: !!result.superseded, ...(excludedOf(result) ? { excluded: excludedOf(result) } : {}) };
  atomicWrite(ctx, `${RUNS_DIR}/${at.replace(/[:.]/g, '-')}.json`, record);
  return record;
}

// How a transport reads and changes the retrieval state: strictly (an unreadable file is refused, never read as empty) and under the retrieval-state
// lock (fetch-state.mjs). `load`/`save` stay for the offline tests' own transports, which receive these arguments too.
const stateAccess = ctx => ({ read: () => readFetchState(ctx), update: fn => updateFetchState(ctx, fn), load: () => readFetchState(ctx), save: () => { throw new Error('use update'); } });

// `now` is a number or a function. Production passes the real clock (see runApprovedRefresh); only the offline test seam below can pass anything else.
async function execute(ctx, { plan, nonce, now, signal = null }, makeTransport) {
  if (signal !== null && !(signal instanceof AbortSignal)) throw new PlanRefused('bad-signal');
  const clock = typeof now === 'function' ? now : () => now;
  const version = programVersion(), t0 = clock();
  validatePlan(plan);
  checkApproval(ctx, plan, nonce, t0);                                                         // refuses without spending it
  const only = checkPlanAgainstConfiguration(ctx, plan, t0);                                   // includes: every source's identification is resolved and the same
  const requirement = runIdentification(ctx, plan);
  const userAgent = userAgentFor(readJson(ctx, IDENTIFIER_RECORD, null), version, requirement);  // inactive today: refuses here
  readFetchState(ctx);                                                                         // an unreadable retrieval state refuses here, before the approval is spent
  await consumeApproval(ctx, plan, nonce, t0);                                                 // spent before the first request
  const transport = makeTransport({ plan, userAgent, now: clock, ...stateAccess(ctx), isPermitted: stoppable(permitNow(ctx, plan, nonce, clock, { userAgent, version, requirement }), signal), signal, mayUseValidators: validatorsAllowed(ctx, clock) });
  let result;
  try { result = await refresh(ctx, { transport, now: t0, only, clock }); }
  finally { if (typeof transport.close === 'function') transport.close(); }   // the production connector is revoked when the run ends
  const record = writeRunRecord(ctx, { at: new Date(t0).toISOString(), plan, nonce, userAgent, result, stats: transport.stats() });
  return { homeId: ctx.homeId, at: new Date(t0).toISOString(), record, excluded: excludedOf(result), takeTransient: holdTransient(result.transient), sources: result.sources, superseded: !!result.superseded, retainedCount: Object.values(result.sources).reduce((n, r) => n + (r.stored || 0), 0) };
}

// A stop signal can only STOP a run: once it fires, every later request is refused ('session-closed') and an in-flight one is aborted. It cannot
// permit anything the run would otherwise refuse.
const stoppable = (permit, signal) => !signal ? permit : async (id, req) => (signal.aborted ? { ok: false, code: 'session-closed' } : permit(id, req));

// The real entry. Exactly these options; any other key is refused, so a transport, a fetch function, a mode or a CLOCK cannot be passed in:
// a real run always uses the real clock, for its approval and expiry checks at the start and again before every request. `signal` (an AbortSignal,
// optional) lets the session that started the run stop it when the session closes; it can only stop.
const RUN_OPTIONS = ['plan', 'nonce', 'signal'];
export async function runApprovedRefresh(ctx, options = {}) {
  const keys = Object.keys(options);
  if (keys.some(k => !RUN_OPTIONS.includes(k))) throw new PlanRefused('unknown-option', keys.filter(k => !RUN_OPTIONS.includes(k)).join(', '));
  checkProjectPolicy(options.plan);   // the project's own floors (an hour per feed, an hour per origin batch, two seconds between requests), before anything else
  return execute(ctx, { plan: options.plan, nonce: options.nonce, now: () => Date.now(), signal: options.signal || null }, createProductionTransport);
}

// For tests of the run logic against local fictional servers, with a simulated clock (a number, or a function for time that moves). Not reachable
// from runApprovedRefresh, the command line, a file or the environment.
export const __executeWithTransportFactory = execute;

// ====================================================================================================================================
// PR 2 (12 December 2026): the everyday Refresh, through STANDING approvals. Design: "Observable Personal: standing approvals PR 2, everyday Refresh
// design", approved by Dream on 12 December 2026 (decisions 1 to 7). It is a second entry beside runApprovedRefresh; neither ever falls back to the other.
//   - Budget (decision 1): a 45 s hard deadline from the press, no request STARTED at or after 40 s (checked at the request itself, after the spacing
//     wait), at most 20 requests (robots.txt included) and at most 19 feeds of one origin per Refresh.
//   - One request at a time (decision 2); one batch per origin, each committed and handed over as it finishes (decision 3).
//   - Selection uses only the persisted fetch state: least recently attempted origin first, never skipping ahead to a smaller one; no queue is kept.
//   - Four gates per source: network eligibility before every request (gate 1); content-handling authorisation for material already retrieved
//     before it is parsed (gate 2), at commit under the 'standing' then 'state' locks (gate 3) and before it is shown (gate 4, in the session).
//     Gates 2 to 4 never look at intervals, budgets or the deadline: retrieved material that is still authorised is not discarded for those reasons.
// It reads the trial evidence (run record, consumed approval, kept plan) only to verify eligibility, read-only. It never consumes, resets or
// converts a trial approval, and its own run records (kind 'standing', a different file name) can never count as trial evidence.
export const STANDING_BUDGET = Object.freeze({ deadlineMs: 45_000, startCutoffMs: 40_000, maxRequests: 20, maxFeedsPerOrigin: 19 });
const no = code => ({ ok: false, code });
const LIMIT_PROFILE = ['maxBytes', 'timeoutMs', 'maxRedirects', 'globalMinSpacingMs', 'originBatchMinutes', 'defaultBackoffMinutes'];
// Limits now in force that are STRICTER than the ones the batch plan was built with: the batch stops for that source rather than run on a wider plan.
const stricterNow = (L, plan, p) => L.minIntervalMinutes > p.minIntervalMinutes || L.maxBytes < plan.limits.maxBytes || L.timeoutMs < plan.limits.timeoutMs || L.maxRedirects < plan.limits.maxRedirects
  || L.globalMinSpacingMs > plan.limits.globalMinSpacingMs || L.originBatchMinutes > plan.limits.originBatchMinutes || L.defaultBackoffMinutes > plan.limits.defaultBackoffMinutes;

// Gate 1: network eligibility, asked by the transport immediately before EVERY request (after any spacing wait). The deadline, the start cut-off,
// the request budget, intervals, origin batches, Retry-After and holds are the transport's own checks; this decides everything else afresh.
// A narrowing it notices that the ledger has not recorded yet is recorded at once, under the 'standing' lock (held only for that write, never across
// a request), so the ceiling is lowered before anything else can happen: restoring the wider scope later needs review (finding C).
function standingNetworkPermit(ctx, plan, authority, clock, { userAgent, version, requirement }) {
  return async (sourceId, req = {}) => {
    try {
      const t = clock();
      let ua; try { ua = userAgentFor(readJson(ctx, IDENTIFIER_RECORD, null), version, requirement); } catch { return no('identifier-inactive'); }
      if (ua !== userAgent) return no('identifier-changed');
      // The batch's internal plan lasts 60 s from its creation, on the monotonic clock when the batch has one (a clock setting cannot expire it early
      // or keep it alive), otherwise by its dates.
      if (typeof authority.mono === 'function' && Number.isFinite(authority.batchStartMono) ? authority.mono() - authority.batchStartMono >= 60_000 : t >= Date.parse(plan.expiresAt)) return no('plan-expired');
      const a = authority.approvals[sourceId], p = plan.sources.find(x => x.sourceId === sourceId);
      if (!a || !p) return no('not-in-this-batch');
      let auth = standingAuthorises(ctx, sourceId, a.approvalId, t);
      if (auth.ok && auth.unrecordedNarrowing) { await withLockWaiting(ctx, 'standing', () => evaluateUnderHeldLock(ctx, t), 3000, typeof authority.mono === 'function' ? authority.mono : undefined); auth = standingAuthorises(ctx, sourceId, a.approvalId, t); }
      if (!auth.ok) return no(auth.code);
      const cfg = auth.cfg, user = loadUser(ctx), s = cfg.sources.find(x => x.id === sourceId);
      if (!s || user.subscriptions[s.id] !== true) return no('unsubscribed');
      if (!featureStatus(s, 'auto-refresh', opts(cfg, isoDate(t))).available) return no('permission-withdrawn');
      if (!((s.scope && s.scope.feedUrls) || []).includes(p.feedUrl)) return no('endpoint-no-longer-approved');
      if (identificationOf(s) !== requirement) return no('identification-changed');
      if (!auth.scope || stricterNow(auth.scope.limits, plan, p)) return no('limits-narrowed');
      if (req.url) { const u = new URL(req.url); if (req.kind === 'feed' ? u.href !== p.feedUrl : u.href !== `${new URL(p.feedUrl).origin}/robots.txt`) return no('endpoint-no-longer-approved'); }
      return true;
    } catch { return no('permission-withdrawn'); }
  };
}
// Gates 2, 3 and 4: may material ALREADY retrieved for this source still be processed, committed or shown? The same approval, still authorising, and
// no publisher hold or review on the source or its origin (standing-ledger.mjs standingContentAuthorised). What may be shown or kept item by item is
// then decided by the permissions and item policy, as always (a permission withdrawn or expired during the batch supersedes it as a whole).
export function standingContentPermit(ctx, approvals, clock = () => Date.now()) {
  return sourceId => { const a = approvals[sourceId]; if (!a) return no('not-in-this-batch'); const r = standingContentAuthorised(ctx, sourceId, a.approvalId, clock()); return r.ok ? true : no(r.code); };
}

function writeStandingRunRecord(ctx, { at, plan, authority, userAgent, result, stats, failure = null }) {
  const record = { kind: 'standing', at, refreshId: authority.refreshId, batchId: authority.batchId, origin: authority.origin, planHash: planHash(plan), approvals: authority.approvals,
    applicationVersion: programVersion(), userAgent, requests: stats.requests, ...(stats.wire ? { wire: stats.wire } : {}), ...(stats.persistenceFailure ? { persistenceFailure: stats.persistenceFailure } : {}),
    sources: Object.fromEntries(Object.entries(result.sources || {}).map(([id, r]) => [id, { status: r.status, ...(r.reason ? { reason: r.reason } : {}), ...(r.fetched !== undefined ? { fetched: r.fetched, stored: r.stored, transient: r.transient } : {}), ...(laneFactsOk(r.lane) ? { lane: r.lane } : {}) }])),
    superseded: !!result.superseded, committed: !!result.committed, ...(failure ? { failure } : {}), ...(result.bookkeepingError ? { bookkeepingError: result.bookkeepingError } : {}), ...(excludedOf(result) ? { excluded: excludedOf(result) } : {}) };
  atomicWrite(ctx, `${RUNS_DIR}/${at.replace(/[:.]/g, '-')}-standing-${authority.batchId}.json`, record);   // never the trial file name
  return record;
}

// One origin's batch: its own internal plan (exactly its due feeds, the standing limits, valid for 60 s), connector, transport, commit and run record.
// Whatever fails, the batch's ACTUAL attempts are returned and recorded (finding D): a failure before the commit commits nothing; a failure after the
// commit (writing the run record, revoking the connector) is reported as `bookkeepingError` and never hides what was committed.
async function executeStandingBatch(ctx, { plan, authority, requirement, clock, signal, sourceSignal, makeTransport, refreshStartedAt }) {
  validatePlan(plan); checkProjectPolicy(plan);
  const version = programVersion();
  const userAgent = userAgentFor(readJson(ctx, IDENTIFIER_RECORD, null), version, requirement);
  const content = standingContentPermit(ctx, authority.approvals, clock);
  const commitGate = { decide: at => {
    // The session closed during the batch: the unfinished batch commits nothing (decision 6 of the design; the deadline, by contrast, keeps what
    // was retrieved and is still authorised).
    if (signal && signal.aborted) return new Map(Object.keys(authority.approvals).map(id => [id, 'session-closed']));
    evaluateUnderHeldLock(ctx, at);   // under the 'standing' lock: a narrowing or expiry detected now is persisted before the decision
    const denied = new Map();
    for (const id of Object.keys(authority.approvals)) { const g = content(id); if (g !== true) denied.set(id, g.code); }
    return denied;
  } };
  const transport = makeTransport({ plan, userAgent, now: clock, mono: authority.mono, wireMark: authority.wireMark, ...stateAccess(ctx),
    isPermitted: stoppable(standingNetworkPermit(ctx, plan, authority, clock, { userAgent, version, requirement }), signal), mayUseValidators: validatorsAllowed(ctx, clock), signal,
    deadlineAt: authority.deadlineAt, startCutoffAt: authority.cutoffAt, sourceSignal });
  const t0 = clock(), at = new Date(t0).toISOString();
  let result = null, failure = null, bookkeepingError = null;
  try { result = await refresh(ctx, { transport, now: t0, only: new Set(plan.sources.map(p => p.sourceId)), clock, contentGate: content, commitGate, refreshStartedAt, mono: authority.mono }); }
  catch (e) { failure = e.code || e.message || 'error'; }
  try { if (typeof transport.close === 'function') transport.close(); } catch (e) { bookkeepingError = e.code || e.message || 'error'; }   // the connector is revoked when the batch ends
  let stats; try { stats = transport.stats(); } catch { stats = { requests: 0 }; }
  if (failure) {
    const sources = Object.fromEntries(plan.sources.map(p => [p.sourceId, { status: 'error', reason: `batch-refused:${failure}` }]));
    let record = null; try { record = writeStandingRunRecord(ctx, { at, plan, authority, userAgent, result: { sources }, stats, failure }); } catch { /* the failure is still returned */ }
    return { failed: true, failure, record, requests: stats.requests || 0, wire: stats.wire, sources, ...(stats.persistenceFailure ? { persistenceFailure: stats.persistenceFailure } : {}) };
  }
  if (result.bookkeepingError) bookkeepingError = bookkeepingError || result.bookkeepingError;
  let record = null; try { record = writeStandingRunRecord(ctx, { at, plan, authority, userAgent, result: { ...result, bookkeepingError }, stats }); } catch (e) { bookkeepingError = bookkeepingError || e.code || e.message || 'run-record-not-written'; }
  const tagged = (result.transient || []).map(x => ({ ...x, approval: authority.approvals[x.source] ? authority.approvals[x.source].approvalId : null }));   // in memory only
  return { homeId: ctx.homeId, at, record, standing: { refreshId: authority.refreshId, batchId: authority.batchId, origin: authority.origin }, approvals: authority.approvals,
    takeTransient: holdTransient(tagged), sources: result.sources, superseded: !!result.superseded, committed: !!result.committed, retainedCount: Object.values(result.sources || {}).reduce((n, r) => n + (r.stored || 0), 0),
    requests: stats.requests || 0, wire: stats.wire, ...(bookkeepingError ? { bookkeepingError } : {}), ...(stats.persistenceFailure ? { persistenceFailure: stats.persistenceFailure } : {}) };
}

// What a source's batch status means for the Refresh's honest outcome classes. A publisher hold is reported as held whichever gate found it.
const CANCELLED = /^(refresh-deadline|session-closed|approval-|permission-withdrawn|unsubscribed|identifier-|identification-changed|endpoint-no-longer-approved|limits-narrowed|plan-expired|not-in-this-batch|configuration-unusable)/;
const NOT_DUE = /^(interval-not-reached|origin-batch-interval-not-reached|retry-after|minimum retrieval interval)/;
const HELD = /^(manual-review-required|suspended-by-publisher-answer|redirect-requires-review)/;
const DEFERRED = /^(refresh-start-cutoff|request-budget-exhausted)/;
function classify(r) {
  if (!r) return { outcome: 'failed', reason: 'no-result' };
  if (r.status === 'ok') return { outcome: 'read' };
  const why = String(r.reason || r.code || '');
  if (HELD.test(why)) return { outcome: 'held', reason: why };
  if (r.status === 'cancelled' || CANCELLED.test(why)) return { outcome: 'cancelled', reason: why };
  if (r.status === 'skipped' || NOT_DUE.test(why)) return { outcome: 'not-due', reason: why };
  if (DEFERRED.test(why)) return { outcome: 'deferred', reason: why };
  if (r.status === 'unavailable') return { outcome: 'blocked', reason: why };
  return { outcome: 'failed', reason: why };
}

// Everything a source needs to be collected now, apart from the network checks: re-read at the start of every origin batch (finding C), because a
// Refresh lasts long enough for evidence, an approval or a hold to change while an earlier origin is collecting. Returns null or { outcome, reason }.
function notCollectableNow(ctx, c, ledger, cur, today) {
  const rec = currentRecord(ledger, c.id), scope = cur.scopes.get(c.id), s = cur.cfg.sources.find(x => x.id === c.id);
  if (!rec || rec.id !== c.rec.id) return { outcome: 'cancelled', reason: rec ? 'approval-replaced' : 'approval-withdrawn' };
  const st = approvalStatus(rec, scope, today);
  if (!st.usable) return { outcome: 'blocked', reason: `approval-${st.state}` };
  if (!s || !featureStatus(s, 'auto-refresh', opts(cur.cfg, today)).available) return { outcome: 'blocked', reason: 'permission-not-effective' };
  try { verifyEligibility(ctx, c.id, c.feed); } catch (e) { return { outcome: 'blocked', reason: `eligibility-not-verified:${e.code || 'error'}` }; }
  const hold = holdsFor(ctx, [s])[c.id];
  if (hold) return { outcome: 'held', reason: hold.code || 'held' };
  return null;
}

// Which subscribed sources a standing Refresh would request now, and why each other one is not requested: the selection a Refresh makes before any
// batch (moved here unchanged from standingRefresh, U1, so that the interface's readiness and the Refresh cannot disagree). It reads only; `set` records
// an outcome for each source that is not selected; `eligibleAt` (optional) receives, for a source that is not due, when it becomes due.
// `only` (Refresh on open): a set of approval ids. It can only narrow: a source whose current approval is not in it is left out of this Refresh
// altogether (no outcome, no request), and every other gate below still applies to the rest.
function selectStandingSources(ctx, { fstate, ledger, cur, user, T0, today, set, eligibleAt = null, only = null }) {
  const cands = [];
  for (const s of cur.cfg.sources.filter(x => user.subscriptions[x.id] === true)) {
    const rec = currentRecord(ledger, s.id), scope = cur.scopes.get(s.id);
    if (only && (!rec || !only.has(rec.id))) continue;
    if (!rec) { set(s.id, 'blocked', 'no-standing-approval'); continue; }
    const st = approvalStatus(rec, scope, today);
    if (!st.usable) { set(s.id, 'blocked', `approval-${st.state}`); continue; }
    if (!featureStatus(s, 'auto-refresh', opts(cur.cfg, today)).available) { set(s.id, 'blocked', 'permission-not-effective'); continue; }
    const feed = scope.endpoints.feeds[0];
    try { verifyEligibility(ctx, s.id, feed); } catch (e) { set(s.id, 'blocked', `eligibility-not-verified:${e.code || 'error'}`); continue; }
    const hold = holdsFor(ctx, [s])[s.id];
    if (hold) { set(s.id, 'held', hold.code || 'held'); continue; }
    const L = scope.limits, fs = fstate.sources[s.id] || {}, lr = Number(fs.lastRequestAt) || 0, origin = new URL(feed).origin, ob = fstate.origins[origin] || {};
    // When a source is not due, the time it becomes due is the LATEST of every end that applies (its interval, the origin's back-off, the origin's
    // batch period), for the interface's "next eligible refresh" (frame.mjs). The Refresh itself records the first reason, as before.
    const ends = [lr ? lr + L.minIntervalMinutes * 60_000 : 0, ob.blockedUntil || 0, ob.batchAt ? ob.batchAt + L.originBatchMinutes * 60_000 : 0].filter(x => x > T0);
    if (ends.length && eligibleAt) eligibleAt.set(s.id, Math.max(...ends));
    if (lr && T0 - lr < L.minIntervalMinutes * 60_000) { set(s.id, 'not-due', 'interval-not-reached', { until: new Date(lr + L.minIntervalMinutes * 60_000).toISOString() }); continue; }
    if (ob.blockedUntil && T0 < ob.blockedUntil) { set(s.id, 'not-due', 'retry-after', { until: new Date(ob.blockedUntil).toISOString() }); continue; }
    if (ob.batchAt && T0 - ob.batchAt < L.originBatchMinutes * 60_000) { set(s.id, 'not-due', 'origin-batch-interval-not-reached', { until: new Date(ob.batchAt + L.originBatchMinutes * 60_000).toISOString() }); continue; }
    cands.push({ id: s.id, rec, L, feed, origin, lr, requirement: identificationOf(s) });
  }
  return cands;
}

// One batch per origin: its feeds least recently attempted first, all with the same identification requirement and limit profile, at most 19 (the
// planning a Refresh makes after selection, moved here unchanged in the U1 corrections so the interface's readiness applies exactly the same rules).
// A source at the same origin with a different requirement or limit profile is blocked for this Refresh; one past the 19th feed is deferred.
function planStandingBatches(cands, set, budget) {
  const groups = new Map();
  for (const c of cands) { if (!groups.has(c.origin)) groups.set(c.origin, []); groups.get(c.origin).push(c); }
  const batchesPlanned = [];
  for (const [origin, list] of groups) {
    list.sort((a, b) => a.lr - b.lr || (a.id < b.id ? -1 : 1));
    const head = list[0], same = c => c.requirement === head.requirement && LIMIT_PROFILE.every(k => c.L[k] === head.L[k]);
    const ok = [];
    for (const c of list) { if (!same(c)) set(c.id, 'blocked', 'same-origin-mismatch'); else if (ok.length < budget.maxFeedsPerOrigin) ok.push(c); else set(c.id, 'deferred', 'more-than-19-feeds-at-this-origin'); }
    batchesPlanned.push({ origin, feeds: ok, key: Math.min(...ok.map(c => c.lr)) });
  }
  batchesPlanned.sort((a, b) => a.key - b.key || (a.origin < b.origin ? -1 : 1));
  return batchesPlanned;
}

// Read-only readiness for the interface (U1): what a press would do now, from the persisted retrieval record, the ledger, permissions and holds. It
// sends nothing and writes nothing (unlike a Refresh, it does not record an unrecorded narrowing; approvalStatus reports the narrowed state). Returns
// per-source { state: 'due' | 'not-due' | 'held' | 'blocked', reason, until } or { unknown: code } when it cannot be worked out.
export function standingReadiness(ctx, { now = Date.now() } = {}) {
  const T0 = now, today = isoDate(T0);
  let fstate; try { fstate = readFetchState(ctx); } catch (e) { return { unknown: e.code || 'retrieval-state-unreadable' }; }
  let ledger, cur, user;
  try { ({ ledger } = readLedger(ctx)); } catch (e) { return { unknown: 'ledger-unreadable' }; }
  try { cur = currentScopes(ctx, today); user = loadUser(ctx); } catch (e) { return { unknown: 'configuration-unusable' }; }
  if (cur.unusable) return { unknown: 'configuration-unusable' };
  const out = {}, eligibleAt = new Map();
  const set = (id, o, reason) => { out[id] = { state: ['not-due', 'held', 'deferred'].includes(o) ? o : 'blocked', reason }; };
  const cands = selectStandingSources(ctx, { fstate, ledger, cur, user, T0, today, set, eligibleAt });
  const planned = planStandingBatches(cands, set, STANDING_BUDGET);   // the same planning as a Refresh: same-origin mismatches blocked, the 20th feed deferred
  // A batch whose identifier cannot be built now is refused by a Refresh before any request (executeStandingBatch): it is reported as not refreshable.
  const idRecord = readJson(ctx, IDENTIFIER_RECORD, null), version = programVersion();
  for (const b of planned) {
    let refusal = null; try { userAgentFor(idRecord, version, b.feeds[0].requirement); } catch (e) { refusal = `identifier-${e.code || 'refused'}`; }
    for (const c of b.feeds) out[c.id] = refusal ? { state: 'blocked', reason: refusal } : { state: 'due' };
  }
  const usable = planned.filter(b => b.feeds.every(c => out[c.id].state === 'due'));
  for (const [id, at] of eligibleAt) if (out[id] && out[id].state === 'not-due') out[id].until = new Date(at).toISOString();
  // What cannot be known in advance is said, not guessed: a source that is not due now but shares an origin with an approved source of another
  // requirement or limit profile may be held back by the same rule when it is due; and a Refresh sends at most `maxRequests` requests (each origin's
  // robots.txt as well), so the rest wait for a later Refresh. The interface reports these as possibilities, never as a time.
  const approved = cur.cfg.sources.filter(sc => out[sc.id] && (['due', 'not-due', 'deferred'].includes(out[sc.id].state) || out[sc.id].reason === 'same-origin-mismatch'));
  const profilesAt = new Map(), originOf = sc => new URL(sc.scope.feedUrls[0]).origin;
  for (const sc of approved) { const L = (cur.scopes.get(sc.id) || {}).limits || {}, k = `${identificationOf(sc)}|${LIMIT_PROFILE.map(x => L[x]).join(',')}`; if (!profilesAt.has(originOf(sc))) profilesAt.set(originOf(sc), new Set()); profilesAt.get(originOf(sc)).add(k); }
  for (const sc of approved) if (profilesAt.get(originOf(sc)).size > 1) out[sc.id].sharedOriginMismatch = true;
  const estimatedRequests = usable.reduce((n, b) => n + b.feeds.length + 1, 0);
  return { sources: out, estimatedRequests, maxRequests: STANDING_BUDGET.maxRequests };
}

// `mono` is the monotonic clock and `pressedAtMono` the moment Refresh was pressed on it: the 40 s cut-off and the 45 s deadline are measured from the
// press, collection-lock acquisition included (finding E). `clock` (the wall clock) is used only for dates: evidence age, dated permissions and the
// persisted retrieval record.
async function standingRefresh(ctx, { clock, mono, pressedAtMono, makeTransport, signal = null, onBatch = null, registerAbort = null, onPlan = null, budget = STANDING_BUDGET, onlyApprovals = null }) {
  if (signal !== null && !(signal instanceof AbortSignal)) throw new PlanRefused('bad-signal');
  const only = onlyOf(onlyApprovals);
  const T0 = clock(), M0 = pressedAtMono, deadlineAt = M0 + budget.deadlineMs, cutoffAt = M0 + budget.startCutoffMs, today = isoDate(T0), refreshId = randomBytes(8).toString('hex');
  const outcomes = {}, set = (id, o, reason, extra = {}) => { outcomes[id] = { outcome: o, ...(reason ? { reason } : {}), ...extra }; };
  const controllers = new Map(), sourceSignal = id => { if (!controllers.has(id)) controllers.set(id, new AbortController()); return controllers.get(id).signal; };
  if (typeof registerAbort === 'function') registerAbort(id => { sourceSignal(id); controllers.get(id).abort(); });
  const summary = () => ({ refreshId, startedAt: new Date(T0).toISOString(), outcomes, requests: used, batches, collectionMs: Math.round(mono() - M0), ...(persistenceFailure ? { persistenceFailure } : {}) });
  let used = 0, batches = 0, persistenceFailure = null; const wireMark = { mono: null };
  await evaluateStanding(ctx, { now: T0 });   // a ledger that cannot be read refuses the whole Refresh here, before anything is selected
  let fstate; try { fstate = readFetchState(ctx); } catch (e) { throw new PlanRefused(e.code || 'retrieval-state-unreadable', 'the retrieval state cannot be read; nothing is requested until it is repaired'); }
  const { ledger } = readLedger(ctx), cur = currentScopes(ctx, today);
  if (cur.unusable) throw new PlanRefused('configuration-unusable', cur.unusable);
  const user = loadUser(ctx);
  const cands = selectStandingSources(ctx, { fstate, ledger, cur, user, T0, today, set, only });
  const batchesPlanned = planStandingBatches(cands, set, budget);
  // For the interface's progress only (U1): how many sources this Refresh will try to read. A count; it changes nothing that follows.
  if (typeof onPlan === 'function') { try { onPlan({ eligible: batchesPlanned.reduce((n, b) => n + b.feeds.length, 0) }); } catch { /* reporting only */ } }
  for (let i = 0; i < batchesPlanned.length; i++) {
    const b = batchesPlanned[i], rest = () => batchesPlanned.slice(i).flatMap(x => x.feeds).filter(c => !outcomes[c.id]);
    if (signal && signal.aborted) { for (const c of rest()) set(c.id, 'cancelled', 'session-closed'); break; }
    if (mono() >= cutoffAt) { for (const c of rest()) set(c.id, 'deferred', 'refresh-start-cutoff'); break; }
    // At the start of every origin batch: the approval, its status, the permissions, the trial evidence and the holds, as they are NOW.
    let led2, cur2; const t = clock(), today2 = isoDate(t);
    try { led2 = readLedger(ctx).ledger; cur2 = currentScopes(ctx, today2); } catch (e) { for (const c of rest()) set(c.id, 'blocked', e.code || 'ledger-unusable'); break; }
    if (cur2.unusable) { for (const c of rest()) set(c.id, 'blocked', 'configuration-unusable'); break; }
    const feeds = [];
    for (const c of b.feeds) { const why = notCollectableNow(ctx, c, led2, cur2, today2); if (why) set(c.id, why.outcome, why.reason); else feeds.push(c); }
    if (!feeds.length) continue;
    const needed = 1 + feeds.length;
    if (used + needed > budget.maxRequests) { for (const c of rest()) set(c.id, 'deferred', 'request-budget'); break; }
    const head = feeds[0], batchId = randomBytes(6).toString('hex');
    const plan = { version: 1, homeId: ctx.homeId, createdAt: new Date(t - 1000).toISOString(), expiresAt: new Date(t + 60_000).toISOString(), sources: feeds.map(c => ({ sourceId: c.id, feedUrl: c.feed, minIntervalMinutes: c.L.minIntervalMinutes })),
      limits: { maxBytes: head.L.maxBytes, timeoutMs: head.L.timeoutMs, maxRedirects: head.L.maxRedirects, maxRequests: needed, defaultBackoffMinutes: head.L.defaultBackoffMinutes, globalMinSpacingMs: head.L.globalMinSpacingMs, originBatchMinutes: head.L.originBatchMinutes } };
    const authority = { refreshId, batchId, origin: b.origin, deadlineAt, cutoffAt, mono, batchStartMono: mono(), wireMark, approvals: Object.fromEntries(feeds.map(c => [c.id, { approvalId: c.rec.id, ceilingDigest: c.rec.ceiling.digest }])) };
    let res;
    try { res = await executeStandingBatch(ctx, { plan, authority, requirement: head.requirement, clock, signal, sourceSignal, makeTransport, refreshStartedAt: T0 }); }
    catch (e) { for (const c of feeds) set(c.id, 'failed', `batch-refused:${e.code || 'error'}`); batches++; continue; }   // refused before any request (plan, policy, identifier)
    batches++; used += res.requests || 0;   // every attempted request counts, whatever became of the batch
    if (res.failed) { for (const c of feeds) set(c.id, 'failed', `batch-refused:${res.failure}`); }
    else {
      for (const c of feeds) {
        if (res.superseded) { set(c.id, 'superseded', 'permissions-changed-during-batch'); continue; }
        const k = classify(res.sources[c.id]); set(c.id, k.outcome, k.reason);
      }
      if (typeof onBatch === 'function') { try { await onBatch(res); } catch { /* the session reports its own adoption failures */ } }
    }
    // A write to the retrieval state failed during this batch: a reservation or a publisher's restriction may not be on disk. Nothing more is
    // requested in this Refresh, and the failure is reported (final review of #65, C).
    if (res.persistenceFailure) { persistenceFailure = res.persistenceFailure; for (const c of batchesPlanned.slice(i + 1).flatMap(x => x.feeds).filter(c => !outcomes[c.id])) set(c.id, 'deferred', persistenceFailure); break; }
  }
  try { await evaluateStanding(ctx, { now: clock() }); } catch { /* reported by the next Refresh */ }
  return summary();
}

// The real entry for an everyday Refresh. Exactly these options: `signal` (the session's stop; it can only stop), `onBatch` (the session's hand-over
// of each origin's result, as it finishes), `registerAbort` (receives the function the session calls to cancel one source's request on an in-app
// withdrawal) and `pressedAt` (the moment Refresh was pressed, on the monotonic clock performance.now(), so the deadline includes the time taken to
// acquire the collection lock; it can only shorten the Refresh: a value in the future or more than a minute old is ignored). No clock, transport,
// plan, budget or permission can be passed in.
// `onlyApprovals` (Refresh on open): an array or set of standing approval ids; the Refresh is narrowed to sources whose current approval is one of them.
// It can only narrow. Absent or null: a press, every source.
const STANDING_OPTIONS = ['signal', 'onBatch', 'registerAbort', 'pressedAt', 'onPlan', 'onlyApprovals'];
function onlyOf(v) {
  if (v === null || v === undefined) return null;
  const list = v instanceof Set ? [...v] : v;
  if (!Array.isArray(list) || list.some(x => typeof x !== 'string' || !/^[0-9a-f]{24}$/.test(x))) throw new PlanRefused('bad-only-approvals');
  return new Set(list);
}
export async function runStandingRefresh(ctx, options = {}) {
  const keys = Object.keys(options);
  if (keys.some(k => !STANDING_OPTIONS.includes(k))) throw new PlanRefused('unknown-option', keys.filter(k => !STANDING_OPTIONS.includes(k)).join(', '));
  const m = performance.now(), p = Number(options.pressedAt);
  const pressedAtMono = Number.isFinite(p) && p <= m && m - p <= 60_000 ? p : m;
  return standingRefresh(ctx, { clock: () => Date.now(), mono: () => performance.now(), pressedAtMono, makeTransport: createProductionTransport, signal: options.signal || null, onBatch: options.onBatch || null, registerAbort: options.registerAbort || null, onPlan: options.onPlan || null , onlyApprovals: options.onlyApprovals ?? null });
}
// For the offline tests only (not reachable from runStandingRefresh, the session, the command line, a file or the environment): the same logic with
// a simulated clock, a separate simulated monotonic clock, a transport over local fictional servers and, for deadline tests, a smaller budget.
export const __runStandingForTests = (ctx, { now = () => Date.now(), mono = null, pressedAtMono = null, transportFactory, budget = STANDING_BUDGET, signal = null, onBatch = null, registerAbort = null, onPlan = null, onlyApprovals = null } = {}) => {
  const clock = typeof now === 'function' ? now : () => now, m = typeof mono === 'function' ? mono : clock;
  return standingRefresh(ctx, { clock, mono: m, pressedAtMono: Number.isFinite(pressedAtMono) ? pressedAtMono : m(), makeTransport: transportFactory, budget, signal, onBatch, registerAbort, onPlan, onlyApprovals });
};
// For the offline tests only: the network gate for one source exactly as a batch built now would use it.
export const __standingGatesForTests = {
  network(ctx, sourceId, approvalId, clock = () => Date.now()) {
    const t = clock(), cur = currentScopes(ctx, isoDate(t)), scope = cur.scopes.get(sourceId), s = cur.cfg.sources.find(x => x.id === sourceId), L = scope.limits, feed = scope.endpoints.feeds[0];
    const requirement = identificationOf(s), version = programVersion(), userAgent = userAgentFor(readJson(ctx, IDENTIFIER_RECORD, null), version, requirement);
    const plan = { version: 1, homeId: ctx.homeId, createdAt: new Date(t - 1000).toISOString(), expiresAt: new Date(t + 60_000).toISOString(), sources: [{ sourceId, feedUrl: feed, minIntervalMinutes: L.minIntervalMinutes }],
      limits: { maxBytes: L.maxBytes, timeoutMs: L.timeoutMs, maxRedirects: L.maxRedirects, maxRequests: 2, defaultBackoffMinutes: L.defaultBackoffMinutes, globalMinSpacingMs: L.globalMinSpacingMs, originBatchMinutes: L.originBatchMinutes } };
    const permit = standingNetworkPermit(ctx, plan, { approvals: { [sourceId]: { approvalId } } }, clock, { userAgent, version, requirement });
    return () => permit(sourceId, {});
  },
};
