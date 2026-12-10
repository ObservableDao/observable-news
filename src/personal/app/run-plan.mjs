// P5A: the run plan and its bound approval, in the pattern the Public verification run used. A plan lists EXACTLY the feed addresses a run may
// request, with its limits; its SHA-256 is what a person approves. A run is refused unless an approval for that exact hash exists in the
// Personal home, has not expired, belongs to this home, and has never been used (an approval is consumed once). Nothing here makes a request.
import { createHash, randomBytes } from 'node:crypto';
import { MAX_FEED_BYTES } from '../../ingest/xml.mjs';
import { atomicWrite, readJson, withLock } from './home.mjs';

export class PlanRefused extends Error { constructor(code, detail) { super(`run plan refused: ${code}${detail ? ` (${detail})` : ''}`); this.name = 'PlanRefused'; this.code = code; } }

export const APPROVALS_FILE = 'state/approvals.json';     // { approvals: { [nonce]: {...} }, used: { [nonce]: { planHash, usedAt } } }
const stable = v => Array.isArray(v) ? v.map(stable) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, stable(v[k])])) : v;
const KEYS = ['version', 'homeId', 'createdAt', 'expiresAt', 'sources', 'limits'];
const LIMIT_KEYS = ['maxBytes', 'timeoutMs', 'maxRedirects', 'maxRequests', 'defaultBackoffMinutes', 'globalMinSpacingMs', 'originBatchMinutes'];
const MAX_PLAN_DAYS = 7;

// The only form of feed address a plan may hold: HTTPS, a public-looking host name, the default port, no credentials, no fragment.
export function normaliseFeedUrl(s) {
  let u; try { u = new URL(s); } catch { throw new PlanRefused('bad-feed-address', String(s).slice(0, 80)); }
  if (u.protocol !== 'https:') throw new PlanRefused('feed-address-not-https', u.href);
  if (u.username || u.password) throw new PlanRefused('feed-address-has-credentials');
  if (u.port) throw new PlanRefused('feed-address-has-a-port', u.href);
  if (u.hash) throw new PlanRefused('feed-address-has-a-fragment', u.href);
  if (/^\d|^\[/.test(u.hostname) || !u.hostname.includes('.') || /\.(local|localhost|internal|invalid)$/.test(u.hostname)) throw new PlanRefused('feed-host-not-a-public-name', u.hostname);
  return u.href;
}

export function validatePlan(plan) {
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) throw new PlanRefused('not-an-object');
  for (const k of Object.keys(plan)) if (!KEYS.includes(k)) throw new PlanRefused('unknown-field', k);
  if (plan.version !== 1) throw new PlanRefused('bad-version');
  if (typeof plan.homeId !== 'string' || !/^[0-9a-f]{24}$/.test(plan.homeId)) throw new PlanRefused('bad-home-id');
  const c = Date.parse(plan.createdAt), e = Date.parse(plan.expiresAt);
  if (Number.isNaN(c) || Number.isNaN(e)) throw new PlanRefused('bad-dates');
  if (e <= c || e - c > MAX_PLAN_DAYS * 86_400_000) throw new PlanRefused('bad-expiry', `a plan lasts at most ${MAX_PLAN_DAYS} days`);
  if (!Array.isArray(plan.sources) || plan.sources.length < 1 || plan.sources.length > 20) throw new PlanRefused('bad-source-list', '1 to 20 sources');
  const urls = new Set(), ids = new Set();
  for (const s of plan.sources) {
    if (!s || typeof s !== 'object') throw new PlanRefused('bad-source');
    for (const k of Object.keys(s)) if (!['sourceId', 'feedUrl', 'minIntervalMinutes'].includes(k)) throw new PlanRefused('unknown-source-field', k);
    if (typeof s.sourceId !== 'string' || !/^[a-z0-9][a-z0-9-]{1,60}$/.test(s.sourceId)) throw new PlanRefused('bad-source-id');
    if (ids.has(s.sourceId)) throw new PlanRefused('duplicate-source', s.sourceId); ids.add(s.sourceId);
    const href = normaliseFeedUrl(s.feedUrl);
    if (href !== s.feedUrl) throw new PlanRefused('feed-address-not-in-normal-form', `${s.feedUrl} → ${href}`);
    if (urls.has(href)) throw new PlanRefused('duplicate-feed-address', href); urls.add(href);
    if (!Number.isInteger(s.minIntervalMinutes) || s.minIntervalMinutes < 1 || s.minIntervalMinutes > 10_080) throw new PlanRefused('bad-interval', `${s.sourceId}: whole minutes, 1 to 10080 (a project policy the plan must state; none is assumed)`);
  }
  const L = plan.limits;
  if (!L || typeof L !== 'object') throw new PlanRefused('no-limits');
  for (const k of Object.keys(L)) if (!LIMIT_KEYS.includes(k)) throw new PlanRefused('unknown-limit', k);
  const within = (k, lo, hi) => { if (!Number.isInteger(L[k]) || L[k] < lo || L[k] > hi) throw new PlanRefused('bad-limit', `${k} must be a whole number from ${lo} to ${hi}`); };
  within('maxBytes', 1024, MAX_FEED_BYTES); within('timeoutMs', 1000, 60_000); within('maxRedirects', 0, 3); if (L.maxRedirects !== 0) throw new PlanRefused('redirects-not-supported', 'the initial real-run design follows no feed redirect: a redirect is reported for manual review (maxRedirects must be 0)'); within('maxRequests', 1, 100); within('defaultBackoffMinutes', 1, 1440); within('globalMinSpacingMs', 0, 60_000); within('originBatchMinutes', 1, 10_080);
  // Every feed needs at most one robots.txt request per origin, so the budget must at least cover the plan itself.
  const origins = new Set([...urls].map(u => new URL(u).origin));
  if (L.maxRequests < urls.size + origins.size) throw new PlanRefused('request-budget-too-small', `needs at least ${urls.size + origins.size}`);
  return plan;
}

export const planHash = plan => createHash('sha256').update(JSON.stringify(stable(plan))).digest('hex');
export const expectedRequests = plan => { const urls = plan.sources.map(s => s.feedUrl); return { feeds: urls.length, robots: new Set(urls.map(u => new URL(u).origin)).size }; };

// What the person reads before approving: every host and address, the intervals and the request count, and the hash they confirm.
export function describePlan(plan) {
  const n = expectedRequests(plan), lines = [`Run plan ${planHash(plan)}`, `Home ${plan.homeId}; valid ${plan.createdAt} to ${plan.expiresAt}`, `Requests at most ${plan.limits.maxRequests} (expected ${n.feeds} feed(s) and ${n.robots} robots.txt)`];
  for (const s of plan.sources) lines.push(`  ${s.sourceId}: ${s.feedUrl}  (no more often than every ${s.minIntervalMinutes} min)`);
  lines.push(`Limits: ${plan.limits.maxBytes} bytes, ${plan.limits.timeoutMs} ms, ${plan.limits.maxRedirects} redirect(s), ${plan.limits.globalMinSpacingMs} ms between requests, ${plan.limits.defaultBackoffMinutes} min back-off without Retry-After`);
  return lines.join('\n');
}

// ---- approvals (kept in the Personal home; one use only) ----
const loadAll = ctx => readJson(ctx, APPROVALS_FILE, { approvals: {}, used: {} });

// Record an approval for an exact plan. `typedHash` is what the person typed after reading describePlan: it must equal the plan's hash.
export function recordApproval(ctx, plan, { typedHash, now = Date.now(), validForMinutes = 60 } = {}) {
  validatePlan(plan);
  const hash = planHash(plan);
  if (typedHash !== hash) throw new PlanRefused('typed-hash-does-not-match');
  if (plan.homeId !== ctx.homeId) throw new PlanRefused('plan-is-for-another-home');
  if (!Number.isInteger(validForMinutes) || validForMinutes < 1 || validForMinutes > 24 * 60) throw new PlanRefused('bad-approval-lifetime');
  const all = loadAll(ctx), nonce = randomBytes(12).toString('hex');
  all.approvals[nonce] = { planHash: hash, homeId: ctx.homeId, approvedAt: new Date(now).toISOString(), expiresAt: new Date(Math.min(now + validForMinutes * 60_000, Date.parse(plan.expiresAt))).toISOString() };
  atomicWrite(ctx, APPROVALS_FILE, all);
  return nonce;
}

// Check, without consuming. Fails closed with a reason.
export function checkApproval(ctx, plan, nonce, now = Date.now()) {
  validatePlan(plan);
  const hash = planHash(plan), all = loadAll(ctx), a = all.approvals[nonce];
  if (plan.homeId !== ctx.homeId) throw new PlanRefused('plan-is-for-another-home');
  if (!a) throw new PlanRefused('no-such-approval');
  if (a.planHash !== hash) throw new PlanRefused('approval-is-for-a-different-plan');
  if (a.homeId !== ctx.homeId) throw new PlanRefused('approval-is-for-another-home');
  if (all.used[nonce]) throw new PlanRefused('approval-already-used');
  if (now < Date.parse(a.approvedAt)) throw new PlanRefused('approval-from-the-future');
  if (now >= Date.parse(a.expiresAt)) throw new PlanRefused('approval-expired');
  if (now >= Date.parse(plan.expiresAt)) throw new PlanRefused('plan-expired');
  if (now < Date.parse(plan.createdAt)) throw new PlanRefused('plan-not-yet-valid');
  return { planHash: hash, nonce };
}

// When an approval stops being valid (the earlier of its own lifetime and the plan's expiry), for checks made DURING a run. Null if there is none.
export function approvalExpiry(ctx, nonce) { const a = loadAll(ctx).approvals[nonce]; return a && Number.isFinite(Date.parse(a.expiresAt)) ? Date.parse(a.expiresAt) : null; }

// Check and consume in one step under the home's lock, so two runs racing on one approval cannot both pass.
export function consumeApproval(ctx, plan, nonce, now = Date.now()) {
  return withLock(ctx, 'approval', async () => {
    const r = checkApproval(ctx, plan, nonce, now);
    const all = loadAll(ctx); all.used[nonce] = { planHash: r.planHash, usedAt: new Date(now).toISOString() };
    atomicWrite(ctx, APPROVALS_FILE, all);
    return r;
  });
}

// The same single-use ledger (APPROVALS_FILE, `used`, under the home's 'approval' lock) for a separately reviewed approval that is not a run plan,
// such as the EASA structure-only inspection. The approval is spent BEFORE the first request, whatever output folder is used, and can never be used
// again in this home. `kind` names the tool, so an inspection id can never collide with a run nonce.
const NAMED = /^[a-z][a-z0-9-]{2,40}:[a-z0-9][a-z0-9-]{5,63}$/;
export function namedApprovalUsed(ctx, kind, id) { const k = `${kind}:${id}`; return NAMED.test(k) && !!loadAll(ctx).used[k]; }
export function consumeNamedApproval(ctx, { kind, id, planHash: hash, now = Date.now() }) {
  const k = `${kind}:${id}`; if (!NAMED.test(k)) throw new PlanRefused('bad-approval-id');
  return withLock(ctx, 'approval', async () => {
    const all = loadAll(ctx);
    if (all.used[k]) throw new PlanRefused('approval-already-used');
    all.used[k] = { planHash: hash, usedAt: new Date(now).toISOString() };
    atomicWrite(ctx, APPROVALS_FILE, all);
    return k;
  });
}
