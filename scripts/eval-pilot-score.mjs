// Scores labellers' files for the fictional feasibility pilot against the designer's key, and summarises time.
// Offline: reads local files only, no network. Usage:
//   node scripts/eval-pilot-score.mjs <key.json> <labels-A.csv> [labels-B.csv] [--minutes N [--minutes M]] [--allow-partial]
//   --minutes N     minutes the labeller took; give it once per labels file, in file order, or not at all
//   --allow-partial score only the reports a labeller finished, clearly marked as a partial subset
// Exit codes: 0 scored; 1 usage error; 2 input rejected (malformed, duplicate, unknown id, invalid label,
// invalid time) or labelling incomplete without --allow-partial.
// Label grammar (docs/evaluation/pilot/labeller-pack/README-FOR-LABELLER.md): `event` is a short name of your own,
// or one of roundup, evergreen, unclear (the report is excluded). `confidence` is high or low for every event
// row; it may stay blank on an excluded row. A blank `event` means "not labelled yet".
import { readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { adjustedRand, pairF1, eventExactMatch, pairKappa } from './lib/eval-stats.mjs';

export const EXCLUDE_WORDS = Object.freeze(['roundup', 'evergreen', 'unclear']);
export const LOW_CONFIDENCE_LIMIT = 0.15; // REVIEW-WORKFLOW.md: above this share of eligible events, the guide is too vague
const REQUIRED = ['id', 'event', 'confidence'];
const MAX_MINUTES = 24 * 60;

export class InputError extends Error {
  constructor(problems) { super(problems.join('\n')); this.name = 'InputError'; this.problems = problems; }
}

// ---- reading files -------------------------------------------------------------------------------
// Excel on Windows writes a UTF-8 byte-order mark and CRLF line ends; plain "CSV (Comma delimited)" is not UTF-8.
export function decodeUtf8(buf, name = 'file') {
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch { throw new InputError([`${name}: not valid UTF-8. In Excel use Save As > "CSV UTF-8 (Comma delimited)".`]); }
  return text.replace(/^﻿/, '');
}

// Strict CSV reader. Throws InputError for an unterminated quote, a row whose width differs from the header,
// a missing or duplicated header, or a semicolon-separated file.
export function parseCsv(text, name = 'file') {
  const rows = []; let row = [], cur = '', q = false, line = 1, started = false;
  const endRow = () => { row.push(cur); cur = ''; if (row.some(x => x !== '')) rows.push({ cells: row, line }); row = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else { cur += c; if (c === '\n') line++; } }
    else if (c === '"') { if (cur.trim() !== '') throw new InputError([`${name}: line ${line}: a quote in the middle of a value`]); q = true; started = true; }
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; endRow(); line++; }
    else cur += c;
  }
  if (q) throw new InputError([`${name}: an opening quote is never closed`]);
  if (cur !== '' || row.length || started) endRow();
  if (!rows.length) throw new InputError([`${name}: empty`]);
  const head = rows[0].cells.map(h => h.trim());
  if (head.length === 1 && head[0].includes(';')) throw new InputError([`${name}: looks semicolon-separated. In Excel use Save As > "CSV UTF-8 (Comma delimited)".`]);
  if (new Set(head).size !== head.length) throw new InputError([`${name}: duplicate column names in the header`]);
  const bad = rows.slice(1).filter(r => r.cells.length !== head.length).map(r => `${name}: line ${r.line}: ${r.cells.length} columns, the header has ${head.length}`);
  if (bad.length) throw new InputError(bad);
  const out = rows.slice(1).map(r => Object.fromEntries(head.map((h, k) => [h, r.cells[k].trim()])));
  Object.defineProperty(out, 'header', { value: head });
  return out;
}

const normEvent = s => s.replace(/\s+/g, ' ').trim().toLowerCase();

// Validates one labeller's rows against the key's ids. Returns { events: Map id -> {event, excluded, confidence}, problems: [] }.
export function readLabels(rows, keyIds, name = 'labels') {
  const problems = [], seen = new Set(), known = new Set(keyIds), labels = new Map();
  const header = rows.header || Object.keys(rows[0] || {});
  if (!REQUIRED.every(h => header.includes(h))) problems.push(`${name}: the columns id, event and confidence are required`);
  else rows.forEach((r, k) => {
    const where = `${name}: row ${k + 2} (${r.id || 'no id'})`;
    if (!r.id) { problems.push(`${where}: missing id`); return; }
    if (!known.has(r.id)) { problems.push(`${where}: unknown id`); return; }
    if (seen.has(r.id)) { problems.push(`${where}: duplicate id`); return; }
    seen.add(r.id);
    const event = normEvent(r.event), conf = r.confidence.toLowerCase();
    if (!event) { if (conf) problems.push(`${where}: a confidence but no event`); return; } // not labelled yet
    const excluded = EXCLUDE_WORDS.includes(event);
    if (conf && conf !== 'high' && conf !== 'low') problems.push(`${where}: confidence must be high or low, not "${r.confidence}"`);
    else if (!conf && !excluded) problems.push(`${where}: confidence (high or low) is needed on a labelled report`);
    labels.set(r.id, { event, excluded, confidence: excluded ? null : conf });
  });
  return { labels, problems };
}

export function readKey(key) {
  const problems = [];
  if (!key || typeof key !== 'object' || !key.reports || typeof key.reports !== 'object') throw new InputError(['key: no "reports" object']);
  for (const [id, r] of Object.entries(key.reports)) {
    if (!r || typeof r.event !== 'string' || !r.event) problems.push(`key: ${id} has no event`);
    if (!Array.isArray(r?.tags)) problems.push(`key: ${id} has no tags list`);
  }
  if (problems.length) throw new InputError(problems);
  const ids = Object.keys(key.reports);
  const excluded = new Set(ids.filter(i => key.reports[i].tags.some(t => EXCLUDE_WORDS.includes(t))));
  const low = new Set(ids.filter(i => key.reports[i].confidence === 'low'));
  return { ids, excluded, low, event: Object.fromEntries(ids.map(i => [i, key.reports[i].event])) };
}

// ---- measures ------------------------------------------------------------------------------------
function measures(ids, A, B) {
  if (ids.length < 2) return { reports: ids.length, note: 'fewer than two reports; no agreement measure' };
  const a = ids.map(i => A[i]), b = ids.map(i => B[i]);
  return { reports: ids.length, adjustedRand: adjustedRand(a, b), positivePairF1: pairF1(a, b), eventExactMatch: eventExactMatch(a, b), pairKappa: pairKappa(a, b) };
}
// Strict: every report the two sides both consider eligible. Tolerant: the same, minus reports either side marks low
// confidence, so a pair that people disagree on counts as neither right nor wrong (REVIEW-WORKFLOW.md).
const both = (ids, A, B, lowA, lowB) => ({
  strict: measures(ids, A, B),
  tolerant: measures(ids.filter(i => !lowA.has(i) && !lowB.has(i)), A, B),
});

// Scores one or more validated label sets. `minutes` is an array parallel to labelFiles (entries may be null).
// Incomplete labelling gives status 'incomplete' and no figures unless allowPartial, in which case every figure is
// marked partial and says how much it covers.
export function score(key, labelFiles, { minutes = [], allowPartial = false } = {}) {
  const k = readKey(key);
  const problems = [], parsed = labelFiles.map((rows, n) => {
    const r = readLabels(rows, k.ids, `labels ${n + 1}`); problems.push(...r.problems); return r.labels;
  });
  minutes.forEach((m, n) => { if (m != null && !(Number.isFinite(m) && m > 0 && m <= MAX_MINUTES)) problems.push(`minutes for labels ${n + 1}: must be a number above 0 and at most ${MAX_MINUTES}`); });
  if (minutes.length && minutes.length !== labelFiles.length) problems.push(`minutes: give one --minutes per labels file (${labelFiles.length}), or none`);
  if (problems.length) throw new InputError(problems);

  const out = { reports: k.ids.length, excludedByKey: k.excluded.size, status: 'complete', labellers: [] };
  parsed.forEach((L, n) => {
    const unlabelled = k.ids.filter(i => !L.has(i));
    const labelled = k.ids.filter(i => L.has(i));
    const byLabeller = new Set(labelled.filter(i => L.get(i).excluded));
    const eligible = labelled.filter(i => !byLabeller.has(i) && !k.excluded.has(i));
    const lowReports = labelled.filter(i => L.get(i).confidence === 'low' && !k.excluded.has(i));
    const eligibleEvents = new Set(labelled.filter(i => !byLabeller.has(i)).map(i => L.get(i).event));
    const lowEvents = new Set(lowReports.map(i => L.get(i).event));
    const lab = {
      labelled: labelled.length, unlabelled, complete: !unlabelled.length,
      exclusions: {
        byLabeller: [...byLabeller],
        labellerOnly: [...byLabeller].filter(i => !k.excluded.has(i)),         // excluded by the labeller, kept by the key
        keyOnly: labelled.filter(i => k.excluded.has(i) && !byLabeller.has(i)), // kept by the labeller, excluded by the key
      },
      lowConfidence: {
        reports: lowReports.length, eligibleReports: labelled.length - byLabeller.size,
        eventsWithLow: lowEvents.size, eligibleEvents: eligibleEvents.size,
        shareOfEligibleEvents: eligibleEvents.size ? lowEvents.size / eligibleEvents.size : 0,
        limit: LOW_CONFIDENCE_LIMIT, exceedsLimit: eligibleEvents.size ? lowEvents.size / eligibleEvents.size > LOW_CONFIDENCE_LIMIT : false,
      },
    };
    if (unlabelled.length) out.status = 'incomplete';
    if (lab.complete || allowPartial) {
      const ev = Object.fromEntries(labelled.map(i => [i, L.get(i).event]));
      const lowLab = new Set(lowReports);
      lab.againstKey = both(eligible, ev, k.event, lowLab, k.low);
      lab.againstKey.partial = !lab.complete;
    }
    const m = minutes[n];
    if (m != null) { lab.minutes = m; lab.minutesPerReport = m / (lab.complete ? k.ids.length : labelled.length); if (!lab.complete) lab.minutesPerReportCoversLabelledOnly = true; }
    out.labellers.push(lab);
  });
  if (parsed.length === 2) {
    const [A, B] = parsed, ids = k.ids.filter(i => A.has(i) && B.has(i));
    const ok = ids.filter(i => !A.get(i).excluded && !B.get(i).excluded);
    const ev = L => Object.fromEntries(ids.map(i => [i, L.get(i).event]));
    const low = L => new Set(ids.filter(i => L.get(i).confidence === 'low'));
    const complete = out.labellers.every(l => l.complete);
    if (complete || allowPartial) {
      out.betweenLabellers = { ...both(ok, ev(A), ev(B), low(A), low(B)), exclusionDisagreements: ids.filter(i => A.get(i).excluded !== B.get(i).excluded), partial: !complete };
    }
  }
  if (out.status === 'incomplete' && !allowPartial) {
    out.message = 'Labelling is incomplete, so no agreement figures are given. Finish the sheet, or rerun with --allow-partial to score the finished part as a clearly marked partial subset.';
  } else if (out.status === 'incomplete') {
    out.partial = true;
    out.message = 'INCOMPLETE: the figures cover only the reports the labeller finished. They are not an evaluation of the whole pilot.';
  }
  return out;
}

// ---- command line --------------------------------------------------------------------------------
// True when this module was started directly. Works with Windows drive letters and backslashes, forward
// slashes, a relative path, symlinks and a different drive-letter case. `platform` is for tests.
export function isEntryPoint(metaUrl, argv1, platform = process.platform) {
  if (!argv1) return false;
  const win = platform === 'win32';
  const norm = p => (win ? p.replace(/\//g, '\\').toLowerCase() : p);
  let here = fileURLToPath(metaUrl, { windows: win });
  let there = win && platform !== process.platform ? argv1 : resolve(argv1);
  try { if (platform === process.platform) { here = realpathSync(here); there = realpathSync(there); } } catch { /* a missing path cannot match */ }
  return norm(here) === norm(there);
}

export function parseCli(argv) {
  let v;
  try {
    v = parseArgs({ args: argv, allowPositionals: true, strict: true, options: { minutes: { type: 'string', multiple: true }, 'allow-partial': { type: 'boolean' } } });
  } catch (e) { throw Object.assign(new Error(e.message), { usage: true }); }
  const [keyFile, ...labelFiles] = v.positionals;
  if (!keyFile || labelFiles.length < 1 || labelFiles.length > 2) throw Object.assign(new Error('give a key file and one or two labels files'), { usage: true });
  const minutes = (v.values.minutes || []).map(s => (s.trim() === '' ? NaN : Number(s)));
  return { keyFile, labelFiles, minutes, allowPartial: !!v.values['allow-partial'] };
}

export function run(argv, { read = f => readFileSync(f) } = {}) {
  const a = parseCli(argv);
  let key;
  try { key = JSON.parse(decodeUtf8(read(a.keyFile), a.keyFile)); } catch (e) { if (e instanceof InputError) throw e; throw new InputError([`${a.keyFile}: not valid JSON`]); }
  const files = a.labelFiles.map(f => parseCsv(decodeUtf8(read(f), f), f));
  return score(key, files, { minutes: a.minutes, allowPartial: a.allowPartial });
}

if (isEntryPoint(import.meta.url, process.argv[1])) {
  try {
    const result = run(process.argv.slice(2));
    if (result.status === 'incomplete' && !result.partial) { console.log(JSON.stringify(result, null, 2)); process.exit(2); }
    console.log(JSON.stringify(result, null, 2));
  } catch (e) {
    if (e instanceof InputError) { console.error('Input rejected:\n  ' + e.problems.join('\n  ')); process.exit(2); }
    if (e.usage) { console.error(`${e.message}\nUsage: node scripts/eval-pilot-score.mjs <key.json> <labels-A.csv> [labels-B.csv] [--minutes N ...] [--allow-partial]`); process.exit(1); }
    if (e.code === 'ENOENT') { console.error(`File not found: ${e.path}`); process.exit(2); }
    throw e;
  }
}
