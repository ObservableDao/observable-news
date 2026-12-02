// Structure-only inspection of ONE feed (design: docs/sources/GOVUK-ATOM-INSPECTION.md).
// Purpose: find out whether the GOV.UK Atom feed carries a machine-readable organisation field at all, WITHOUT
// recording any value. What leaves a response is limited to: element names, attribute NAMES, and occurrence counts.
// Never a text node, an attribute value, a title, a link, a summary, a name or a length. There is no "short or
// repeated text is an organisation" rule anywhere here: values are not read into the report at all.
// A later step that needs values must first define a reviewed field selection and output policy (see the doc); this
// module has no code path for it and `VALUE_SELECTION` is null on purpose.
import { parseXml, local } from '../ingest/xml.mjs';
import { objectSha256 } from '../bundle/signature.mjs';
import { planVerification, loadAllowList, Refused } from './verify.mjs';

export const INSPECT_TOOL = 'inspect-feed-structure/1';
export const SCHEMA_ID = 'feed-structure-report/1';
export const TARGET_SOURCE = 'gov-uk';
export const VALUE_SELECTION = null;
export const MAX_PATHS = 300, MAX_ATTR_NAMES = 20;
const NAME = /^[A-Za-z_][A-Za-z0-9_.:-]{0,39}$/;
const OTHER = '<unusual-name>';
// Names come from untrusted XML. Only a conventional XML name is recorded; anything else is counted under one label.
const safeName = n => (typeof n === 'string' && NAME.test(n) ? n : OTHER);
// The element that repeats once per article: Atom `entry`, RSS `item`.
const ENTRY_NAMES = new Set(['entry', 'item']);
// Candidate organisation carriers. Only their PRESENCE and multiplicity are reported, never what they contain.
const CANDIDATES = ['author', 'category', 'contributor', 'source', 'creator', 'publisher'];

export function inspectStructure(body) {
  const root = parseXml(body);
  const paths = new Map();          // path -> { count, attrs: Map(name -> count) }
  const entryPaths = new Map();     // relative path -> { entries: n, multi: n, max: n }
  let entries = 0, truncated = false;
  const note = (path, node) => {
    let p = paths.get(path);
    if (!p) { if (paths.size >= MAX_PATHS) { truncated = true; return; } p = { count: 0, attrs: new Map() }; paths.set(path, p); }
    p.count++;
    for (const a of Object.keys(node.attrs)) {
      const k = safeName(a);
      if (p.attrs.size >= MAX_ATTR_NAMES && !p.attrs.has(k)) { truncated = true; continue; }
      p.attrs.set(k, (p.attrs.get(k) || 0) + 1);
    }
  };
  const walk = (node, path, depth) => {
    for (const c of node.children) {
      const name = safeName(c.name);
      const p = `${path}/${name}`;
      note(p, c);
      walk(c, p, depth + 1);
    }
  };
  note(`/${safeName(root.name)}`, root);
  walk(root, `/${safeName(root.name)}`, 0);

  // Per-entry multiplicity: for each entry, how many times does each relative child path occur?
  const entryNodes = [];
  const collect = n => { for (const c of n.children) { if (ENTRY_NAMES.has(local(c.name))) entryNodes.push(c); else collect(c); } };
  collect(root);
  entries = entryNodes.length;
  for (const e of entryNodes) {
    const per = new Map();
    const rel = (n, prefix) => { for (const c of n.children) { const p = `${prefix}/${safeName(c.name)}`; per.set(p, (per.get(p) || 0) + 1); rel(c, p); } };
    rel(e, '');
    for (const [p, k] of per) {
      let s = entryPaths.get(p);
      if (!s) { if (entryPaths.size >= MAX_PATHS) { truncated = true; continue; } s = { entries: 0, multi: 0, max: 0 }; entryPaths.set(p, s); }
      s.entries++; if (k > 1) s.multi++; if (k > s.max) s.max = k;
    }
  }

  const candidates = {};
  for (const name of CANDIDATES) {
    const hits = [...entryPaths].filter(([p]) => p.split('/').pop() === name);
    candidates[name] = hits.length
      ? { present: true, paths: hits.map(([p, s]) => ({ path: p, entriesWith: s.entries, entriesWithMoreThanOne: s.multi, maxPerEntry: s.max })).sort((a, b) => a.path.localeCompare(b.path)) }
      : { present: false };
  }
  const multiple = Object.entries(candidates).filter(([, v]) => v.present && v.paths.some(p => p.entriesWithMoreThanOne > 0)).map(([k]) => k).sort();
  return {
    schema: SCHEMA_ID, root: safeName(root.name), entries,
    elementPaths: [...paths].map(([path, p]) => ({ path, count: p.count, attributeNames: Object.fromEntries([...p.attrs].sort(([a], [b]) => a.localeCompare(b))) })).sort((a, b) => a.path.localeCompare(b.path)),
    entryChildPaths: [...entryPaths].map(([path, s]) => ({ path, entriesWith: s.entries, entriesWithMoreThanOne: s.multi, maxPerEntry: s.max })).sort((a, b) => a.path.localeCompare(b.path)),
    candidateOrganisationFields: candidates,
    candidatesWithMultipleValuesInAnEntry: multiple,
    truncated,
  };
}

// The report is checked against a closed shape before anything is written: only these keys, only conventional names,
// only numbers and booleans. A free-text value cannot pass.
export function validateReport(r) {
  const errs = [];
  const ok = (v, what) => { if (typeof v !== 'string' || !(NAME.test(v) || v === OTHER)) errs.push(`${what} is not a plain element or attribute name`); };
  const okPath = (p, what) => { if (typeof p !== 'string' || !p.startsWith('/') || p.length > 300 || !p.split('/').slice(1).every(s => NAME.test(s) || s === OTHER)) errs.push(`${what} is not a plain path`); };
  const num = (v, what) => { if (!Number.isInteger(v) || v < 0) errs.push(`${what} must be a count`); };
  const keys = (o, allowed, what) => { for (const k of Object.keys(o)) if (!allowed.includes(k)) errs.push(`${what} has an unexpected field ${k}`); };
  if (!r || typeof r !== 'object') return ['report is not an object'];
  keys(r, ['schema', 'root', 'entries', 'elementPaths', 'entryChildPaths', 'candidateOrganisationFields', 'candidatesWithMultipleValuesInAnEntry', 'truncated'], 'report');
  if (r.schema !== SCHEMA_ID) errs.push('schema id');
  ok(r.root, 'root'); num(r.entries, 'entries');
  if (typeof r.truncated !== 'boolean') errs.push('truncated must be a boolean');
  for (const e of r.elementPaths || []) { keys(e, ['path', 'count', 'attributeNames'], 'elementPath'); okPath(e.path, 'path'); num(e.count, 'count'); for (const [k, v] of Object.entries(e.attributeNames || {})) { ok(k, 'attribute name'); num(v, 'attribute count'); } }
  for (const e of r.entryChildPaths || []) { keys(e, ['path', 'entriesWith', 'entriesWithMoreThanOne', 'maxPerEntry'], 'entryChildPath'); okPath(e.path, 'path'); num(e.entriesWith, 'n'); num(e.entriesWithMoreThanOne, 'n'); num(e.maxPerEntry, 'n'); }
  for (const [k, v] of Object.entries(r.candidateOrganisationFields || {})) { if (!CANDIDATES.includes(k)) errs.push(`unknown candidate ${k}`); keys(v, ['present', 'paths'], 'candidate'); for (const p of v.paths || []) { keys(p, ['path', 'entriesWith', 'entriesWithMoreThanOne', 'maxPerEntry'], 'candidate path'); okPath(p.path, 'path'); } }
  for (const k of r.candidatesWithMultipleValuesInAnEntry || []) if (!CANDIDATES.includes(k)) errs.push(`unknown candidate ${k}`);
  if (JSON.stringify(r).length > 200_000) errs.push('report is unexpectedly large');
  return errs;
}

// ---- plan and approval (same mechanism as the verification run, its own approval file) ------------------------------
export function planInspection({ register }) {
  const allow = loadAllowList({ version: 1, sources: [TARGET_SOURCE], pages: [] });
  const v = planVerification({ register, allow, sourceIds: [TARGET_SOURCE], pageIds: [] });
  const requests = v.requests.map(({ seq, kind, id, url, accept }) => ({ seq, kind, id, url, accept }));
  const planHash = objectSha256({ tool: INSPECT_TOOL, schema: SCHEMA_ID, valueSelection: VALUE_SELECTION, redirects: 'none', requests, sourceFacts: v.feeds.map(f => f.id) });
  return { refused: v.refused, requests, planHash, tool: INSPECT_TOOL };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const dayMs = d => Date.parse(`${d}T00:00:00Z`);
const validDay = d => typeof d === 'string' && DATE.test(d) && new Date(dayMs(d)).toISOString().slice(0, 10) === d;
export function loadInspectionApproval(raw) {
  const errors = [];
  const a = raw && typeof raw === 'object' ? raw.approval : null;
  if (a == null) return { approval: null, errors };
  // A retired approval can never be approved again: its id is on the `retired` list of the same file.
  if (Array.isArray(raw.retired) && raw.retired.some(x => x && x.id === a.id)) return { approval: null, errors: [`approval ${a.id} has been retired and cannot be used again; a new inspection needs a new approval id`] };
  if (!/^[a-z0-9][a-z0-9-]{5,63}$/.test(a.id || '')) errors.push('approval.id must be a run id');
  if (!a.by || typeof a.by !== 'string') errors.push('approval.by is required');
  for (const k of ['at', 'validFrom', 'validUntil']) if (!validDay(a[k])) errors.push(`approval.${k} must be a real YYYY-MM-DD date`);
  if (validDay(a.validFrom) && validDay(a.validUntil) && (a.validUntil < a.validFrom || (dayMs(a.validUntil) - dayMs(a.validFrom)) / 86_400_000 + 1 > 3)) errors.push('an inspection approval lasts at most 3 days');
  if (!/^[0-9a-f]{64}$/.test(a.planHash || '')) errors.push('approval.planHash must be the 64-character plan hash');
  if (!Array.isArray(a.urls) || !a.urls.length || a.urls.some(u => typeof u !== 'string')) errors.push('approval.urls must list the exact urls');
  return { approval: errors.length ? null : a, errors };
}
export function inspectionPreflight({ approval, plan, now }) {
  const why = [];
  if (!approval) return ['no approval is recorded'];
  if (plan.refused.length) why.push(`the plan includes refused items (${plan.refused.map(r => `${r.id}: ${r.reason}`).join('; ')})`);
  const today = now.toISOString().slice(0, 10);
  if (today < approval.validFrom) why.push(`the approval is not valid until ${approval.validFrom}`);
  if (today > approval.validUntil) why.push(`the approval expired on ${approval.validUntil}`);
  const urls = plan.requests.map(r => r.url);
  if (urls.length !== approval.urls.length || urls.some((u, i) => u !== approval.urls[i])) why.push('the urls differ from the approved list');
  if (plan.planHash !== approval.planHash) why.push('the plan hash differs from the approved plan');
  return why;
}

// One feed read. Metadata only: status, size class and the structure report; no body, no value.
export async function runInspection({ plan, fetcher, checkedAt }) {
  const feedReq = plan.requests.find(r => r.kind === 'feed');
  const r = await fetcher.get(feedReq.url, { Accept: feedReq.accept }, { follow: false });
  const out = { tool: INSPECT_TOOL, checkedAt, planHash: plan.planHash, source: TARGET_SOURCE, httpStatus: typeof r.status === 'number' ? r.status : String(r.status), requestsMade: fetcher.log.length };
  if (r.status !== 200) return { ...out, outcome: 'not-inspected', note: 'the feed did not answer 200; nothing was parsed' };
  try {
    const report = inspectStructure(r.body);
    const errs = validateReport(report);
    if (errs.length) return { ...out, outcome: 'report-rejected', note: `the structure report failed its output check (${errs.length} problem${errs.length === 1 ? '' : 's'}); nothing recorded` };
    return { ...out, outcome: 'inspected', report, notice: 'Structure only: names and counts. No value was read into this record. It does not change any permission; a person reviews it.' };
  } catch (e) { return { ...out, outcome: 'not-inspected', note: `the response did not parse as XML (${String(e.code || 'parse-error').slice(0, 40)})` }; }
}
export { Refused };
