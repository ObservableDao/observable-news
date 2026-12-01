// Validation of a verification result file against the approval it was run under. Pure; no network. A result is accepted as
// a record only if it matches the approved plan exactly and holds metadata only (closed shape, short values, no text). It does
// NOT authenticate the HTTP responses the file reports: it validates the supplied result against the plan and the provenance.
import { TOOL, HASH_METHOD } from './verify.mjs';
const HEX64 = /^[0-9a-f]{64}$/, DAY = /^\d{4}-\d{2}-\d{2}$/;
const FEED_STATUS = ['active', 'stale', 'blocked', 'moved', 'not-found', 'unreachable', 'unverifiable'];
const PAGE_OUTCOME = ['hash-only-check', 'blocked', 'unreachable', 'not-found', 'moved', 'content-not-as-expected'];
const COMPARE = ['unchanged', 'markup-changed-text-same', 'text-changed', 'incompatible', 'no-archive'];
const dayMs = d => Date.parse(`${d}T00:00:00Z`);

export function validateVerificationResult(r, approval) {
  const e = [];
  const keys = (o, allowed, what) => { if (!o || typeof o !== 'object') { e.push(`${what} is not an object`); return; } for (const k of Object.keys(o)) if (!allowed.includes(k)) e.push(`${what} has an unexpected field "${k}"`); };
  const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  keys(r, ['tool', 'checkedAt', 'planHash', 'policy', 'refused', 'robots', 'feeds', 'pages', 'requestsMade', 'notice', 'approvalId', 'gateRefusals'], 'result');
  if (r.tool !== TOOL) e.push(`tool is ${r.tool}, expected ${TOOL}`);
  if (r.planHash !== approval.planHash) e.push('the plan hash differs from the approved plan');
  if (r.approvalId !== approval.id) e.push('the approval id differs');
  if (!DAY.test(r.checkedAt || '') || r.checkedAt < approval.validFrom || r.checkedAt > approval.validUntil) e.push('checkedAt is outside the approval window');
  const expectedRequests = approval.sourceIds.length + approval.pageIds.length + approval.robotsUrls.length;
  if (r.requestsMade !== expectedRequests) e.push(`requestsMade is ${r.requestsMade}, the approved plan has ${expectedRequests}`);
  if (r.gateRefusals !== 0) e.push('the request gate refused something');
  if (!Array.isArray(r.refused) || r.refused.length) e.push('the plan contained refused items');
  if (!eq((r.feeds || []).map(f => f.id), approval.sourceIds)) e.push('feed ids differ from the approved list or order');
  if (!eq((r.pages || []).map(p => p.id), approval.pageIds)) e.push('page ids differ from the approved list or order');
  const origins = approval.robotsUrls.map(u => new URL(u).origin);
  if (!eq((r.robots || []).map(x => x.origin), origins)) e.push('robots origins differ from the approved list or order');
  for (const x of r.robots || []) { keys(x, ['origin', 'outcome', 'reason'], 'robots entry'); if (String(x.reason).length > 160) e.push('a robots reason is too long'); }
  const win = r.policy && r.policy.activityWindowDays;
  for (const f of r.feeds || []) {
    keys(f, ['id', 'proposed', 'http'], `feed ${f.id}`); keys(f.proposed, ['status', 'checkedAt', 'newestItemAt', 'note'], `feed ${f.id} proposed`); keys(f.http, ['status', 'ms', 'contentType', 'itemCount', 'datedItemCount'], `feed ${f.id} http`);
    const p = f.proposed || {};
    if (!FEED_STATUS.includes(p.status)) e.push(`feed ${f.id}: status ${p.status}`);
    if (p.checkedAt !== r.checkedAt) e.push(`feed ${f.id}: checkedAt differs from the run`);
    if (String(p.note || '').length > 300) e.push(`feed ${f.id}: note too long`);
    if (p.newestItemAt) {
      if (!DAY.test(p.newestItemAt) || p.newestItemAt > r.checkedAt) e.push(`feed ${f.id}: newestItemAt is not a past day`);
      else { const age = Math.round((dayMs(r.checkedAt) - dayMs(p.newestItemAt)) / 86_400_000); if (p.status === 'active' && age > win) e.push(`feed ${f.id}: active but ${age} days old`); if (p.status === 'stale' && (age <= win || f.http.itemCount !== f.http.datedItemCount)) e.push(`feed ${f.id}: stale without the evidence for it`); }
    } else if (p.status === 'active' || p.status === 'stale') e.push(`feed ${f.id}: ${p.status} without a newest item date`);
    if (f.http && f.http.status !== 200 && (p.status === 'active' || p.status === 'stale')) e.push(`feed ${f.id}: ${p.status} without an HTTP 200`);
  }
  for (const pg of r.pages || []) {
    keys(pg, ['id', 'sourceId', 'retrievedAt', 'status', 'outcome', 'bytes', 'sha256', 'textSha256', 'markers', 'evidence', 'hashMethod', 'comparison', 'note'], `page ${pg.id}`);
    if (!PAGE_OUTCOME.includes(pg.outcome)) e.push(`page ${pg.id}: outcome ${pg.outcome}`);
    if (pg.outcome === 'hash-only-check') {
      if (!HEX64.test(pg.sha256 || '') || !HEX64.test(pg.textSha256 || '')) e.push(`page ${pg.id}: hashes are not 64-character hex`);
      if (pg.evidence !== 'none') e.push(`page ${pg.id}: a hash-only check must say evidence "none"`);
      if (pg.hashMethod !== HASH_METHOD.id) e.push(`page ${pg.id}: hash method ${pg.hashMethod}`);
      keys(pg.comparison, ['state', 'rawHashMatches', 'textHashMatches', 'archivedAt', 'method', 'reason', 'effect'], `page ${pg.id} comparison`);
      if (!COMPARE.includes(pg.comparison && pg.comparison.state)) e.push(`page ${pg.id}: comparison state`);
      if (!/^none:/.test((pg.comparison && pg.comparison.effect) || '')) e.push(`page ${pg.id}: comparison must state it has no effect on a permission`);
    }
  }
  // Closed shape guard: nothing long or URL-like anywhere except the approved ids, origins and the fixed notice.
  const allowedUrls = new Set(origins);
  const walk = (v, path) => { if (typeof v === 'string') { if (/https?:\/\//.test(v) && !allowedUrls.has(v)) e.push(`${path} holds a URL`); if (v.length > 400) e.push(`${path} is unusually long`); } else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`); };
  walk(r, 'result');
  return e;
}
