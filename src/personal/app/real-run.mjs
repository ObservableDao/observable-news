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
  const record = { at, planHash: planHash(plan), approval: nonce, applicationVersion: programVersion(), userAgent, requests: stats.requests, ...(stats.wire ? { wire: stats.wire } : {}),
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
