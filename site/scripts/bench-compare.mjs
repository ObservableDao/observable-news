// Same-runner A/B build benchmark: base (target branch) against head (this change).
//
// Why this exists. Absolute build times on shared GitHub runners vary by up to 2x between
// jobs running identical code (the same full-volume build has been measured at 21.8 s and at
// 42 s). A fixed seconds figure therefore cannot enforce a budget. This script times both trees
// on the SAME machine, interleaved (A B, B A, A B ...) so drift hits both equally, with the same
// stages and timing boundaries as bench-site.mjs, and enforces a RELATIVE budget.
//
// Usage: node site/scripts/bench-compare.mjs --base <worktree> --head <worktree>
//        [--runs 5] [--scale] [--budget 10] [--warn 7] [--out bench-compare.json]
// Each tree must already have its dependencies installed (npm ci in <tree>/site).
// Exit code 1 when head exceeds the budget; the budget is never raised by this script.
import { execFileSync } from 'node:child_process';
import { readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { cpus } from 'node:os';

const args = process.argv.slice(2);
const opt = (name, dflt) => (args.includes(name) ? args[args.indexOf(name) + 1] : dflt);
const base = resolve(opt('--base'));
const head = resolve(opt('--head'));
const runs = +opt('--runs', 5);
const budgetPct = +opt('--budget', 10);
const warnPct = +opt('--warn', 0); // 0 = off. Over this but within the budget: reported, not failed.
const out = opt('--out', 'bench-compare.json');
const scale = args.includes('--scale');
if (!opt('--base') || !opt('--head')) { console.error('need --base and --head'); process.exit(2); }

const env = { ...process.env, ...(scale ? { OBS_SCALE: '1' } : {}), ASTRO_TELEMETRY_DISABLED: '1' };
const time = (cwd, cmd, a) => {
  const t = performance.now();
  execFileSync(cmd, a, { cwd, env, stdio: ['ignore', 'ignore', 'inherit'] });
  return (performance.now() - t) / 1000;
};
const walk = d => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil(p / 100 * s.length) - 1)]; };
const r2 = n => +n.toFixed(2);

const trees = { base: join(base, 'site'), head: join(head, 'site') };
const stages = () => ({ snapshot: [], astro: [], pagefind: [], total: [], check: [] });
const data = { base: stages(), head: stages() };

function once(name) {
  const cwd = trees[name];
  const a = time(cwd, 'node', ['../scripts/build-site-data.mjs']);
  const b = time(cwd, 'npx', ['astro', 'build', '--silent']);
  const c = time(cwd, 'npx', ['pagefind', '--site', 'dist', '--silent']);
  // Integrity check timed on its own, outside the build total (as in the workflow).
  const d = time(cwd, 'node', ['scripts/check-dist.mjs', 'dist']);
  const s = data[name];
  s.snapshot.push(a); s.astro.push(b); s.pagefind.push(c); s.total.push(a + b + c); s.check.push(d);
  process.stdout.write(`  ${name}: snapshot ${a.toFixed(1)} + astro ${b.toFixed(1)} + pagefind ${c.toFixed(1)} = ${(a + b + c).toFixed(1)} s, check ${d.toFixed(1)} s\n`);
}

for (let i = 0; i < runs; i++) {
  process.stdout.write(`pair ${i + 1}/${runs}\n`);
  for (const name of (i % 2 === 0 ? ['base', 'head'] : ['head', 'base'])) once(name);
}

const summary = {};
for (const name of ['base', 'head']) {
  const files = walk(join(trees[name], 'dist'));
  summary[name] = {
    files: files.length,
    htmlPages: files.filter(f => f.endsWith('.html')).length,
    pagefindFiles: files.filter(f => f.includes('/pagefind/')).length,
    megabytes: +(files.reduce((n, f) => n + statSync(f).size, 0) / 1e6).toFixed(2),
    seconds: Object.fromEntries(Object.entries(data[name]).map(([k, v]) => [k, {
      runs: v.map(r2), p50: r2(pct(v, 50)), p95: r2(pct(v, 95)), max: r2(Math.max(...v)),
    }])),
  };
}
const ratio = (k, p) => summary.head.seconds[k][p] / summary.base.seconds[k][p];
const deltas = Object.fromEntries(['snapshot', 'astro', 'pagefind', 'total', 'check'].map(k => [k, {
  p50: `${((ratio(k, 'p50') - 1) * 100).toFixed(1)}%`, p95: `${((ratio(k, 'p95') - 1) * 100).toFixed(1)}%`,
}]));

const limit = 1 + budgetPct / 100;
const failures = [];
const warnings = [];
if (warnPct > 0) for (const p of ['p50', 'p95']) if (ratio('total', p) > 1 + warnPct / 100 && ratio('total', p) <= limit) warnings.push(`total ${p} ${deltas.total[p]} is above the +${warnPct}% warning line`);
if (ratio('total', 'p50') > limit) failures.push(`total p50 ${deltas.total.p50} exceeds +${budgetPct}%`);
if (ratio('total', 'p95') > limit) failures.push(`total p95 ${deltas.total.p95} exceeds +${budgetPct}%`);
// Absolute ceiling from the architecture: build, checks and deploy within 6 minutes.
if (summary.head.seconds.total.p95 + summary.head.seconds.check.p95 > 360) failures.push('head build + checks exceed 6 minutes');

const result = {
  mode: scale ? 'scale: 2,000 items a day, 14 days' : 'synthetic preview fixtures',
  runs, cpus: cpus().length, node: process.version, interleaved: true,
  budget: `head total p50 and p95 each at most +${budgetPct}% of base on the same runner; build + checks at most 360 s`,
  note: runs < 20 ? `With ${runs} runs per tree p95 is the slowest run; read it with p50.` : undefined,
  base: summary.base, head: summary.head, deltas, pass: failures.length === 0, failures, warnings,
};
writeFileSync(out, JSON.stringify(result, null, 2));
console.log(`COMPARE ${JSON.stringify({ deltas, pass: result.pass, failures, warnings })}`);
process.exit(result.pass ? 0 : 1);
