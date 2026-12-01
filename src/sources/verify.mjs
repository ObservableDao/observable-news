// Read-only feed and terms-page verification (design: docs/sources/FEED-VERIFICATION.md).
// This module PLANS, CHECKS APPROVAL and CLASSIFIES; scripts/verify-feeds.mjs runs it. What it enforces:
//  * the request plan is exact and visible BEFORE anything runs: every feed, page and robots.txt URL, in order, with a hash;
//  * a run needs a recorded approval bound to that exact plan (source ids, feed urls, page urls, robots.txt urls, the
//    plan hash, a short validity window, one run id). A changed URL, destination, list or config means the hash differs
//    and nothing is contacted;
//  * the register, the allow-list and the approval are validated first; any problem stops the run before a request;
//  * tier 1 (feeds): the source's fetch right must be confirmed and evidenced. Tier 3 is refused even if listed;
//  * tier 2 (terms and licence pages): fetched once for hashes only. A page counts only if it looks like the page we
//    expect (marker words, enough text, no login or challenge). Even then the result is "hash-only-check": it is not
//    licensing evidence and it never confirms, renews or changes a permission;
//  * redirects are not followed (including for robots.txt), no conditional requests, no crawling;
//  * only metadata leaves a response: status, counts, the newest dated item's calendar day, hashes. No title, link or text.
// A failed or incomplete check is never evidence of inactivity.
import { createHash } from 'node:crypto';
import { parseFeed, htmlToText } from '../ingest/feed.mjs';
import { rightEvidenced, rightState } from './eligibility.mjs';
import { COVERAGE_POLICY } from './coverage-policy.mjs';
import { objectSha256 } from '../bundle/signature.mjs';
import { validateRegister } from './register.mjs';
import { USER_AGENT } from '../ingest/fetcher.mjs';

export const TOOL = 'verify-feeds/2';
export const MAX_APPROVAL_DAYS = 7;
const DAY = 86_400_000;
const ymd = ms => new Date(ms).toISOString().slice(0, 10);
const dayMs = d => Date.parse(`${d}T00:00:00Z`);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const validDay = d => typeof d === 'string' && DATE.test(d) && ymd(dayMs(d)) === d;

// How a page's two hashes are made. The register's archived hashes were made the same way by scripts/bench-live.mjs:
// sha256 of the body bytes, and sha256 of htmlToText(body as UTF-8). The archive does not record a method id, so this is
// stated here and pinned by a test; a comparison is reported as incompatible when the archive cannot be matched.
export const HASH_METHOD = Object.freeze({ id: 'htmlToText-v1', raw: 'sha256 of the response body bytes', text: 'sha256 of htmlToText(body as UTF-8) from src/ingest/feed.mjs', archiveMadeBy: 'scripts/bench-live.mjs' });
export const MIN_PAGE_TEXT = 200;
const CHALLENGE = /just a moment|checking your browser|verify (?:that )?you are (?:a )?human|enable javascript and cookies|attention required|access denied|are you a robot|captcha|sign in to continue|log in to continue|please log ?in/i;

export class Refused extends Error { constructor(reasons) { super(`refusing to run: ${reasons.join('; ')}. Nothing was contacted.`); this.name = 'Refused'; this.reasons = reasons; } }

// ---- allow-list (what could be asked) -------------------------------------------------------------------------------
export function loadAllowList(raw) {
  const errors = [];
  const a = raw && typeof raw === 'object' ? raw : {};
  const sources = Array.isArray(a.sources) ? a.sources : [], pages = Array.isArray(a.pages) ? a.pages : [];
  if (!Array.isArray(a.sources) || sources.some(x => typeof x !== 'string' || !x)) errors.push('sources must be a list of source ids');
  if (new Set(sources).size !== sources.length) errors.push('duplicate source id');
  if (!Array.isArray(a.pages)) errors.push('pages must be a list');
  const seen = new Set();
  for (const p of pages) {
    if (!p || typeof p.id !== 'string' || typeof p.sourceId !== 'string') { errors.push('each page needs an id and a sourceId'); continue; }
    if (seen.has(p.id)) errors.push(`duplicate page id ${p.id}`); seen.add(p.id);
    let u; try { u = new URL(p.url); } catch { errors.push(`page ${p.id}: bad url`); continue; }
    if (u.protocol !== 'https:') errors.push(`page ${p.id}: https only`);
    if (!Array.isArray(p.expect) || !p.expect.length || p.expect.some(w => typeof w !== 'string' || w.trim().length < 4)) errors.push(`page ${p.id}: expect needs at least one marker phrase of 4 or more characters`);
  }
  if (errors.length) throw Object.assign(new Error(`invalid allow-list: ${errors.join('; ')}`), { errors });
  return { sources: new Set(sources), pages: new Map(pages.map(p => [p.id, { ...p, expect: p.expect.map(w => w.trim().toLowerCase()) }])), raw: a };
}

// ---- plan (what would be asked, exactly) ----------------------------------------------------------------------------
// Never makes a request. `requests` is the full ordered list including each origin's robots.txt, requested before the
// first request to that origin and once per origin.
export function planVerification({ register, allow, sourceIds = [], pageIds = [] }) {
  const refused = [], feeds = [], pages = [];
  if (!sourceIds.length && !pageIds.length) throw new Error('name at least one source id or page id: there is no "all" mode');
  const byId = new Map(register.sources.map(s => [s.id, s]));
  for (const id of [...new Set(sourceIds)]) {
    if (id === 'all' || id === '*') { refused.push({ kind: 'source', id, reason: 'there is no "all" mode' }); continue; }
    if (!allow.sources.has(id)) { refused.push({ kind: 'source', id, reason: 'not on the source allow-list' }); continue; }
    const s = byId.get(id);
    if (!s) { refused.push({ kind: 'source', id, reason: 'not in the register' }); continue; }
    if (!rightEvidenced(s, 'fetch')) { refused.push({ kind: 'source', id, reason: `tier 3 is not authorised: the fetch right is ${rightState(s, 'fetch')}${rightState(s, 'fetch') === 'confirmed' ? ' but not evidenced' : ''}, so its feed is not contacted` }); continue; }
    const url = (s.feeds || []).find(f => f && f.url)?.url;
    if (!url) { refused.push({ kind: 'source', id, reason: 'no registered feed url (discovery is not done here)' }); continue; }
    feeds.push({ id, url });
  }
  for (const id of [...new Set(pageIds)]) {
    const p = allow.pages.get(id);
    if (!p) { refused.push({ kind: 'page', id, reason: 'not on the page allow-list' }); continue; }
    const s = byId.get(p.sourceId);
    if (!s) { refused.push({ kind: 'page', id, reason: `its source ${p.sourceId} is not in the register` }); continue; }
    const a = s.evidence && s.evidence.termsArchive;
    pages.push({ id, sourceId: p.sourceId, url: p.url, expect: p.expect, archive: a && a.status === 'archived' ? { url: a.url || null, sha256: a.sha256 || null, textSha256: a.textSha256 || null, retrievedAt: a.retrievedAt || null } : null });
  }
  const requests = []; const origins = new Set();
  const add = (kind, id, url, accept) => {
    const o = new URL(url).origin;
    if (!origins.has(o)) { origins.add(o); requests.push({ seq: requests.length + 1, kind: 'robots', id: `robots:${o}`, url: `${o}/robots.txt`, accept: 'text/plain' }); }
    requests.push({ seq: requests.length + 1, kind, id, url, accept });
  };
  for (const f of feeds) add('feed', f.id, f.url, 'application/rss+xml, application/atom+xml, application/xml, text/xml');
  for (const p of pages) add('page', p.id, p.url, 'text/html');
  const policy = { tool: TOOL, userAgent: USER_AGENT, redirects: 'none', robots: 'verification: redirects not followed; only 404 and 410 mean no file; other 4xx and 5xx mean disallowed', conditionalRequests: false, order: 'sequential' };
  const sourceFacts = feeds.map(f => { const s = byId.get(f.id); return { id: f.id, ownerGroup: s.ownerGroup, fetchRight: rightState(s, 'fetch') }; });
  const planHash = objectSha256({ policy, requests: requests.map(({ seq, kind, id, url, accept }) => ({ seq, kind, id, url, accept })), sourceFacts, pages: pages.map(p => ({ id: p.id, sourceId: p.sourceId, url: p.url, expect: p.expect })) });
  return { feeds, pages, refused, requests, policy, planHash };
}

// ---- approval (what was agreed) --------------------------------------------------------------------------------------
// The approval file is { version: 1, approval: null | { id, by, at, validFrom, validUntil, planHash, sourceIds, feedUrls,
// pageUrls, robotsUrls } }. It is a separate file from the allow-list so that editing the proposal never edits the approval.
export function loadApproval(raw) {
  const errors = [];
  const a = raw && typeof raw === 'object' ? raw.approval : null;
  if (a == null) return { approval: null, errors };
  // A retired approval can never be approved again: its id is on the `retired` list of the same file.
  if (raw && Array.isArray(raw.retired) && raw.retired.some(x => x && x.id === a.id)) { errors.push(`approval ${a.id} has been retired and cannot be used again; a new run needs a new approval id`); return { approval: null, errors }; }
  const strs = k => Array.isArray(a[k]) && a[k].length && a[k].every(x => typeof x === 'string' && x);
  if (!/^[a-z0-9][a-z0-9-]{5,63}$/.test(a.id || '')) errors.push('approval.id must be a run id (lower-case letters, digits and hyphens, 6 to 64 characters)');
  if (!a.by || typeof a.by !== 'string') errors.push('approval.by is required');
  for (const k of ['at', 'validFrom', 'validUntil']) if (!validDay(a[k])) errors.push(`approval.${k} must be a real YYYY-MM-DD date`);
  if (validDay(a.validFrom) && validDay(a.validUntil)) {
    if (a.validUntil < a.validFrom) errors.push('approval.validUntil is before validFrom');
    else if ((dayMs(a.validUntil) - dayMs(a.validFrom)) / DAY + 1 > MAX_APPROVAL_DAYS) errors.push(`an approval may last at most ${MAX_APPROVAL_DAYS} days`);
  }
  if (!/^[0-9a-f]{64}$/.test(a.planHash || '')) errors.push('approval.planHash must be the 64-character plan hash');
  for (const k of ['sourceIds', 'feedUrls', 'robotsUrls']) if (!strs(k)) errors.push(`approval.${k} must list exact values`);
  if (!Array.isArray(a.pageUrls) || a.pageUrls.some(x => typeof x !== 'string' || !x)) errors.push('approval.pageUrls must be a list of exact urls');
  if (!Array.isArray(a.pageIds) || a.pageIds.some(x => typeof x !== 'string' || !x)) errors.push('approval.pageIds must be a list of page ids');
  return { approval: errors.length ? null : a, errors };
}

// The ids a run will plan from: exactly the approval's, never anything typed on the command line.
export const approvedSelection = approval => ({ sourceIds: approval.sourceIds, pageIds: approval.pageIds });

// Everything that must hold before the first request. Returns a list of reasons (empty means go). Pure: no network.
export function preflight({ register, allow, approval, plan, now }) {
  const why = [];
  const v = validateRegister(register);
  if (!v.ok) why.push(`the register is invalid (${(v.errors || []).slice(0, 3).join(', ')}${(v.errors || []).length > 3 ? ', ...' : ''})`);
  if (!approval) { why.push('no approval is recorded'); return why; }
  if (plan.refused.length) why.push(`the plan includes refused items (${plan.refused.map(r => `${r.id}: ${r.reason}`).join('; ')})`);
  const today = ymd(now.getTime());
  if (today < approval.validFrom) why.push(`the approval is not valid until ${approval.validFrom}`);
  if (today > approval.validUntil) why.push(`the approval expired on ${approval.validUntil}`);
  const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  const urls = kind => plan.requests.filter(r => r.kind === kind).map(r => r.url);
  if (!eq(plan.feeds.map(f => f.id), approval.sourceIds)) why.push('the source ids differ from the approved list');
  if (!eq(plan.pages.map(p => p.id), approval.pageIds)) why.push('the page ids differ from the approved list');
  if (!eq(urls('feed'), approval.feedUrls)) why.push('a feed url differs from the approved list');
  if (!eq(urls('page'), approval.pageUrls)) why.push('a terms or licence page url differs from the approved list');
  if (!eq(urls('robots'), approval.robotsUrls)) why.push('a robots.txt url differs from the approved list');
  if (plan.planHash !== approval.planHash) why.push('the request plan, the allow-list, or the evidence it depends on has changed since approval (plan hash differs)');
  return why;
}

// ---- classification ---------------------------------------------------------------------------------------------------
// One proposed `operational` record per feed. `r` is the fetcher's result.
export function classifyFeed(r, { checkedAt, windowDays = COVERAGE_POLICY.activityWindowDays }) {
  const rec = (status, note, extra = {}) => ({ status, checkedAt, ...extra, note: note.slice(0, 300) });
  const http = { status: r.status, ms: r.ms, contentType: r.contentType || null };
  if (r.status === 'blocked') return { proposed: rec('blocked', `refused before fetching: ${String(r.code).slice(0, 120)}`), http };
  if (r.status === 'error') return { proposed: rec('unreachable', `request failed: ${String(r.code)}`), http };
  const st = r.status;
  if (st === 401 || st === 403 || st === 429) return { proposed: rec('blocked', st === 429 ? 'the server answered 429 (rate limited); not retried' : `the server answered ${st}`), http };
  if (st === 404 || st === 410) return { proposed: rec('not-found', `the server answered ${st}`), http };
  if (st === 304) return { proposed: rec('unverifiable', 'a 304 reply is not evidence of a recent item, and no earlier evidence is held in this run'), http };
  if (typeof st === 'number' && st >= 300 && st < 400) {
    let to = ''; try { to = ` to ${new URL(r.location, r.finalUrl).origin}`; } catch { /* unparseable location */ }
    return { proposed: rec('moved', `redirected (${st})${to}; not followed`), http };
  }
  if (st !== 200) return { proposed: rec('unreachable', `the server answered ${st}`), http };
  let items;
  try { items = parseFeed(r.body).items; } catch (e) { return { proposed: rec('unverifiable', `the response did not parse as a feed (${e.code || 'parse-error'})`), http }; }
  const stamps = items.map(i => i.published ? Date.parse(i.published) : NaN).filter(Number.isFinite);
  http.itemCount = items.length; http.datedItemCount = stamps.length;
  if (!stamps.length) return { proposed: rec('unverifiable', `parsed ${items.length} items, none with a usable date`), http };
  const newest = ymd(Math.max(...stamps));
  if (newest > checkedAt) return { proposed: rec('unverifiable', `the newest item is dated ${newest}, after the check; the date is not reliable`), http };
  const age = Math.round((dayMs(checkedAt) - dayMs(newest)) / DAY);
  if (age <= windowDays) return { proposed: rec('active', `fetched and parsed; the newest dated item is ${age} days old${stamps.length < items.length ? ` (${items.length - stamps.length} of ${items.length} items have no usable date)` : ''}`, { newestItemAt: newest }), http };
  // Old on the dated items. Inactivity needs every item dated: an undated item could be newer than any dated one.
  if (stamps.length < items.length) return { proposed: rec('unverifiable', `${items.length - stamps.length} of ${items.length} items have no usable date; the newest dated item is ${age} days old, which does not establish inactivity`, { newestItemAt: newest }), http };
  return { proposed: rec('stale', `fetched and parsed; every item is dated and the newest is ${age} days old (window ${windowDays})`, { newestItemAt: newest }), http };
}

// Compare a fetched page with the register's archived copy using the same two hashes the archive used. Reports what can
// and cannot be compared; it never decides anything about a permission.
export function compareArchive({ sha256, textSha256, url }, archive) {
  const effect = 'none: a changed or unchanged hash does not confirm, renew, narrow or withdraw any permission; a person reads the page';
  if (!archive) return { state: 'no-archive', effect };
  if (archive.url !== url) return { state: 'incompatible', reason: 'the archived copy was taken from a different url', effect };
  if (!archive.textSha256 || !archive.sha256) return { state: 'incompatible', reason: 'the archive lacks one of the two hashes', effect };
  const rawSame = archive.sha256 === sha256, textSame = archive.textSha256 === textSha256;
  return { state: rawSame && textSame ? 'unchanged' : textSame ? 'markup-changed-text-same' : 'text-changed', rawHashMatches: rawSame, textHashMatches: textSame, archivedAt: archive.retrievedAt || null, method: HASH_METHOD.id, effect };
}

export function classifyPage(r, { checkedAt, expect = [], archive = null, url = null }) {
  const out = { retrievedAt: checkedAt, status: r.status };
  if (r.status === 'blocked') return { ...out, outcome: 'blocked', note: `refused before fetching: ${String(r.code).slice(0, 120)}` };
  if (r.status === 'error') return { ...out, outcome: 'unreachable', note: `request failed: ${String(r.code)}` };
  if (r.status === 401 || r.status === 403 || r.status === 429) return { ...out, outcome: 'blocked', note: `the server answered ${r.status}` };
  if (r.status === 404 || r.status === 410) return { ...out, outcome: 'not-found', note: `the server answered ${r.status}` };
  if (typeof r.status === 'number' && r.status >= 300 && r.status < 400) return { ...out, outcome: 'moved', note: `redirected (${r.status}); not followed` };
  if (r.status !== 200) return { ...out, outcome: 'unreachable', note: `the server answered ${r.status}` };
  const raw = r.body.toString('utf8');
  const sha256 = createHash('sha256').update(r.body).digest('hex');
  const text = htmlToText(raw);
  const textSha256 = createHash('sha256').update(text).digest('hex');
  const bad = note => ({ ...out, outcome: 'content-not-as-expected', note, bytes: r.body.length, sha256, textSha256, evidence: 'none' });
  if (r.contentType && !/html|xml/i.test(r.contentType)) return bad(`the content type is ${String(r.contentType).slice(0, 60)}, not a web page`);
  if (/<input\b[^>]*type\s*=\s*["']?password/i.test(raw)) return bad('the page contains a password field: it looks like a login page');
  if (text.length < MIN_PAGE_TEXT) return bad(`only ${text.length} characters of text: too little to be the terms page`);
  if (text.length < 1500 && CHALLENGE.test(text)) return bad('the page looks like a login, challenge or access-denied page');
  const norm = text.toLowerCase();
  const matched = expect.filter(w => norm.includes(w)).length;
  if (matched < expect.length) return bad(`${matched} of ${expect.length} expected marker phrases found: it may not be the page we asked for`);
  return { ...out, outcome: 'hash-only-check', bytes: r.body.length, sha256, textSha256, markers: `${matched} of ${expect.length}`, evidence: 'none', hashMethod: HASH_METHOD.id, comparison: compareArchive({ sha256, textSha256, url }, archive) };
}

// ---- run -----------------------------------------------------------------------------------------------------------------
// Makes the requests of an approved plan, one at a time. Returns metadata only. The caller has already passed preflight.
export async function runVerification({ plan, fetcher, checkedAt }) {
  const feeds = [], pages = [];
  for (const f of plan.feeds) {
    const r = await fetcher.get(f.url, { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' }, { follow: false });
    feeds.push({ id: f.id, ...classifyFeed(r, { checkedAt }) });
  }
  for (const p of plan.pages) {
    const r = await fetcher.get(p.url, { Accept: 'text/html' }, { follow: false });
    pages.push({ id: p.id, sourceId: p.sourceId, ...classifyPage(r, { checkedAt, expect: p.expect, archive: p.archive, url: p.url }) });
  }
  const robots = [];
  for (const o of [...new Set(plan.requests.filter(r => r.kind === 'robots').map(r => new URL(r.url).origin))]) { const x = await fetcher.robotsFor(o); robots.push({ origin: o, outcome: x.kind, reason: String(x.reason).slice(0, 160) }); }
  return { tool: TOOL, checkedAt, planHash: plan.planHash, policy: { activityWindowDays: COVERAGE_POLICY.activityWindowDays, verificationMaxAgeDays: COVERAGE_POLICY.verificationMaxAgeDays }, refused: plan.refused, robots, feeds, pages,
    requestsMade: fetcher.log.length, notice: 'Proposed records only. Nothing here changes a right, evidence or the register, and a hash-only check is not licensing evidence. A person reviews this and any change goes in an ordinary pull request.' };
}
