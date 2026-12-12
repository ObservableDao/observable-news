// P5A: the one entry for a future approved real refresh. It takes a plan and the nonce of its approval and nothing else: no transport, no fetch
// function, no flag. Everything that can refuse does so BEFORE any request: the operator identifier (inactive today), the plan, the approval
// (bound to the plan's hash, this home, unexpired, unused), the configuration (every plan source must still be subscribed, permitted to
// refresh, at the address the reviewed configuration names, and no more often than its reviewed interval). The approval is consumed before the
// first request, so a replay cannot run.
//
// Nothing in this repository calls runApprovedRefresh with a real plan: the command-line tool does not import this file, no approval exists, and
// no identifier is active. A test-only transport cannot be selected here by any option, environment variable or file (tests/p5a pin this).
import { checkProjectPolicy } from './project-policy.mjs';
import { holdTransient } from './transient-handoff.mjs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../../product/context.mjs';
import { userAgentFor, IDENTIFIER_RECORD } from './operator-id.mjs';
import { identificationOf } from '../identification.mjs';
import { validatePlan, checkApproval, consumeApproval, planHash, approvalExpiry, PlanRefused } from './run-plan.mjs';
import { createProductionTransport } from './real-transport.mjs';
import { FETCH_STATE_FILE, emptyFetchState } from './fetch-state.mjs';
import { refresh, isoDate } from './refresh.mjs';
import { featureStatus } from '../permissions.mjs';
import { opts } from './register.mjs';
import { atomicWrite, loadConfig, loadUser, loadStore, readJson } from './home.mjs';
import { randomBytes } from 'node:crypto';
import { readLedger, currentRecord, approvalStatus, currentScopes, evaluateStanding, standingAuthorises, evaluateUnderHeldLock } from './standing-ledger.mjs';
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
    sources: Object.fromEntries(Object.entries(result.sources || {}).map(([id, r]) => [id, { status: r.status, ...(r.reason ? { reason: r.reason } : {}), ...(r.fetched !== undefined ? { fetched: r.fetched, stored: r.stored, transient: r.transient } : {}) }])),
    superseded: !!result.superseded, ...(excludedOf(result) ? { excluded: excludedOf(result) } : {}) };
  atomicWrite(ctx, `${RUNS_DIR}/${at.replace(/[:.]/g, '-')}.json`, record);
  return record;
}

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
  await consumeApproval(ctx, plan, nonce, t0);                                                 // spent before the first request
  const transport = makeTransport({ plan, userAgent, now: clock, load: () => readJson(ctx, FETCH_STATE_FILE, emptyFetchState()), save: s => atomicWrite(ctx, FETCH_STATE_FILE, s), isPermitted: stoppable(permitNow(ctx, plan, nonce, clock, { userAgent, version, requirement }), signal), signal, mayUseValidators: validatorsAllowed(ctx, clock) });
  let result;
  try { result = await refresh(ctx, { transport, now: t0, only, clock }); }
  finally { if (typeof transport.close === 'function') transport.close(); }   // the production connector is revoked when the run ends
  const record = writeRunRecord(ctx, { at: new Date(t0).toISOString(), plan, nonce, userAgent, result, stats: transport.stats() });
  return { homeId: ctx.homeId, at: new Date(t0).toISOString(), record, excluded: excludedOf(result), takeTransient: holdTransient(result.transient), sources: result.sources, superseded: !!result.superseded, retainedCount: Object.values(result.sources).reduce((n, r) => n + (r.stored || 0), 0) };
}

// A stop signal can only STOP a run: once it fires, every later request is refused ('session-closed') and an in-flight one is aborted. It cannot
// permit anything the run would otherwise refuse.
const stoppable = (permit, signal) => !signal ? permit : (id, req) => (signal.aborted ? { ok: false, code: 'session-closed' } : permit(id, req));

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
function standingNetworkPermit(ctx, plan, authority, clock, { userAgent, version, requirement }) {
  return (sourceId, req = {}) => {
    try {
      const t = clock();
      let ua; try { ua = userAgentFor(readJson(ctx, IDENTIFIER_RECORD, null), version, requirement); } catch { return no('identifier-inactive'); }
      if (ua !== userAgent) return no('identifier-changed');
      if (t >= Date.parse(plan.expiresAt)) return no('plan-expired');
      const a = authority.approvals[sourceId], p = plan.sources.find(x => x.sourceId === sourceId);
      if (!a || !p) return no('not-in-this-batch');
      const auth = standingAuthorises(ctx, sourceId, a.approvalId, t);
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
// Gates 2 and 4: may material ALREADY retrieved for this source still be handled? The approval only: same approval, active, within its ceiling, terms
// evidence inside the backstop. What may be shown or kept item by item is then decided by the permissions and item policy, as always.
export function standingContentPermit(ctx, approvals, clock = () => Date.now()) {
  return sourceId => { const a = approvals[sourceId]; if (!a) return no('not-in-this-batch'); const r = standingAuthorises(ctx, sourceId, a.approvalId, clock()); return r.ok ? true : no(r.code); };
}

function writeStandingRunRecord(ctx, { at, plan, authority, userAgent, result, stats }) {
  const record = { kind: 'standing', at, refreshId: authority.refreshId, batchId: authority.batchId, origin: authority.origin, planHash: planHash(plan), approvals: authority.approvals,
    applicationVersion: programVersion(), userAgent, requests: stats.requests, ...(stats.wire ? { wire: stats.wire } : {}),
    sources: Object.fromEntries(Object.entries(result.sources || {}).map(([id, r]) => [id, { status: r.status, ...(r.reason ? { reason: r.reason } : {}), ...(r.fetched !== undefined ? { fetched: r.fetched, stored: r.stored, transient: r.transient } : {}) }])),
    superseded: !!result.superseded, ...(excludedOf(result) ? { excluded: excludedOf(result) } : {}) };
  atomicWrite(ctx, `${RUNS_DIR}/${at.replace(/[:.]/g, '-')}-standing-${authority.batchId}.json`, record);   // never the trial file name
  return record;
}

// One origin's batch: its own internal plan (exactly its due feeds, the standing limits, valid for 60 s), connector, transport, commit and run record.
async function executeStandingBatch(ctx, { plan, authority, requirement, clock, signal, sourceSignal, makeTransport, refreshStartedAt }) {
  validatePlan(plan); checkProjectPolicy(plan);
  const version = programVersion();
  const userAgent = userAgentFor(readJson(ctx, IDENTIFIER_RECORD, null), version, requirement);
  const content = standingContentPermit(ctx, authority.approvals, clock);
  const commitGate = { decide: at => {
    evaluateUnderHeldLock(ctx, at);   // under the 'standing' lock: a narrowing or expiry detected now is persisted before the decision
    const denied = new Map();
    for (const id of Object.keys(authority.approvals)) { const g = content(id); if (g !== true) denied.set(id, g.code); }
    return denied;
  } };
  const transport = makeTransport({ plan, userAgent, now: clock, load: () => readJson(ctx, FETCH_STATE_FILE, emptyFetchState()), save: st => atomicWrite(ctx, FETCH_STATE_FILE, st),
    isPermitted: stoppable(standingNetworkPermit(ctx, plan, authority, clock, { userAgent, version, requirement }), signal), mayUseValidators: validatorsAllowed(ctx, clock), signal,
    deadlineAt: authority.deadlineAt, startCutoffAt: authority.cutoffAt, sourceSignal });
  const t0 = clock();
  let result;
  try { result = await refresh(ctx, { transport, now: t0, only: new Set(plan.sources.map(p => p.sourceId)), clock, contentGate: content, commitGate, refreshStartedAt }); }
  finally { if (typeof transport.close === 'function') transport.close(); }   // the connector is revoked when the batch ends
  const stats = transport.stats(), at = new Date(t0).toISOString();
  const record = writeStandingRunRecord(ctx, { at, plan, authority, userAgent, result, stats });
  const tagged = (result.transient || []).map(x => ({ ...x, approval: authority.approvals[x.source] ? authority.approvals[x.source].approvalId : null }));   // in memory only
  return { homeId: ctx.homeId, at, record, standing: { refreshId: authority.refreshId, batchId: authority.batchId, origin: authority.origin }, approvals: authority.approvals,
    takeTransient: holdTransient(tagged), sources: result.sources, superseded: !!result.superseded, retainedCount: Object.values(result.sources || {}).reduce((n, r) => n + (r.stored || 0), 0), requests: stats.requests, wire: stats.wire };
}

// What a source's batch status means for the Refresh's honest outcome classes.
const CANCELLED = /^(refresh-deadline|session-closed|approval-|permission-withdrawn|unsubscribed|identifier-|identification-changed|endpoint-no-longer-approved|limits-narrowed|plan-expired|not-in-this-batch|configuration-unusable)/;
const NOT_DUE = /^(interval-not-reached|origin-batch-interval-not-reached|retry-after|minimum retrieval interval)/;
const HELD = /^(manual-review-required|suspended-by-publisher-answer|redirect-requires-review)/;
const DEFERRED = /^(refresh-start-cutoff|request-budget-exhausted)/;
function classify(r) {
  if (!r) return { outcome: 'failed', reason: 'no-result' };
  if (r.status === 'ok') return { outcome: 'read' };
  const why = String(r.reason || r.code || '');
  if (r.status === 'cancelled' || CANCELLED.test(why)) return { outcome: 'cancelled', reason: why };
  if (r.status === 'skipped' || NOT_DUE.test(why)) return { outcome: 'not-due', reason: why };
  if (HELD.test(why)) return { outcome: 'held', reason: why };
  if (DEFERRED.test(why)) return { outcome: 'deferred', reason: why };
  if (r.status === 'unavailable') return { outcome: 'blocked', reason: why };
  return { outcome: 'failed', reason: why };
}

async function standingRefresh(ctx, { clock, makeTransport, signal = null, onBatch = null, registerAbort = null, budget = STANDING_BUDGET }) {
  if (signal !== null && !(signal instanceof AbortSignal)) throw new PlanRefused('bad-signal');
  const T0 = clock(), deadlineAt = T0 + budget.deadlineMs, cutoffAt = T0 + budget.startCutoffMs, today = isoDate(T0), refreshId = randomBytes(8).toString('hex');
  const outcomes = {}, set = (id, o, reason, extra = {}) => { outcomes[id] = { outcome: o, ...(reason ? { reason } : {}), ...extra }; };
  const controllers = new Map(), sourceSignal = id => { if (!controllers.has(id)) controllers.set(id, new AbortController()); return controllers.get(id).signal; };
  if (typeof registerAbort === 'function') registerAbort(id => { sourceSignal(id); controllers.get(id).abort(); });
  const summary = () => ({ refreshId, startedAt: new Date(T0).toISOString(), outcomes, requests: used, batches, collectionMs: clock() - T0 });
  let used = 0, batches = 0;
  await evaluateStanding(ctx, { now: T0 });   // a ledger that cannot be read refuses the whole Refresh here, before anything is selected
  const { ledger } = readLedger(ctx), cur = currentScopes(ctx, today);
  if (cur.unusable) throw new PlanRefused('configuration-unusable', cur.unusable);
  const user = loadUser(ctx), fstate = readJson(ctx, FETCH_STATE_FILE, null) || emptyFetchState(); fstate.sources ||= {}; fstate.origins ||= {};
  const cands = [];
  for (const s of cur.cfg.sources.filter(x => user.subscriptions[x.id] === true)) {
    const rec = currentRecord(ledger, s.id), scope = cur.scopes.get(s.id);
    if (!rec) { set(s.id, 'blocked', 'no-standing-approval'); continue; }
    const st = approvalStatus(rec, scope, today);
    if (!st.usable) { set(s.id, 'blocked', `approval-${st.state}`); continue; }
    if (!featureStatus(s, 'auto-refresh', opts(cur.cfg, today)).available) { set(s.id, 'blocked', 'permission-not-effective'); continue; }
    const feed = scope.endpoints.feeds[0];
    try { verifyEligibility(ctx, s.id, feed); } catch (e) { set(s.id, 'blocked', `eligibility-not-verified:${e.code || 'error'}`); continue; }
    const hold = holdsFor(ctx, [s])[s.id];
    if (hold) { set(s.id, 'held', hold.code || 'held'); continue; }
    const L = scope.limits, fs = fstate.sources[s.id] || {}, lr = Number(fs.lastRequestAt) || 0, origin = new URL(feed).origin, ob = fstate.origins[origin] || {};
    if (lr && T0 - lr < L.minIntervalMinutes * 60_000) { set(s.id, 'not-due', 'interval-not-reached', { until: new Date(lr + L.minIntervalMinutes * 60_000).toISOString() }); continue; }
    if (ob.blockedUntil && T0 < ob.blockedUntil) { set(s.id, 'not-due', 'retry-after', { until: new Date(ob.blockedUntil).toISOString() }); continue; }
    if (ob.batchAt && T0 - ob.batchAt < L.originBatchMinutes * 60_000) { set(s.id, 'not-due', 'origin-batch-interval-not-reached', { until: new Date(ob.batchAt + L.originBatchMinutes * 60_000).toISOString() }); continue; }
    cands.push({ id: s.id, rec, L, feed, origin, lr, requirement: identificationOf(s) });
  }
  // One batch per origin: its feeds least recently attempted first, all with the same identification requirement and limit profile, at most 19.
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
  for (let i = 0; i < batchesPlanned.length; i++) {
    const b = batchesPlanned[i], rest = () => batchesPlanned.slice(i).flatMap(x => x.feeds);
    if (signal && signal.aborted) { for (const c of rest()) set(c.id, 'cancelled', 'session-closed'); break; }
    if (clock() >= cutoffAt) { for (const c of rest()) set(c.id, 'deferred', 'refresh-start-cutoff'); break; }
    const needed = 1 + b.feeds.length;
    if (used + needed > budget.maxRequests) { for (const c of rest()) set(c.id, 'deferred', 'request-budget'); break; }
    const t = clock(), head = b.feeds[0], batchId = randomBytes(6).toString('hex');
    const plan = { version: 1, homeId: ctx.homeId, createdAt: new Date(t - 1000).toISOString(), expiresAt: new Date(t + 60_000).toISOString(), sources: b.feeds.map(c => ({ sourceId: c.id, feedUrl: c.feed, minIntervalMinutes: c.L.minIntervalMinutes })),
      limits: { maxBytes: head.L.maxBytes, timeoutMs: head.L.timeoutMs, maxRedirects: head.L.maxRedirects, maxRequests: needed, defaultBackoffMinutes: head.L.defaultBackoffMinutes, globalMinSpacingMs: head.L.globalMinSpacingMs, originBatchMinutes: head.L.originBatchMinutes } };
    const authority = { refreshId, batchId, origin: b.origin, deadlineAt, cutoffAt, approvals: Object.fromEntries(b.feeds.map(c => [c.id, { approvalId: c.rec.id, ceilingDigest: c.rec.ceiling.digest }])) };
    let res;
    try { res = await executeStandingBatch(ctx, { plan, authority, requirement: head.requirement, clock, signal, sourceSignal, makeTransport, refreshStartedAt: T0 }); }
    catch (e) { for (const c of b.feeds) set(c.id, 'failed', `batch-refused:${e.code || 'error'}`); batches++; continue; }
    batches++; used += res.requests || 0;
    for (const c of b.feeds) {
      if (res.superseded) { set(c.id, 'superseded', 'permissions-changed-during-batch'); continue; }
      const k = classify(res.sources[c.id]); set(c.id, k.outcome, k.reason);
    }
    if (typeof onBatch === 'function') { try { await onBatch(res); } catch { /* the session reports its own adoption failures */ } }
  }
  try { await evaluateStanding(ctx, { now: clock() }); } catch { /* reported by the next Refresh */ }
  return summary();
}

// The real entry for an everyday Refresh. Exactly these options: `signal` (the session's stop; it can only stop), `onBatch` (the session's hand-over
// of each origin's result, as it finishes) and `registerAbort` (receives the function the session calls to cancel one source's request on an in-app
// withdrawal). No clock, transport, plan, budget or permission can be passed in.
const STANDING_OPTIONS = ['signal', 'onBatch', 'registerAbort'];
export async function runStandingRefresh(ctx, options = {}) {
  const keys = Object.keys(options);
  if (keys.some(k => !STANDING_OPTIONS.includes(k))) throw new PlanRefused('unknown-option', keys.filter(k => !STANDING_OPTIONS.includes(k)).join(', '));
  return standingRefresh(ctx, { clock: () => Date.now(), makeTransport: createProductionTransport, signal: options.signal || null, onBatch: options.onBatch || null, registerAbort: options.registerAbort || null });
}
// For the offline tests only (not reachable from runStandingRefresh, the session, the command line, a file or the environment): the same logic with
// a simulated clock, a transport over local fictional servers and, for deadline tests, a smaller budget.
export const __runStandingForTests = (ctx, { now = () => Date.now(), transportFactory, budget = STANDING_BUDGET, signal = null, onBatch = null, registerAbort = null } = {}) =>
  standingRefresh(ctx, { clock: typeof now === 'function' ? now : () => now, makeTransport: transportFactory, budget, signal, onBatch, registerAbort });
