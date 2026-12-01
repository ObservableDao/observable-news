// Writes provenance.json and dist-manifest.sha256 for a built dist directory (CI only; read-only; no network).
// Usage: node scripts/record-provenance.mjs <dist-dir> <out-dir>
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { distManifest, provenanceRecord } from '../src/site/provenance.mjs';

const [dist, out] = process.argv.slice(2);
if (!dist || !out) { console.error('usage: record-provenance.mjs <dist-dir> <out-dir>'); process.exit(2); }
const treeSha = execFileSync('git', ['rev-parse', 'HEAD^{tree}'], { encoding: 'utf8' }).trim();
const manifest = distManifest(dist);
const rec = provenanceRecord({ env: process.env, treeSha, manifest });
writeFileSync(join(out, 'dist-manifest.sha256'), manifest.text);
writeFileSync(join(out, 'provenance.json'), JSON.stringify(rec, null, 2) + '\n');
console.log(`provenance: commit ${rec.testedCommit} tree ${rec.testedTree} dist ${rec.dist.files} files, manifest ${rec.dist.manifestSha256.slice(0, 12)}`);
