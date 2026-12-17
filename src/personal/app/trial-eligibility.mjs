// Standing approvals, PR 1: durable trial eligibility (D3). A source is first eligible for a standing approval only after a successful single-use
// trial covering its exact feed address. The trial's files already prove it, but one of them, state/trial-plan.json, is replaced whenever a new plan
// is prepared. So eligibility is verified ONCE from the trial's own files and then kept in a small content-free record that no later plan can change:
//
//   state/trial-eligibility.json   { kind, version, homeId, entries: [ { sourceId, feedUrl, robotsUrl, runRecord, runAt, runRecordSha256, planHash,
//                                   approval, approvalUsedAt, userAgent, applicationVersion, outcome: 'ok', recordedAt } ] }
//   state/trial-plans/<hash>.json  a copy of each trial plan, written when the plan is prepared (and, for an earlier trial, when its eligibility is
//                                   recorded), never overwritten
//
// The record is a REFERENCE to the trial evidence: it copies no permission, no scope and no publisher content, and it never touches the trial ledger
// (state/approvals.json), the plan file or the run records, which are preserved as they are. Every later use re-verifies the parts that cannot change:
// the run record still exists with the same SHA-256, the trial ledger still holds the consumed approval for the same plan hash, and the kept plan copy
// still has that hash and names the exact feed address. Anything missing, malformed, ambiguous or for another home fails closed.
//
// findTrialEvidence and verifyEligibility only read. recordEligibility writes the eligibility record (and the plan copy if absent) and nothing else.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathIn, atomicWrite, withLock } from './home.mjs';
import { validatePlan, planHash, normaliseFeedUrl, APPROVALS_FILE } from './run-plan.mjs';
import { PRODUCT_TOKEN } from './operator-id.mjs';

export const ELIGIBILITY_FILE = 'state/trial-eligibility.json';
export const PLAN_HISTORY_DIR = 'state/trial-plans';
export const TRIAL_PLAN_FILE = 'state/trial-plan.json';   // the same path as cli-real.mjs PLAN_FILE (kept here so this module need not import the command line)
const RUNS_DIR = 'state/runs';
const KIND = 'observable-personal-trial-eligibility';
const ENTRY_KEYS = ['sourceId', 'feedUrl', 'robotsUrl', 'runRecord', 'runAt', 'runRecordSha256', 'planHash', 'approval', 'approvalUsedAt', 'userAgent', 'applicationVersion', 'outcome', 'recordedAt'];
const HEX64 = /^[0-9a-f]{64}$/, NONCE = /^[0-9a-f]{24}$/, RUNFILE = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.json$/;

export class EligibilityRefused extends Error { constructor(code, detail) { super(`trial eligibility refused: ${code}${detail ? ` (${detail})` : ''}`); this.name = 'EligibilityRefused'; this.code = code; } }

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const sha256 = buf => createHash('sha256').update(buf).digest('hex');
const iso = s => typeof s === 'string' && !Number.isNaN(Date.parse(s)) && new Date(Date.parse(s)).toISOString() === s;
// Strict reads: absent is null, anything present that does not parse throws (never mistaken for absent).
function readStrict(ctx, r) {
  const f = ctx.resolveRead(pathIn(ctx, r));
  if (!existsSync(f)) return { absent: true };
  const buf = readFileSync(f);
  try { return { absent: false, value: JSON.parse(buf.toString('utf8')), sha256: sha256(buf) }; } catch { return { absent: false, unreadable: true, sha256: sha256(buf) }; }
}
export const robotsOf = feedUrl => `${new URL(feedUrl).origin}/robots.txt`;

// A kept plan copy, or the current plan file, whose recomputed hash is `hash`. Returns the plan or null.
function planFor(ctx, hash) {
  const tries = [readStrict(ctx, `${PLAN_HISTORY_DIR}/${hash}.json`), readStrict(ctx, TRIAL_PLAN_FILE)];
  for (const t of tries) {
    if (t.absent || t.unreadable || !isObj(t.value) || !isObj(t.value.plan)) continue;
    try { validatePlan(t.value.plan); } catch { continue; }
    if (planHash(t.value.plan) === hash) return t.value.plan;
  }
  return null;
}

// Every successful trial run of `sourceId` at `feedUrl` in this home that the trial's own files verify, most recent first, and why any other
// run that mentions the source does not verify. Reads only.
export function findTrialEvidence(ctx, sourceId, feedUrl) {
  const found = [], problems = [];
  const dir = ctx.resolveRead(pathIn(ctx, RUNS_DIR));
  const names = existsSync(dir) ? readdirSync(dir).filter(n => RUNFILE.test(n)).sort() : [];
  const ledger = readStrict(ctx, APPROVALS_FILE);
  const L = !ledger.absent && !ledger.unreadable && isObj(ledger.value) ? ledger.value : null;
  for (const name of names) {
    const r = readStrict(ctx, `${RUNS_DIR}/${name}`);
    if (r.unreadable || !isObj(r.value)) { problems.push({ runRecord: name, reason: 'run-record-unreadable' }); continue; }
    const rec = r.value, src = isObj(rec.sources) ? rec.sources[sourceId] : null;
    if (!src) continue;
    const fail = reason => problems.push({ runRecord: name, reason });
    // Only a single-use trial's record counts (before PR 2 trial records carried no kind). A standing Refresh's record is never trial evidence:
    // its file name differs, and its kind says so.
    if (rec.kind !== undefined && rec.kind !== 'trial') { fail('not-a-single-use-trial-record'); continue; }
    if (src.status !== 'ok') { fail(`source-outcome-${String(src.status).slice(0, 20)}`); continue; }
    if (!HEX64.test(rec.planHash || '') || !NONCE.test(rec.approval || '') || !iso(rec.at)) { fail('run-record-incomplete'); continue; }
    if (typeof rec.userAgent !== 'string' || !rec.userAgent.startsWith(`${PRODUCT_TOKEN}/`)) { fail('run-record-has-no-observable-identifier'); continue; }
    const plan = planFor(ctx, rec.planHash);
    if (!plan) { fail('trial-plan-not-available (overwritten or never kept)'); continue; }
    if (plan.homeId !== ctx.homeId) { fail('trial-plan-is-for-another-home'); continue; }
    const p = plan.sources.find(s => s.sourceId === sourceId);
    if (!p) { fail('trial-plan-does-not-name-the-source'); continue; }
    if (p.feedUrl !== feedUrl) { fail('trial-plan-feed-address-is-not-the-current-one'); continue; }
    if (!L || !isObj(L.approvals) || !isObj(L.used)) { fail('trial-ledger-unavailable'); continue; }
    const a = L.approvals[rec.approval], u = L.used[rec.approval];
    if (!isObj(a) || a.planHash !== rec.planHash || a.homeId !== ctx.homeId) { fail('trial-approval-not-recorded-for-this-plan'); continue; }
    if (!isObj(u) || u.planHash !== rec.planHash || !iso(u.usedAt)) { fail('trial-approval-not-consumed-for-this-plan'); continue; }
    found.push({ sourceId, feedUrl, robotsUrl: robotsOf(feedUrl), runRecord: name, runAt: rec.at, runRecordSha256: r.sha256, planHash: rec.planHash, approval: rec.approval, approvalUsedAt: u.usedAt,
      userAgent: rec.userAgent, applicationVersion: typeof rec.applicationVersion === 'string' ? rec.applicationVersion : null, outcome: 'ok', plan });
  }
  found.sort((x, y) => (x.runAt < y.runAt ? 1 : x.runAt > y.runAt ? -1 : 0));
  return { found, problems };
}

// ---- the eligibility record ----
function validateEligibility(ctx, v) {
  const bad = d => { throw new EligibilityRefused('eligibility-record-invalid', d); };
  if (!isObj(v)) bad('not an object');
  for (const k of Object.keys(v)) if (!['kind', 'version', 'homeId', 'entries'].includes(k)) bad(`unknown field ${k}`);
  if (v.kind !== KIND || v.version !== 1) bad('kind or version');
  if (v.homeId !== ctx.homeId) throw new EligibilityRefused('eligibility-record-is-for-another-home');
  if (!Array.isArray(v.entries)) bad('entries');
  const seen = new Set();
  for (const e of v.entries) {
    if (!isObj(e)) bad('entry');
    for (const k of Object.keys(e)) if (!ENTRY_KEYS.includes(k)) bad(`unknown entry field ${k}`);
    for (const k of ENTRY_KEYS) if (!(k in e)) bad(`entry field ${k} missing`);
    if (!/^[a-z0-9][a-z0-9-]{1,62}$/.test(e.sourceId) || !HEX64.test(e.planHash) || !HEX64.test(e.runRecordSha256) || !NONCE.test(e.approval) || !RUNFILE.test(e.runRecord) || e.outcome !== 'ok') bad(`entry ${e.sourceId}`);
    let href; try { href = normaliseFeedUrl(e.feedUrl); } catch { bad(`entry ${e.sourceId} feed address`); }
    if (href !== e.feedUrl || e.robotsUrl !== robotsOf(e.feedUrl)) bad(`entry ${e.sourceId} endpoints`);
    for (const k of ['runAt', 'approvalUsedAt', 'recordedAt']) if (!iso(e[k])) bad(`entry ${e.sourceId} ${k}`);
    const key = `${e.sourceId} ${e.feedUrl}`; if (seen.has(key)) throw new EligibilityRefused('eligibility-record-ambiguous', key); seen.add(key);
  }
  return v;
}
// The eligibility record: { absent: true } when there is none, the validated record otherwise; anything present but not understood throws.
export function readEligibility(ctx) {
  const r = readStrict(ctx, ELIGIBILITY_FILE);
  if (r.absent) return { absent: true, record: { kind: KIND, version: 1, homeId: ctx.homeId, entries: [] } };
  if (r.unreadable) throw new EligibilityRefused('eligibility-record-unreadable');
  return { absent: false, record: validateEligibility(ctx, r.value) };
}

// Re-verify a recorded entry against the parts of the trial evidence that cannot change. Returns the entry or throws. Reads only.
export function verifyEligibility(ctx, sourceId, feedUrl) {
  const { record } = readEligibility(ctx);
  const e = record.entries.find(x => x.sourceId === sourceId && x.feedUrl === feedUrl);
  if (!e) throw new EligibilityRefused('no-eligibility-record', `${sourceId} at ${feedUrl}: record a verified single-use trial first (eligibility --record)`);
  const run = readStrict(ctx, `${RUNS_DIR}/${e.runRecord}`);
  if (run.absent) throw new EligibilityRefused('eligibility-run-record-missing', e.runRecord);
  if (run.unreadable || run.sha256 !== e.runRecordSha256) throw new EligibilityRefused('eligibility-run-record-changed', e.runRecord);
  const src = isObj(run.value.sources) ? run.value.sources[sourceId] : null;
  if (!src || src.status !== 'ok' || run.value.planHash !== e.planHash || run.value.approval !== e.approval) throw new EligibilityRefused('eligibility-run-record-does-not-match', e.runRecord);
  const led = readStrict(ctx, APPROVALS_FILE), L = !led.absent && !led.unreadable && isObj(led.value) ? led.value : null;
  const a = L && isObj(L.approvals) ? L.approvals[e.approval] : null, u = L && isObj(L.used) ? L.used[e.approval] : null;
  if (!isObj(a) || a.planHash !== e.planHash || a.homeId !== ctx.homeId || !isObj(u) || u.planHash !== e.planHash) throw new EligibilityRefused('eligibility-trial-approval-not-consumed', e.approval);
  const kept = readStrict(ctx, `${PLAN_HISTORY_DIR}/${e.planHash}.json`);
  if (kept.absent || kept.unreadable || !isObj(kept.value) || !isObj(kept.value.plan)) throw new EligibilityRefused('eligibility-plan-copy-missing', e.planHash);
  let ok = false; try { validatePlan(kept.value.plan); ok = planHash(kept.value.plan) === e.planHash && kept.value.plan.homeId === ctx.homeId && kept.value.plan.sources.some(s => s.sourceId === sourceId && s.feedUrl === feedUrl); } catch { ok = false; }
  if (!ok) throw new EligibilityRefused('eligibility-plan-copy-does-not-match', e.planHash);
  return e;
}

// The pass-through lane's structure counts recorded by a verified trial (lane.mjs), or null. Read only.
export function trialLaneFacts(ctx, entry, sourceId) {
  const run = readStrict(ctx, `${RUNS_DIR}/${entry.runRecord}`);
  const src = !run.absent && !run.unreadable && isObj(run.value) && isObj(run.value.sources) ? run.value.sources[sourceId] : null;
  return isObj(src) && isObj(src.lane) ? src.lane : null;
}

// Keep a trial plan under its own hash. Never overwrites a different file at the same name; an identical copy is left alone.
export function keepPlanCopy(ctx, plan) {
  validatePlan(plan);
  const hash = planHash(plan), r = readStrict(ctx, `${PLAN_HISTORY_DIR}/${hash}.json`);
  if (!r.absent) {
    if (!r.unreadable && isObj(r.value) && isObj(r.value.plan) && planHash(r.value.plan) === hash) return hash;
    throw new EligibilityRefused('plan-copy-conflict', `${PLAN_HISTORY_DIR}/${hash}.json exists and is not this plan`);
  }
  atomicWrite(ctx, `${PLAN_HISTORY_DIR}/${hash}.json`, { plan });
  return hash;
}

// Before trial-plan.json is replaced, keep the plan it holds under its own hash. A successful trial from before PR 1 (such as the RUSI trial of
// 11 December 2026) may have no other copy of its plan, and its eligibility cannot be verified without one. Refuses, so the caller writes nothing,
// when the current file cannot be read or is not a valid plan (it is left for the owner to look at, never silently replaced), or when its copy
// cannot be kept (a conflicting copy, or a failed write). Returns the kept hash, or null when there is no current plan.
export function preserveCurrentPlan(ctx) {
  const r = readStrict(ctx, TRIAL_PLAN_FILE);
  if (r.absent) return null;
  if (r.unreadable || !isObj(r.value) || !isObj(r.value.plan)) throw new EligibilityRefused('current-trial-plan-unreadable', `${TRIAL_PLAN_FILE} cannot be read as a plan; move it aside after checking it, then prepare the new plan`);
  try { validatePlan(r.value.plan); } catch (e) { throw new EligibilityRefused('current-trial-plan-invalid', `${TRIAL_PLAN_FILE}: ${e.code || e.message}; move it aside after checking it, then prepare the new plan`); }
  try { return keepPlanCopy(ctx, r.value.plan); } catch (e) { if (e instanceof EligibilityRefused) throw e; throw new EligibilityRefused('plan-copy-not-kept', `the current plan could not be kept under ${PLAN_HISTORY_DIR}/ (${e.code || e.message}); nothing was replaced`); }
}

// Record eligibility for `sourceId` at its current feed address, from the most recent verified successful trial. Under the home's 'standing' lock.
// Idempotent: an entry already recorded for the same source and address is returned unchanged.
export function recordEligibility(ctx, sourceId, feedUrl, { now = Date.now() } = {}) {
  return withLock(ctx, 'standing', async () => {
    const { record } = readEligibility(ctx);
    const existing = record.entries.find(x => x.sourceId === sourceId && x.feedUrl === feedUrl);
    if (existing) return { entry: verifyEligibility(ctx, sourceId, feedUrl), created: false };
    const { found, problems } = findTrialEvidence(ctx, sourceId, feedUrl);
    if (!found.length) throw new EligibilityRefused('no-verified-trial', problems.length ? problems.map(p => `${p.runRecord}: ${p.reason}`).join('; ') : `no successful single-use trial of ${sourceId} at ${feedUrl} in this home`);
    const f = found[0];
    keepPlanCopy(ctx, f.plan);
    const entry = Object.fromEntries(ENTRY_KEYS.map(k => [k, k === 'recordedAt' ? new Date(now).toISOString() : f[k]]));
    const next = { kind: KIND, version: 1, homeId: ctx.homeId, entries: [...record.entries, entry] };
    validateEligibility(ctx, next);
    atomicWrite(ctx, ELIGIBILITY_FILE, next);
    return { entry: verifyEligibility(ctx, sourceId, feedUrl), created: true };
  });
}
