// Checks and measures the built demonstration artifact; with --ready it also asks whether it may be deployed.
//   node scripts/check-demonstration.mjs site/dist [--json report.json] [--ready]
// Exit 1 when the artifact breaks a demonstration rule. With --ready, exit 1 also while no monitored contact address has
// been confirmed (the normal state until Dream records one). Never contacts anything and never deploys anything.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkDemonstration, contactReadiness } from '../src/site/demonstration.mjs';
import { fixtureSnapshot } from './build-site-data.mjs';
import { assertSnapshotBoundary } from '../site/src/lib/boundary.mjs';

const args = process.argv.slice(2);
const jsonAt = args.indexOf('--json');
const jsonOut = jsonAt >= 0 ? args[jsonAt + 1] : null;
const dir = args.find((a, i) => !a.startsWith('--') && (jsonAt < 0 || i !== jsonAt + 1)) || 'site/dist';
const root = fileURLToPath(new URL('..', import.meta.url));
const config = JSON.parse(readFileSync(`${root}config/demonstration.json`, 'utf8'));
const register = JSON.parse(readFileSync(`${root}config/sources.json`, 'utf8'));
const snapshot = JSON.parse(readFileSync(`${root}site/src/data/snapshot.json`, 'utf8'));
assertSnapshotBoundary(snapshot, 'public');
delete snapshot.seal;   // the seal is the boundary's, not content: the regenerated snapshot is compared without it
const regenerated = await fixtureSnapshot({ scale: false });
const { errors, report } = checkDemonstration({ dir, config, register, snapshot, regenerated, today: new Date().toISOString().slice(0, 10) });
if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ ...report, errors }, null, 2));
const r = report;
console.log(`demonstration artifact: ${r.files} files, ${r.htmlPages} pages, ${(r.totalBytes / 1e6).toFixed(2)} MB; largest asset ${r.largestAsset.path} (${(r.largestAsset.bytes / 1e3).toFixed(0)} kB); page gzip max ${(r.compressedPages.gzipMax / 1e3).toFixed(1)} kB, p95 ${(r.compressedPages.gzipP95 / 1e3).toFixed(1)} kB; search index ${r.searchIndex.files} files ${(r.searchIndex.bytes / 1e3).toFixed(0)} kB`);
console.log(`host compatibility (${r.host.basis}): files ${r.host.files.count}/${r.host.files.limit}, header rules ${r.host.headerRules.count}/${r.host.headerRules.limit}, no Worker script: ${r.host.noWorkerScript}`);
if (errors.length) { console.error(`\n${errors.length} demonstration problem(s):\n  ${errors.slice(0, 60).join('\n  ')}`); process.exit(1); }
console.log('demonstration checks passed');
if (args.includes('--ready')) {
  const c = contactReadiness(config);
  if (!c.ready) { console.error(`\nNOT READY TO DEPLOY:\n  ${c.why.join('\n  ')}`); process.exit(1); }
  console.log('contact route is ready; the rest of docs/site/DEMONSTRATION-DEPLOYMENT-CHECKLIST.md is still a manual, separately approved step');
}
