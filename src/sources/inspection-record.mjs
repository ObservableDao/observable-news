// Validation of a structure-inspection result file against the approval it was run under. Pure; no network.
// It checks the supplied file against the approved plan and the closed report shape. It does NOT authenticate the HTTP
// response the file describes: nothing in this repository can show that the server answered as the file says.
import { INSPECT_TOOL, SCHEMA_ID, TARGET_SOURCE, validateReport } from './feed-structure.mjs';

const CANDIDATES = ['author', 'category', 'contributor', 'source', 'creator', 'publisher'];
const NOTICE = 'Structure only: names and counts. No value was read into this record. It does not change any permission; a person reviews it.';
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function validateInspectionResult(r, approval) {
  const e = [];
  const keys = (o, allowed, what) => { if (!o || typeof o !== 'object') { e.push(`${what} is not an object`); return false; } for (const k of Object.keys(o)) if (!allowed.includes(k)) e.push(`${what} has an unexpected field "${k}"`); return true; };
  if (!keys(r, ['tool', 'checkedAt', 'planHash', 'source', 'httpStatus', 'requestsMade', 'outcome', 'report', 'notice', 'note', 'approvalId'], 'result')) return e;
  if (r.tool !== INSPECT_TOOL) e.push(`tool is ${r.tool}, expected ${INSPECT_TOOL}`);
  if (r.planHash !== approval.planHash) e.push('the plan hash differs from the approved plan');
  if (r.approvalId !== approval.id) e.push('the approval id differs');
  if (r.source !== TARGET_SOURCE) e.push(`source is ${r.source}, expected ${TARGET_SOURCE}`);
  if (!DAY.test(r.checkedAt || '') || r.checkedAt < approval.validFrom || r.checkedAt > approval.validUntil) e.push('checkedAt is outside the approval window');
  if (r.requestsMade !== approval.urls.length) e.push(`requestsMade is ${r.requestsMade}, the approved plan has ${approval.urls.length}`);
  if (r.outcome !== 'inspected') { e.push(`outcome is ${r.outcome}; only an inspected result can be recorded as a finding`); return e; }
  if (r.httpStatus !== 200) e.push('inspected without an HTTP 200');
  if (r.notice !== NOTICE) e.push('the structure-only notice is missing or altered');
  if (r.note !== undefined) e.push('an inspected result carries no note');
  const rep = r.report;
  if (!rep) { e.push('no report'); return e; }
  for (const x of validateReport(rep)) e.push(`report: ${x}`);
  if (rep.schema !== SCHEMA_ID) e.push('report schema');
  if (rep.truncated !== false) e.push('the report is truncated; a finding cannot rest on it');
  // Internal consistency: the entry count is the count of the repeating element, and every entry-child path is a real path.
  const entryPath = (rep.elementPaths || []).filter(p => p.path === `/${rep.root}/entry` || p.path === `/${rep.root}/item`);
  if (entryPath.length !== 1 || entryPath[0].count !== rep.entries) e.push('the entry count does not match the repeating element');
  const all = new Map((rep.elementPaths || []).map(p => [p.path, p]));
  for (const c of rep.entryChildPaths || []) {
    if (c.entriesWith > rep.entries) e.push(`entry child ${c.path} is in more entries than exist`);
    if (c.path.split('/').length === 2 && !all.has(`/${rep.root}/entry${c.path}`) && !all.has(`/${rep.root}/item${c.path}`)) e.push(`entry child ${c.path} has no element path`);
  }
  for (const k of CANDIDATES) if (!rep.candidateOrganisationFields || !(k in rep.candidateOrganisationFields)) e.push(`candidate ${k} is missing from the report`);
  // Closed shape guard: no URL or long text anywhere.
  const walk = (v, path) => { if (typeof v === 'string') { if (/https?:\/\//.test(v)) e.push(`${path} holds a URL`); if (v.length > 400) e.push(`${path} is unusually long`); } else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`); };
  walk(r, 'result');
  return e;
}

// The finding, derived from the report and nothing else. It is a statement about ONE response on ONE day.
export function summariseFinding(rep) {
  const present = CANDIDATES.filter(k => rep.candidateOrganisationFields[k].present);
  const entryChildren = rep.entryChildPaths.filter(c => c.path.split('/').length === 2).map(c => c.path.slice(1));
  const feedLevel = rep.elementPaths.filter(p => p.path.split('/').length === 3).map(p => p.path.split('/')[2]);
  return {
    entries: rep.entries,
    entryChildElements: entryChildren,
    everyEntryHasExactlyOneOfEach: rep.entryChildPaths.filter(c => c.path.split('/').length === 2).every(c => c.entriesWith === rep.entries && c.maxPerEntry === 1),
    candidateFieldsPresentInEntries: present,
    feedLevelAuthorElement: feedLevel.includes('author'),
    itemLevelOrganisationFieldFound: present.length > 0,
  };
}
