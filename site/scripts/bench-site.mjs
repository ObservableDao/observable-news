// Times the real Astro build (architecture, "Benchmarks before commitments").
// Each run: snapshot (pipeline + rights + ranking + editions), astro build, Pagefind.
// Usage: node scripts/bench-site.mjs [--runs 20] [--scale]   (--scale: 2,000 items a day for 14 days)
import { execFileSync } from 'node:child_process';
import { readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cpus } from 'node:os';

const args = process.argv.slice(2);
const runs = args.includes('--runs') ? +args[args.indexOf('--runs') + 1] : 20;
const scale = args.includes('--scale');
const env = { ...process.env, ...(scale ? { OBS_SCALE: '1' } : {}), ASTRO_TELEMETRY_DISABLED: '1' };
const time = (cmd, a) => { const t = performance.now(); execFileSync(cmd, a, { env, stdio: ['ignore', 'ignore', 'inherit'] }); return (performance.now() - t) / 1000; };
const walk = d => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil(p / 100 * s.length) - 1)]; };
const stages = { snapshot: [], astro: [], pagefind: [], total: [] };
for (let i = 0; i < runs; i++) {
  const a = time('node', ['../scripts/build-site-data.mjs']);
  const b = time('npx', ['astro', 'build', '--silent']);
  const c = time('npx', ['pagefind', '--site', 'dist', '--silent']);
  stages.snapshot.push(a); stages.astro.push(b); stages.pagefind.push(c); stages.total.push(a + b + c);
  process.stdout.write(`run ${i + 1}/${runs}: ${(a + b + c).toFixed(1)} s\n`);
}
const files = walk('dist');
const out = {
  mode: scale ? 'scale: 2,000 items a day, 14 days' : 'synthetic preview fixtures', runs, cpus: cpus().length, node: process.version,
  files: files.length, htmlPages: files.filter(f => f.endsWith('.html')).length, pagefindFiles: files.filter(f => f.includes('/pagefind/')).length,
  megabytes: +(files.reduce((n, f) => n + statSync(f).size, 0) / 1e6).toFixed(2),
  seconds: Object.fromEntries(Object.entries(stages).map(([k, v]) => [k, { p50: +pct(v, 50).toFixed(2), p95: +pct(v, 95).toFixed(2), max: +Math.max(...v).toFixed(2) }])),
};
writeFileSync(`bench-${scale ? 'scale' : 'preview'}.json`, JSON.stringify(out, null, 2));
console.log(`BENCH ${JSON.stringify(out)}`);
