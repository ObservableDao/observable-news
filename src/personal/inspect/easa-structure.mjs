// Structure-only inspection of the two EASA newsroom feeds, for Observable Personal (plan: docs/sources/PERSONAL-EASA-STRUCTURE-INSPECTION-PLAN.md).
// It answers one question: does an EASA feed item carry a machine-readable organisation or rights field at all, and where? It records element names,
// attribute names and counts only; no value of any kind is read into the report (VALUE_SELECTION is null, as in the reviewed Public tool).
//
// The plan is FIXED in this file and pinned by its hash (a test pins the hash). Nothing can add, change or reorder a request: three requests at most
// (robots.txt, then the two archived feed destinations), one run, at least two seconds apart, no retries, no redirect followed, bounded sizes and
// times, the safe XML reader, response bodies in memory only. A run needs ALL of: an active operator identifier (the existing Personal safeguard), an
// exact approval for this plan hash and these three addresses that is in date (at most three days) and not retired, and a new, empty output folder.
// The absence of a restriction field in a feed is NOT evidence that the articles are unrestricted; the report says so.
//
// Home binding: an approval names the Personal home it is for (`homeId`); any other home is refused, so the same approval cannot be spent once per home.
// Single use: the approval is spent in the Personal home's approval ledger (run-plan.mjs, consumeNamedApproval) before the first request, whatever
// output folder is used. Before EVERY request, after any spacing wait, the approval's validity and the identifier are checked again.
// Identification (decided 9 December 2026, 21:43): EASA's archived pages state no identification or contact requirement, so the reviewed requirement
// is product-only. It is fixed here, outside the hashed plan, and is not taken from any option.
//
// Nothing in this repository runs it against EASA: the approval file holds no approval, and no identifier is active.
import { objectSha256 } from '../../bundle/signature.mjs';
import { robotsAllows } from '../../ingest/fetcher.mjs';
import { inspectStructure, validateReport } from '../../sources/feed-structure.mjs';
import { userAgentFor, PRODUCT_TOKEN } from '../app/operator-id.mjs';

export const TOOL = 'inspect-feed-structure-personal/1';
export const HOST = 'www.easa.europa.eu';
export const PLAN = Object.freeze({
  tool: TOOL, schema: 'feed-structure-report/1', valueSelection: null, redirects: 'none',
  limits: Object.freeze({ maxRequests: 3, minSpacingMs: 2000, timeoutMs: 20000, robotsMaxBytes: 65536, feedMaxBytes: 2097152, retries: 0, runs: 1 }),
  requests: Object.freeze([
    Object.freeze({ seq: 1, kind: 'robots', id: 'easa-robots', url: 'https://www.easa.europa.eu/robots.txt' }),
    Object.freeze({ seq: 2, kind: 'feed', id: 'easa-news', url: 'https://www.easa.europa.eu/newsroom-and-events/news/feed.xml' }),
    Object.freeze({ seq: 3, kind: 'feed', id: 'easa-press-releases', url: 'https://www.easa.europa.eu/newsroom-and-events/press-releases/feed.xml' }),
  ]),
});
export const PLAN_HASH = 'e23713ebe25de57b0daa2c6d6ea478d23c023a6175baa768a7a4fefab171a91c';
export const URLS = PLAN.requests.map(r => r.url);
export const IDENTIFICATION = Object.freeze({ requirement: 'product-only', basis: 'EASA copyright and RSS pages (archived 8 December 2026) state no user-agent or contact requirement; decided by Dream on 9 December 2026', reviewedAt: '2026-12-09' });
export const APPROVAL_KIND = 'easa-structure';

export class InspectionRefused extends Error { constructor(reasons) { super(`refused: ${reasons.join('; ')}`); this.name = 'InspectionRefused'; this.reasons = reasons; } }

// The plan in this file must still be the reviewed plan. Checked before anything else.
export function checkPlan() { const h = objectSha256(PLAN); if (h !== PLAN_HASH) throw new InspectionRefused([`the plan in this file no longer has the reviewed hash (${h})`]); return h; }

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const dayMs = d => Date.parse(`${d}T00:00:00Z`);
const validDay = d => typeof d === 'string' && DATE.test(d) && new Date(dayMs(d)).toISOString().slice(0, 10) === d;
// The approval file: { approval: null | {...}, retired: [{ id }] }. An approval names this tool, the plan hash and the three exact addresses in order.
export function loadApproval(raw) {
  const errors = [], a = raw && typeof raw === 'object' ? raw.approval : null;
  if (a == null) return { approval: null, errors };
  if (Array.isArray(raw.retired) && raw.retired.some(x => x && x.id === a.id)) return { approval: null, errors: [`approval ${a.id} has been retired; a new inspection needs a new approval id`] };
  if (!/^[a-z0-9][a-z0-9-]{5,63}$/.test(a.id || '')) errors.push('approval.id must be a run id');
  if (!a.by || typeof a.by !== 'string') errors.push('approval.by is required');
  if (a.tool !== TOOL) errors.push(`approval.tool must be ${TOOL}`);
  for (const k of ['at', 'validFrom', 'validUntil']) if (!validDay(a[k])) errors.push(`approval.${k} must be a real YYYY-MM-DD date`);
  if (validDay(a.validFrom) && validDay(a.validUntil) && (a.validUntil < a.validFrom || (dayMs(a.validUntil) - dayMs(a.validFrom)) / 86_400_000 + 1 > 3)) errors.push('an inspection approval lasts at most 3 days');
  if (a.planHash !== PLAN_HASH) errors.push('approval.planHash is not the reviewed plan hash');
  if (!/^[0-9a-f]{24}$/.test(a.homeId || '')) errors.push('approval.homeId must name the Personal home the inspection is approved for');
  if (!Array.isArray(a.urls) || a.urls.length !== URLS.length || a.urls.some((u, i) => u !== URLS[i])) errors.push('approval.urls must be exactly the three planned addresses, in order');
  return { approval: errors.length ? null : a, errors };
}

// Everything that must be true before the first request. Returns reasons; empty means it may start.
export function preflight({ approval, approvalErrors = [], identifierRecord, version, now, used = false, homeId = null, origin = null }) {
  const why = [...approvalErrors];
  if (approval && approval.homeId !== homeId) why.push('the approval is for another Personal home');
  why.push(...originRestrictions(origin, now));
  try { checkPlan(); } catch (e) { why.push(...e.reasons); }
  if (!approval) why.push('no approval is recorded');
  else {
    const today = now.toISOString().slice(0, 10);
    if (today < approval.validFrom) why.push(`the approval is not valid until ${approval.validFrom}`);
    if (today > approval.validUntil) why.push(`the approval expired on ${approval.validUntil}`);
  }
  try { userAgentFor(identifierRecord, version, IDENTIFICATION.requirement); } catch (e) { why.push(`the operator identifier is not active (${e.code || 'inactive'}${e.detail ? `: ${e.detail}` : ''})`); }
  if (approval && used) why.push(`approval ${approval.id} has already been used`);
  return why;
}

// One request: no redirect followed (a 3xx is the result), a time limit, a size limit. The body stays in memory and is returned to the caller only.
async function one(fetchImpl, url, { userAgent, accept, timeoutMs, maxBytes }) {
  if (new URL(url).host !== HOST) return { stop: 'host-not-easa' };
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { headers: { 'User-Agent': userAgent, Accept: accept }, signal: ctl.signal });
    if (res.status >= 300 && res.status < 400) { ctl.abort(); return { status: res.status, stop: 'redirect' }; }   // the unread body is ended, and its connection closed
    const chunks = []; let size = 0;
    if (res.body) for await (const c of res.body) { size += c.length; if (size > maxBytes) { ctl.abort(); return { status: res.status, stop: 'over-size-limit' }; } chunks.push(Buffer.from(c)); }
    return { status: res.status, body: Buffer.concat(chunks) };
  } catch (e) {
    return { stop: e && e.name === 'AbortError' ? 'timeout' : e && e.code === 'EUNSAFEDEST' ? 'unsafe-destination' : 'network-error' };
  } finally { clearTimeout(timer); }
}

// The home's existing restrictions on the EASA origin (fetch-state.json): a suspension or review, or a back-off still running, stops the inspection
// before its first request and before every later one. The inspection never clears or shortens them.
export function originRestrictions(origin, now) {
  if (!origin) return [];
  const t = now instanceof Date ? now.getTime() : now, why = [];
  if (origin.review) why.push(`the EASA origin is suspended or held for review (${origin.review.code})`);
  if (origin.blockedUntil && t < origin.blockedUntil) why.push(`the EASA origin is in back-off until ${new Date(origin.blockedUntil).toISOString()}`);
  return why;
}

// The run. `fetchImpl` is the guarded transport in production (scripts/inspect-easa-structure-personal.mjs) and a local fictional responder in tests.
// Returns the closed-shape report; any stop condition ends the run at once with no further request, and stopping early is a valid result.
// `consume` spends the approval (it must throw if it was already spent) and is called once, before the first request. `readIdentifier` reads the
// CURRENT identifier record, so a record withdrawn during the run stops it.
export async function runInspection({ approval, identifierRecord, readIdentifier = () => identifierRecord, readOrigin = () => null, homeId = null, consume, version, fetchImpl, now = () => new Date(), sleep = ms => new Promise(r => setTimeout(r, ms)), clock = () => Date.now() }) {
  const why = preflight({ approval, identifierRecord, version, now: now(), homeId, origin: readOrigin() });
  if (why.length) throw new InspectionRefused(why);
  if (typeof consume !== 'function') throw new InspectionRefused(['no single-use ledger was given']);
  const userAgent = userAgentFor(identifierRecord, version, IDENTIFICATION.requirement), L = PLAN.limits;
  try { await consume(); } catch (e) { throw new InspectionRefused([`the approval could not be spent (${e.code || 'refused'})`]); }
  // Checked immediately before each request, after any wait.
  const stillValid = () => {
    const today = now().toISOString().slice(0, 10);
    if (today > approval.validUntil) return 'approval-expired';
    if (today < approval.validFrom) return 'approval-not-yet-valid';
    let ua; try { ua = userAgentFor(readIdentifier(), version, IDENTIFICATION.requirement); } catch { return 'identifier-inactive'; }
    if (ua !== userAgent) return 'identifier-changed';
    const o = readOrigin(); if (o && o.review) return 'origin-suspended'; if (o && o.blockedUntil && now().getTime() < o.blockedUntil) return 'origin-in-back-off';
    return null;
  };
  const out = { tool: TOOL, schema: PLAN.schema, planHash: PLAN_HASH, approvalId: approval.id, checkedAt: now().toISOString().slice(0, 10), requestsMade: 0, robots: null, feeds: [], stopped: null,
    notice: 'Structure only: element names, attribute names and counts. No value was read into this record. A feed without a restriction field is not evidence that its articles are unrestricted. It changes no permission; a person reviews it.' };
  let last = null;
  const wait = async () => { if (last !== null) { const gap = L.minSpacingMs - (clock() - last); if (gap > 0) await sleep(gap); } };
  const stop = (seq, code) => { out.stopped = { seq, code }; return out; };
  for (const r of PLAN.requests) {
    if (out.requestsMade >= L.maxRequests) return stop(r.seq, 'request-limit');
    await wait();
    const invalid = stillValid(); if (invalid) return stop(r.seq, invalid);
    last = clock(); out.requestsMade++;
    const isRobots = r.kind === 'robots';
    const res = await one(fetchImpl, r.url, { userAgent, accept: isRobots ? 'text/plain' : 'application/rss+xml, application/xml;q=0.9, text/xml;q=0.8', timeoutMs: L.timeoutMs, maxBytes: isRobots ? L.robotsMaxBytes : L.feedMaxBytes });
    const status = typeof res.status === 'number' ? res.status : null;
    if (isRobots) {
      out.robots = { httpStatus: status };
      if (res.stop) return stop(r.seq, `robots-${res.stop}`);
      if (status !== 200) return stop(r.seq, status >= 500 ? 'robots-server-error' : 'robots-not-200');
      const txt = res.body.toString('utf8'), feeds = PLAN.requests.filter(x => x.kind === 'feed');
      const allowed = Object.fromEntries(feeds.map(f => [f.id, robotsAllows(txt, PRODUCT_TOKEN, new URL(f.url).pathname)]));
      out.robots.allows = allowed;
      if (Object.values(allowed).some(v => !v)) return stop(r.seq, 'robots-disallows-a-feed');
      continue;
    }
    const f = { id: r.id, httpStatus: status };
    out.feeds.push(f);
    if (res.stop) { f.outcome = 'not-inspected'; return stop(r.seq, res.stop); }
    if (status !== 200) { f.outcome = 'not-inspected'; return stop(r.seq, 'not-200'); }
    let report;
    try { report = inspectStructure(res.body); } catch (e) { f.outcome = 'not-inspected'; return stop(r.seq, e && e.code === 'dtd-not-allowed' ? 'dtd' : 'not-well-formed'); }
    withLocalCandidates(report);
    const errs = validateReport(report);
    if (errs.length) { f.outcome = 'report-rejected'; return stop(r.seq, 'report-rejected'); }
    f.outcome = 'inspected'; f.report = report;
  }
  return out;
}

// The reviewed inspector matches candidate carriers by their full element name, so a namespaced carrier such as `dc:creator` (usual in RSS) is
// listed in the paths but reported as absent in the summary. Here the summary is recomputed from the same per-entry paths by LOCAL name, so
// `dc:creator` counts as `creator`. Still names and counts only.
const CANDIDATES = ['author', 'category', 'contributor', 'source', 'creator', 'publisher'];
export function withLocalCandidates(report) {
  const localName = p => p.split('/').pop().split(':').pop();
  const c = {};
  for (const name of CANDIDATES) {
    const hits = report.entryChildPaths.filter(e => localName(e.path) === name);
    c[name] = hits.length ? { present: true, paths: hits.map(e => ({ path: e.path, entriesWith: e.entriesWith, entriesWithMoreThanOne: e.entriesWithMoreThanOne, maxPerEntry: e.maxPerEntry })).sort((a, b) => a.path.localeCompare(b.path)) } : { present: false };
  }
  report.candidateOrganisationFields = c;
  report.candidatesWithMultipleValuesInAnEntry = Object.entries(c).filter(([, v]) => v.present && v.paths.some(x => x.entriesWithMoreThanOne > 0)).map(([k]) => k).sort();
  return report;
}

// The closed shape of the result file: only these keys, and each feed report passes the reviewed Public validator.
export function validateResult(r) {
  const errs = [], keys = (o, allowed, where) => { for (const k of Object.keys(o || {})) if (!allowed.includes(k)) errs.push(`unexpected ${where}.${k}`); };
  keys(r, ['tool', 'schema', 'planHash', 'approvalId', 'checkedAt', 'requestsMade', 'robots', 'feeds', 'stopped', 'notice'], 'result');
  if (r.robots) { keys(r.robots, ['httpStatus', 'allows'], 'robots'); keys(r.robots.allows, PLAN.requests.filter(x => x.kind === 'feed').map(x => x.id), 'robots.allows'); }
  for (const f of r.feeds || []) { keys(f, ['id', 'httpStatus', 'outcome', 'report'], 'feed'); if (!PLAN.requests.some(x => x.id === f.id && x.kind === 'feed')) errs.push(`unknown feed ${f.id}`); if (f.report) errs.push(...validateReport(f.report)); }
  if (r.stopped) keys(r.stopped, ['seq', 'code'], 'stopped');
  if (!Number.isInteger(r.requestsMade) || r.requestsMade < 0 || r.requestsMade > PLAN.limits.maxRequests) errs.push('requestsMade out of range');
  return errs;
}
