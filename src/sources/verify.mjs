// Read-only feed and terms-page verification (proposal: docs/sources/FEED-VERIFICATION.md).
// This module PLANS and CLASSIFIES; scripts/verify-feeds.mjs runs it. What it enforces:
//  * only ids named on the command line AND on an explicit allow-list are contacted; there is no "all" mode;
//  * tier 1 (feeds): the source's fetch right must be confirmed and evidenced. A source whose fetch right is
//    pending, absent or refused is tier 3 and is REFUSED even if someone puts it on the allow-list;
//  * tier 2 (terms and licence pages): only pages listed by id on the page allow-list, fetched once for a hash;
//  * redirects are not followed, no conditional requests are sent, no links are crawled;
//  * only metadata leaves a response: status, counts, the newest item's calendar day, hashes. No title, link or
//    text is kept, returned or logged.
// A failed check is never evidence of inactivity: only a check that fetched and parsed the feed can say "stale".
import { createHash } from 'node:crypto';
import { parseFeed, htmlToText } from '../ingest/feed.mjs';
import { rightEvidenced, rightState } from './eligibility.mjs';
import { COVERAGE_POLICY } from './coverage-policy.mjs';

export const TOOL = 'verify-feeds/1';
const DAY = 86_400_000;
const ymd = ms => new Date(ms).toISOString().slice(0, 10);
const dayMs = d => Date.parse(`${d}T00:00:00Z`);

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
  }
  if (a.approval != null && !(typeof a.approval === 'object' && a.approval.by && /^\d{4}-\d{2}-\d{2}$/.test(a.approval.at || '') && a.approval.scope)) errors.push('approval must be { by, at: YYYY-MM-DD, scope } or null');
  if (errors.length) throw Object.assign(new Error(`invalid allow-list: ${errors.join('; ')}`), { errors });
  return { sources: new Set(sources), pages: new Map(pages.map(p => [p.id, p])), approval: a.approval || null };
}

// What would be contacted, and what is refused and why. Never makes a request.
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
    if (!byId.has(p.sourceId)) { refused.push({ kind: 'page', id, reason: `its source ${p.sourceId} is not in the register` }); continue; }
    pages.push({ id, sourceId: p.sourceId, url: p.url });
  }
  return { feeds, pages, refused };
}

// Classify one feed response as a proposed `operational` record. `r` is the fetcher's result.
export function classifyFeed(r, { checkedAt, windowDays = COVERAGE_POLICY.activityWindowDays }) {
  const rec = (status, note, extra = {}) => ({ status, checkedAt, ...extra, note: note.slice(0, 300) });
  const http = { status: r.status, ms: r.ms, contentType: r.contentType || null };
  if (r.status === 'blocked') return { proposed: rec('blocked', `refused before fetching: ${String(r.code).slice(0, 120)}`), http };
  if (r.status === 'error') return { proposed: rec('unreachable', `request failed: ${String(r.code)}`), http };
  const st = r.status;
  if (st === 401 || st === 403) return { proposed: rec('blocked', `the server answered ${st}`), http };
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
  if (age > windowDays) return { proposed: rec('stale', `fetched and parsed; the newest item is ${age} days old (window ${windowDays})`, { newestItemAt: newest }), http };
  return { proposed: rec('active', `fetched and parsed; the newest item is ${age} days old`, { newestItemAt: newest }), http };
}

export function classifyPage(r, { checkedAt }) {
  const out = { retrievedAt: checkedAt, status: r.status };
  if (r.status === 'blocked') return { ...out, outcome: 'blocked', note: `refused before fetching: ${String(r.code).slice(0, 120)}` };
  if (r.status === 'error') return { ...out, outcome: 'unreachable', note: `request failed: ${String(r.code)}` };
  if (r.status === 401 || r.status === 403) return { ...out, outcome: 'blocked', note: `the server answered ${r.status}` };
  if (r.status === 404 || r.status === 410) return { ...out, outcome: 'not-found', note: `the server answered ${r.status}` };
  if (typeof r.status === 'number' && r.status >= 300 && r.status < 400) return { ...out, outcome: 'moved', note: `redirected (${r.status}); not followed` };
  if (r.status !== 200) return { ...out, outcome: 'unreachable', note: `the server answered ${r.status}` };
  const text = htmlToText(r.body.toString('utf8'));
  return { ...out, outcome: 'archived-hash', bytes: r.body.length, sha256: createHash('sha256').update(r.body).digest('hex'), textSha256: createHash('sha256').update(text).digest('hex') };
}

// Make the requests, one at a time. Returns metadata only.
export async function runVerification({ plan, fetcher, checkedAt }) {
  const feeds = [], pages = [];
  for (const f of plan.feeds) {
    const r = await fetcher.get(f.url, { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' }, { follow: false });
    feeds.push({ id: f.id, ...classifyFeed(r, { checkedAt }) });
  }
  for (const p of plan.pages) {
    const r = await fetcher.get(p.url, { Accept: 'text/html' }, { follow: false });
    pages.push({ id: p.id, sourceId: p.sourceId, ...classifyPage(r, { checkedAt }) });
  }
  return { tool: TOOL, checkedAt, policy: { activityWindowDays: COVERAGE_POLICY.activityWindowDays, verificationMaxAgeDays: COVERAGE_POLICY.verificationMaxAgeDays }, refused: plan.refused, feeds, pages,
    notice: 'Proposed records only. Nothing here changes a right, evidence or the register; a person reviews this and any change goes in an ordinary pull request.' };
}
