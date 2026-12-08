// P5A: the one entry for a future approved real refresh. It takes a plan and the nonce of its approval and nothing else: no transport, no fetch
// function, no flag. Everything that can refuse does so BEFORE any request: the operator identifier (inactive today), the plan, the approval
// (bound to the plan's hash, this home, unexpired, unused), the configuration (every plan source must still be subscribed, permitted to
// refresh, at the address the reviewed configuration names, and no more often than its reviewed interval). The approval is consumed before the
// first request, so a replay cannot run.
//
// Nothing in this repository calls runApprovedRefresh with a real plan: the command-line tool does not import this file, no approval exists, and
// no identifier is active. A test-only transport cannot be selected here by any option, environment variable or file (tests/p5a pin this).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../../product/context.mjs';
import { activeUserAgent, IDENTIFIER_RECORD } from './operator-id.mjs';
import { validatePlan, checkApproval, consumeApproval, planHash, PlanRefused } from './run-plan.mjs';
import { createProductionTransport } from './real-transport.mjs';
import { FETCH_STATE_FILE, emptyFetchState } from './fetch-state.mjs';
import { refresh, isoDate } from './refresh.mjs';
import { featureStatus } from '../permissions.mjs';
import { opts } from './register.mjs';
import { atomicWrite, loadConfig, loadUser, readJson } from './home.mjs';

export const programVersion = () => JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')).version;
export const RUNS_DIR = 'state/runs';

// Everything that must still be true of the configuration, checked before the approval is spent. Returns the set of source ids the run covers.
export function checkPlanAgainstConfiguration(ctx, plan, now) {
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
  }
  return new Set(plan.sources.map(p => p.sourceId));
}

function permittedNow(ctx) {
  return sourceId => {
    try {
      const cfg = loadConfig(ctx), user = loadUser(ctx), s = cfg.sources.find(x => x.id === sourceId);
      return !!s && user.subscriptions[s.id] === true && featureStatus(s, 'auto-refresh', opts(cfg, isoDate(Date.now()))).available;
    } catch { return false; }
  };
}

// The run record: counts, status classes and the plan hash, kept in the home. No headline, summary or address of the person's own.
function writeRunRecord(ctx, { at, plan, nonce, userAgent, result, stats }) {
  const record = { at, planHash: planHash(plan), approval: nonce, applicationVersion: programVersion(), userAgent, requests: stats.requests,
    sources: Object.fromEntries(Object.entries(result.sources || {}).map(([id, r]) => [id, { status: r.status, ...(r.reason ? { reason: r.reason } : {}), ...(r.fetched !== undefined ? { fetched: r.fetched, stored: r.stored, transient: r.transient } : {}) }])),
    superseded: !!result.superseded };
  atomicWrite(ctx, `${RUNS_DIR}/${at.replace(/[:.]/g, '-')}.json`, record);
  return record;
}

async function execute(ctx, { plan, nonce, now }, makeTransport) {
  const version = programVersion();
  const userAgent = activeUserAgent(readJson(ctx, IDENTIFIER_RECORD, null), version);          // inactive today: refuses here
  validatePlan(plan);
  checkApproval(ctx, plan, nonce, now);                                                        // refuses without spending it
  const only = checkPlanAgainstConfiguration(ctx, plan, now);
  await consumeApproval(ctx, plan, nonce, now);                                                // spent before the first request
  const transport = makeTransport({ plan, userAgent, load: () => readJson(ctx, FETCH_STATE_FILE, emptyFetchState()), save: s => atomicWrite(ctx, FETCH_STATE_FILE, s), isPermitted: permittedNow(ctx) });
  const result = await refresh(ctx, { transport, now, only });
  const record = writeRunRecord(ctx, { at: new Date(now).toISOString(), plan, nonce, userAgent, result, stats: transport.stats() });
  return { record, sources: result.sources, superseded: !!result.superseded, retainedCount: Object.values(result.sources).reduce((n, r) => n + (r.stored || 0), 0) };
}

// The real entry. Exactly these options; any other key is refused, so a transport, a fetch function or a mode cannot be passed in.
export async function runApprovedRefresh(ctx, options = {}) {
  const keys = Object.keys(options);
  if (keys.some(k => !['plan', 'nonce', 'now'].includes(k))) throw new PlanRefused('unknown-option', keys.filter(k => !['plan', 'nonce', 'now'].includes(k)).join(', '));
  return execute(ctx, { plan: options.plan, nonce: options.nonce, now: options.now ?? Date.now() }, createProductionTransport);
}

// For tests of the run logic against local fictional servers. Not reachable from runApprovedRefresh, the command line, a file or the environment.
export const __executeWithTransportFactory = execute;
