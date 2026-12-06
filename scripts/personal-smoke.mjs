// Actually starts the fictional Personal preview (the runbook's own command), waits for the real Astro + Pagefind build, requests pages, stops it
// with the stop command, and cleans up. Used by the Windows CI job; also a quick check on any machine.
// Usage: node scripts/personal-smoke.mjs [--home DIR] [--port N] [--timeout-s N]
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
const A = process.argv.slice(2), arg = (n, d) => (A.includes('--' + n) ? A[A.indexOf('--' + n) + 1] : d);
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), cli = join(root, 'scripts/personal.mjs');
const home = arg('home', join(mkdtempSync(join(tmpdir(), 'obs-smoke-')), 'preview')), port = Number(arg('port', 4399)), limit = Number(arg('timeout-s', 600)) * 1000;
const get = path => new Promise(res => { const r = http.get({ host: '127.0.0.1', port, path, headers: { host: `127.0.0.1:${port}` }, timeout: 5000 }, m => { const c = []; m.on('data', d => c.push(d)); m.on('end', () => res({ status: m.statusCode, text: Buffer.concat(c).toString('utf8') })); }); r.on('error', () => res(null)); r.on('timeout', () => { r.destroy(); res(null); }); });
const run = (...a) => spawnSync(process.execPath, [cli, ...a, '--home', home, '--port', String(port)], { encoding: 'utf8', timeout: 60000 });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const problems = [], t0 = Date.now();
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) problems.push(what); };

const child = spawn(process.execPath, [cli, 'demo', '--home', home, '--port', String(port)], { stdio: ['ignore', 'pipe', 'pipe'] });
let out = ''; child.stdout.on('data', d => (out += d)); child.stderr.on('data', d => (out += d));
const exited = new Promise(r => child.on('exit', c => r(c)));
try {
  for (let i = 0; i < 300 && !/is running/.test(out); i++) await sleep(100);
  check(/is running/.test(out) && out.includes(`http://127.0.0.1:${port}/`), 'startup message names the address');
  let gen = null; const t1 = Date.now();
  while (Date.now() - t0 < limit) { const r = await get('/api/state'); if (r && r.status === 200) { const j = JSON.parse(r.text); if (j.generation) { gen = j.generation; break; } if (j.error) { check(false, `build error: ${j.error} ${out.slice(-600)}`); break; } } await sleep(1000); }
  check(!!gen, `the site was built and is live (${Math.round((Date.now() - t1) / 1000)} s after the server started)`);
  if (gen) {
    for (const [p, re] of [['/', /Observable Personal[\s\S]*Fictional preview/], ['/latest/', /Latest/i], ['/subscriptions/', /Subscriptions/], ['/sources/', /Sources and health/], ['/live/', /Reading now/], ['/saved/', /Saved stories[\s\S]*Nothing saved yet/], ['/search/', /search/i]]) {
      const r = await get(p); check(!!r && r.status === 200 && re.test(r.text), `GET ${p} is 200 and looks right`);
    }
    const st = JSON.parse((await get('/api/state')).text); check(!!st.lastSuccessfulRefresh, 'the first refresh succeeded');
    check((await get('/..%5c..%5cstate%5cstore.json'))?.status === 400 || (await get('/..%5c..%5cstate%5cstore.json'))?.status === 404, 'a Windows-style traversal is refused');
    check((await get('/index.html:stream'))?.status === 400, 'an alternate-data-stream path is refused');
  }
  check(!/DEP0190|DeprecationWarning|shell option/i.test(out), 'the preview printed no Node deprecation warning (no shell is used to start npm)');
  const again = run('start'); check(/already running/.test(again.stdout), 'a second start says it is already running');
  const clean = run('clean'); check(clean.status !== 0 && existsSync(join(home, 'config')), 'clean refuses while the preview runs');
  const stop = run('stop'); check(/Stopping/.test(stop.stdout), 'stop asks the preview to shut down');
  const code = await Promise.race([exited, sleep(30000).then(() => 'timeout')]); check(code !== 'timeout', 'the preview process exited after stop');
  check((await get('/api/state')) === null, 'nothing answers on the port afterwards');
} finally { try { child.kill(); } catch { /* gone */ } }
const clean2 = run('clean'); check(clean2.status === 0 && !existsSync(home), 'clean removed the temporary preview data');
console.log(`smoke test finished in ${Math.round((Date.now() - t0) / 1000)} s with ${problems.length} problem(s)`);
process.exit(problems.length ? 1 : 0);
