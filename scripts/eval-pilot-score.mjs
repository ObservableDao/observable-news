// Scores a labeller's file for the fictional feasibility pilot against the designer's key, and summarises time.
// Offline: reads local files only, no network. Usage:
//   node scripts/eval-pilot-score.mjs docs/evaluation/pilot/key.json labels-A.csv [labels-B.csv] [--minutes N]
// Reports: agreement with the key and (if two files) between labellers, with the measures defined in
// docs/evaluation/READINESS-CRITERIA.md; the share of low-confidence reports; excluded reports; minutes per report.
import { readFileSync } from 'node:fs';
import { adjustedRand, pairF1, eventExactMatch, pairKappa } from './lib/eval-stats.mjs';

export function parseCsv(text) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some(x => x !== '')) rows.push(row); row = []; }
    else cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); if (row.some(x => x !== '')) rows.push(row); }
  const [head, ...body] = rows;
  return body.map(r => Object.fromEntries(head.map((h, k) => [h.trim(), (r[k] ?? '').trim()])));
}

export function compare(ids, A, B) {
  const a = ids.map(i => A[i]), b = ids.map(i => B[i]);
  return { reports: ids.length, adjustedRand: adjustedRand(a, b), positivePairF1: pairF1(a, b), eventExactMatch: eventExactMatch(a, b), pairKappa: pairKappa(a, b) };
}

export function score(key, labelFiles, minutes) {
  const ids = Object.keys(key.reports);
  const keyEvent = Object.fromEntries(ids.map(i => [i, key.reports[i].event]));
  const excluded = new Set(ids.filter(i => key.reports[i].tags.some(t => t === 'roundup' || t === 'evergreen')));
  const out = { reports: ids.length, excludedByKey: excluded.size, labellers: [] };
  const maps = labelFiles.map(rows => {
    const m = {}; for (const r of rows) m[r.id] = r.event; return { rows, m };
  });
  for (const { rows, m } of maps) {
    const missing = ids.filter(i => !m[i]);
    const used = ids.filter(i => m[i] && !excluded.has(i));
    const lowConf = rows.filter(r => /^low$/i.test(r.confidence)).length;
    out.labellers.push({ unlabelled: missing, labelled: ids.length - missing.length, lowConfidence: lowConf, lowConfidenceShare: lowConf / ids.length,
      againstKey: used.length ? compare(used, m, keyEvent) : null });
  }
  if (maps.length === 2) {
    const both = ids.filter(i => maps[0].m[i] && maps[1].m[i] && !excluded.has(i));
    out.betweenLabellers = compare(both, maps[0].m, maps[1].m);
  }
  if (minutes) out.minutesPerReport = minutes / ids.length;
  return out;
}

const isMain = process.argv[1] && import.meta.url === new URL(process.argv[1], 'file://').href;
if (isMain) {
  const args = process.argv.slice(2), mi = args.indexOf('--minutes');
  const minutes = mi >= 0 ? Number(args[mi + 1]) : null;
  const files = args.filter((a, k) => !a.startsWith('--') && k !== mi + 1);
  const key = JSON.parse(readFileSync(files[0], 'utf8'));
  console.log(JSON.stringify(score(key, files.slice(1).map(f => parseCsv(readFileSync(f, 'utf8'))), minutes), null, 2));
}
