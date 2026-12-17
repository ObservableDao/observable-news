// Shared support for the standing Refresh tests (not itself a test file): fictional live-shaped sources, a real harness home with standing
// approvals granted on genuine-format trial evidence, and an in-process fictional network whose latency, stalls and answers run on SIMULATED time
// (node:test mock timers drive setTimeout and Date, so the shared fetcher's own 20 s time limit, the transport's spacing waits and the Refresh
// deadline all run on the same simulated clock). Nothing here opens a socket.
import { mock } from 'node:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { main, PLAN_FILE } from '../src/personal/app/cli-real.mjs';
import { openHome, readJson } from '../src/personal/app/home.mjs';
import { createTransportCore } from '../src/personal/app/real-transport.mjs';
import { __executeWithTransportFactory, __runStandingForTests } from '../src/personal/app/real-run.mjs';

const conf = (o = {}) => ({ status: 'confirmed', basis: 'published-guidelines', clause: 'Fictional clause.', reviewedAt: '2026-10-01', ...o }), pend = () => ({ status: 'pending', basis: 'none', clause: '' });
export function source(id, { host = `${id}.example`, path = 'feed.xml', requirement = 'product-only', retained = false } = {}) {
  return { id, name: `Fictional ${id}`, ownerGroup: id, sourceType: 'institution', sections: ['world'], homepage: `https://${host}/`,
    permissions: { 'read-display': conf(), fetch: conf(), transient: conf(), store: retained ? conf() : pend(), excerpt: pend(), categorise: pend(), group: pend(), analyse: pend(), images: pend() },
    scope: { feedUrls: [`https://${host}/${path}`], linkHosts: [host], minRefreshMinutes: 60, ...(retained ? { maxRetentionDays: 7 } : {}), attribution: [`Source: Fictional ${id}`], conditions: ['Fictional condition.'],
      itemRestrictions: { mode: 'none-declared', basis: 'fictional review note' }, identification: { requirement, basis: 'fictional identification basis', reviewedAt: '2026-10-01' } },
    evidence: { termsArchive: { status: 'archived', sha256: 'a'.repeat(64), url: `https://${host}/terms`, retrievedAt: '2026-10-01' }, writtenPermission: { status: 'not-requested' } } };
}
export const configOf = sources => ({ product: 'personal', kind: 'personal-permissions', version: 1, fictional: false, homeId: 'a'.repeat(24), sources });
export function proposalFile(dir, sources, name = `p-${Math.random().toString(16).slice(2)}.json`) {
  const urls = sources.map(s => s.scope.feedUrls[0]), f = join(dir, name);
  writeFileSync(f, JSON.stringify({ product: 'personal', kind: 'proposed-inactive-real-configuration', version: 1, configuration: configOf(sources),
    firstRunPlan: { version: 1, homeId: 'x', createdAt: 'x', expiresAt: 'x', sources: sources.map(s => ({ sourceId: s.id, feedUrl: s.scope.feedUrls[0], minIntervalMinutes: 60 })),
      limits: { maxBytes: 2_097_152, timeoutMs: 20_000, maxRedirects: 0, maxRequests: Math.min(100, urls.length + new Set(urls.map(u => new URL(u).origin)).size), defaultBackoffMinutes: 60, globalMinSpacingMs: 2000, originBatchMinutes: 60 } } }));
  return f;
}
export const cli = async (argv, { now = Date.now(), ask = async () => '' } = {}) => { const lines = []; const r = await main(argv, { env: {}, out: s => lines.push(s), now: () => now, harness: true, ask }); return { r, text: lines.join('\n') }; };

// ---- an in-process fictional network ----
// routes(url) -> { status = 200, latencyMs = 100, stall = false, type, body, headers }. Robots.txt answers 404 by default.
export function fictionalNetwork(routes = () => ({})) {
  const log = [];
  const rss = host => `<?xml version="1.0"?><rss version="2.0"><channel><title>F</title><item><title>Fictional story from ${host}</title><link>https://${host}/s1</link><pubDate>${new Date(Date.now() - 60_000).toUTCString()}</pubDate></item></channel></rss>`;
  const fetchImpl = (url, { headers = {}, signal } = {}) => new Promise((resolve, reject) => {
    const u = new URL(url), r = { status: u.pathname === '/robots.txt' ? 404 : 200, latencyMs: 100, ...(routes(url) || {}) };
    const entry = { url, host: u.host, path: u.pathname, at: Date.now(), mono: typeof net.mono === 'function' ? net.mono() : null, ua: headers['User-Agent'] || headers['user-agent'] || null, answeredAt: null, aborted: false };
    log.push(entry);
    const abortErr = () => Object.assign(new Error('The operation was aborted'), { name: 'AbortError', code: 'ABORT_ERR' });
    if (signal && signal.aborted) { entry.aborted = true; return reject(abortErr()); }
    let done = false;
    const onAbort = () => { if (done) return; entry.aborted = true; done = true; reject(abortErr()); };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    setTimeout(() => {
      if (done) return; done = true; entry.answeredAt = Date.now();
      const body = r.stall ? (async function* () { yield Buffer.from('<rss version="2.0"><channel>'); await new Promise((_, rej) => { if (signal) signal.addEventListener('abort', () => { entry.aborted = true; rej(abortErr()); }, { once: true }); }); })()
        : (async function* () { yield Buffer.from(r.body !== undefined ? r.body : (r.status === 200 ? rss(u.hostname) : '')); })();
      const h = { 'content-type': r.type || (u.pathname === '/robots.txt' ? 'text/plain' : 'application/rss+xml'), ...(r.headers || {}) };
      resolve({ status: r.status, headers: { get: k => (h[k.toLowerCase()] === undefined ? null : String(h[k.toLowerCase()])) }, body });
    }, r.latencyMs);
  });
  const net = { log, fetchImpl, mono: null, factory: a => createTransportCore({ ...a, fetchImpl }) };
  return net;
}

// Run one standing Refresh on SIMULATED time: mock timers drive setTimeout and Date; the loop advances them in 5 ms steps while real promise steps run
// between. `elapsed` (the steps taken) is the simulated MONOTONIC clock: it is what the seam's `mono` reads. `wallOffset()` moves the wall clock the
// run reads on its own, as setting the computer's clock would (timers, like real ones, are not affected). Simulated time only moves forward across the Refreshes of one process.
let simulatedUntil = 0;
// The wall-clock moment the next simulated Refresh starts at (simulateStanding's T0), so a test can compare readiness with that Refresh at the same moment.
export const nextSimulatedStart = (after = 60_000) => Math.max(Date.now(), simulatedUntil + after);
export async function simulateStanding(ctx, net, { budget, onBatch, registerAbort, signal, during, after = 60_000, pressedBeforeMs = 0, transportFactory, wallOffset = () => 0, onlyApprovals = null } = {}) {
  const T0 = Math.max(Date.now(), simulatedUntil + after);
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: T0 });
  const marks = { batches: [] };
  let elapsed = 0; net.mono = () => elapsed;
  try {
    let done = false, out, err;
    const p = __runStandingForTests(ctx, { now: () => Date.now() + wallOffset(), mono: () => elapsed, pressedAtMono: -pressedBeforeMs, transportFactory: transportFactory || net.factory, budget, signal, registerAbort, onlyApprovals,
      onBatch: async res => { marks.batches.push({ at: elapsed, origin: res.standing.origin, sources: res.sources, transient: res.takeTransient().length, stored: res.retainedCount, res }); if (onBatch) await onBatch(res); } })
      .then(r => { out = r; }, e => { err = e; }).finally(() => { done = true; });
    while (!done) {
      await new Promise(r => setImmediate(r));
      if (during) await during(elapsed);
      mock.timers.tick(5); elapsed += 5;
      if (elapsed > 600_000) throw new Error('simulated Refresh did not end within 10 simulated minutes');
    }
    await p;
    simulatedUntil = Math.max(Date.now(), T0 + elapsed);
    if (err) throw err;
    return { out, marks, T0, log: net.log.map(e => ({ ...e, t: e.mono !== null ? e.mono : e.at - T0, end: e.answeredAt === null ? null : e.answeredAt - T0 })) };
  } finally { mock.timers.reset(); net.mono = null; }
}

// ---- a harness home with standing approvals ----
// The trial evidence is made by the single-use trial's own logic (plan, approve, the run entry's offline seam) at `trialAt`, against the same
// fictional network answering at once, on a clock that moves with the spacing waits. Then eligibility is recorded and each source granted.
export async function standingHome(sources, { trialAt = Date.now() - 3 * 3600_000, grant = sources.map(s => s.id), identify = ['--contact-route-monitored', 'no', '--contact-url', 'https://project-info.example.org/about'], routes } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'obs-standing-refresh-')), home = join(dir, 'personal');
  await cli(['init', '--home', home], { now: trialAt });
  await cli(['configure', '--home', home, '--file', proposalFile(dir, sources)], { now: trialAt });
  await cli(['identify', '--home', home, ...identify], { now: trialAt });
  const ctx = openHome(home), net = fictionalNetwork(routes);
  // One trial per group of at most 20 sources sharing an identification requirement (a trial never mixes them).
  const groups = new Map(); for (const s of sources) { const k = s.scope.identification.requirement; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(s); }
  let t = trialAt;
  for (const list of groups.values()) for (let i = 0; i < list.length; i += 20) {
    const part = list.slice(i, i + 20);
    const p = await cli(['plan', '--home', home, '--file', proposalFile(dir, part)], { now: t });
    await cli(['approve', '--home', home, '--hash', p.r.hash], { now: t });
    const saved = readJson(ctx, PLAN_FILE, null); let c = t + 60_000;
    await __executeWithTransportFactory(ctx, { plan: saved.plan, nonce: saved.nonce, now: () => c }, a => createTransportCore({ ...a, fetchImpl: (u, o) => { const q = net.fetchImpl(u, o); return q; }, sleep: async ms => { c += ms; } }));
    t = c + 61 * 60_000;
  }
  for (const s of sources) await cli(['eligibility', '--home', home, '--record', '--source', s.id], { now: t });
  for (const id of grant) { const g = await cli(['grant', '--home', home, '--source', id], { now: t, ask: async () => id }); if (!g.r.recorded) throw new Error(`grant ${id} failed: ${g.text}`); }
  return { dir, home, ctx };
}

// A stand-in site builder for session tests (as in the real-session tests): no npm, no network.
import { mkdirSync, readFileSync as readF } from 'node:fs';
// `beforeAstro`: an optional async hook awaited before the (fake) Astro step, so a test can hold a build while it runs.
export function fakeRunner({ beforeAstro = null } = {}) {
  return async (step, cwd) => {
    if (step === 'install') { mkdirSync(join(cwd, 'node_modules'), { recursive: true }); return; }
    if (step === 'astro' && beforeAstro) await beforeAstro();
    const snap = JSON.parse(readF(join(cwd, 'src/data/snapshot.json'), 'utf8'));
    if (step === 'astro') {
      const dist = join(cwd, 'dist'); mkdirSync(join(dist, 'latest'), { recursive: true }); mkdirSync(join(dist, '_astro'), { recursive: true });
      const body = (snap.items || []).map(i => `<p><a href="${i.url}">${i.title}</a></p>`).join('');
      for (const f of ['index.html', 'latest/index.html']) writeFileSync(join(dist, f), `<!doctype html><html><head><title>Home</title></head><body><main>${body}</main></body></html>`);
      writeFileSync(join(dist, '_astro/a.css'), 'body{margin:0}');
      writeFileSync(join(dist, '404.html'), '<!doctype html><html><head><title>Not found</title><link rel="stylesheet" href="/_astro/a.css"></head><body><nav><a href="/">Front page</a></nav><main><h1>Not found</h1></main></body></html>');
    } else if (step === 'pagefind') { const d = join(cwd, 'dist/pagefind/index'); mkdirSync(d, { recursive: true }); writeFileSync(join(cwd, 'dist/pagefind/pagefind.js'), 'x'); writeFileSync(join(d, 'en.pf_index'), 'x'); }
  };
}
