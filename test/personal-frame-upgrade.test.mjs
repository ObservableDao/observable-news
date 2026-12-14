// U1 corrections (14 December 2026), findings A and B: an existing home whose pages were made before this version's layout, and the bar's status
// when collection, the retrieval record, the attempt record or the page build fails, and when it recovers.
// Fictional sources, temporary homes and stand-in site builders only: nothing here reaches a publisher, and no genuine home is opened.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { performance } from 'node:perf_hooks';
import * as F from '../src/personal/app/frame.mjs';
import { PERSONAL_BAR, PERSONAL_JS, PERSONAL_CSS } from '../src/personal/app/patches.mjs';
import { startServer } from '../src/personal/app/server.mjs';
import { initPreviewHome, atomicWrite, readJson, rel, loadHealth, PREVIEW_PACK, PREVIEW_FEEDS } from '../src/personal/app/home.mjs';
import { previewTransport } from '../src/personal/app/feeds.mjs';
import { buildGeneration, currentGeneration, presentationRevision } from '../src/personal/app/build.mjs';
import { source, standingHome, fictionalNetwork } from './standing-refresh-support.mjs';
import { __startRealSessionForTests } from '../src/personal/app/real-session.mjs';
import { __runStandingForTests } from '../src/personal/app/real-run.mjs';
import { createTransportCore } from '../src/personal/app/real-transport.mjs';
import { FETCH_STATE_FILE } from '../src/personal/app/fetch-state.mjs';
import { readShellTemplate } from '../src/personal/app/shell.mjs';
import { installNetworkGuard } from '../src/personal/app/guard.mjs';
import { REPO_ROOT } from '../src/product/context.mjs';

installNetworkGuard();
const NOW = Date.parse('2026-12-05T12:00:00Z');

// ---- stand-in site builders ----
// `old`: pages as the layout before U1 made them (the earlier notice bar, /css/personal.css and /js/personal.js, no frame markers).
// `current`: pages carrying the frame, as the U1 layout does. Either can be made to fail at the Astro step.
const BAR_AS_BUILT = PERSONAL_BAR.split('---\n')[2].replace(/\{SYNTHETIC && [^\n]*\n/, '');
const OLD_BANNER = '<div class="pbar" role="region" aria-label="Observable Personal">\n<div class="wrap pbar-in">\n<strong class="pbar-id">Observable Personal</strong>\n<span class="pbar-status meta" data-personal-status role="status">Not refreshed yet</span>\n<span class="pbar-ctl"><button type="button" class="toggle" data-personal-refresh>Refresh</button></span>\n</div>\n</div>';
function runner(kind, { fail = () => false, count = { astro: 0 } } = {}) {
  return async (step, cwd) => {
    if (step === 'astro') count.astro++;
    if (fail(step)) throw Object.assign(new Error('deliberate failure'), { code: 'build-step-failed' });
    if (step === 'install') { mkdirSync(join(cwd, 'node_modules'), { recursive: true }); return; }
    const snap = JSON.parse(readFileSync(join(cwd, 'src/data/snapshot.json'), 'utf8'));
    if (step === 'astro') {
      const dist = join(cwd, 'dist'); mkdirSync(join(dist, 'latest'), { recursive: true }); mkdirSync(join(dist, '_astro'), { recursive: true });
      const body = (snap.items || []).map(i => `<p><a href="${i.url}">${i.title}</a></p>`).join('');
      const page = (t, b) => kind === 'old'
        ? `<!doctype html><html><head><title>${t}</title><link rel="stylesheet" href="/_astro/a.css"><link rel="stylesheet" href="/css/personal.css"><script src="/js/personal.js"></script></head><body><header>OLD LAYOUT</header>${OLD_BANNER}<main>${b}</main></body></html>`
        : `<!doctype html><html><head><title>${t}</title><link rel="stylesheet" href="/_astro/a.css"></head><body><header><span data-obs="today">Friday 11 December 2026</span>NEW LAYOUT</header>${BAR_AS_BUILT}<main>${b}</main></body></html>`;
      writeFileSync(join(dist, 'index.html'), page('Home', body)); writeFileSync(join(dist, 'latest/index.html'), page('Latest', body));
      writeFileSync(join(dist, '_astro/a.css'), 'body{margin:0}'); writeFileSync(join(dist, '404.html'), page('Not found', '<h1>Not found</h1>'));
    } else if (step === 'pagefind') { const d = join(cwd, 'dist/pagefind/index'); mkdirSync(d, { recursive: true }); writeFileSync(join(cwd, 'dist/pagefind/pagefind.js'), 'x'); writeFileSync(join(d, 'en.pf_index'), 'x'); }
  };
}
// A generation as the code before U1 recorded it: no presentation revision.
const makeOld = ctx => { const c = readJson(ctx, rel.current, null); delete c.presentation; atomicWrite(ctx, rel.current, c); };
// Every file of the home outside build/, with its bytes: retained stories, saved links, history, preferences, eligibility, approvals, retrieval record.
function kept(home) {
  const out = {}; const walk = d => { for (const n of readdirSync(d)) { const p = join(d, n), r = relative(home, p); if (r === 'build' || r.startsWith('build/')) continue; if (statSync(p).isDirectory()) walk(p); else out[r] = readFileSync(p, 'utf8'); } };
  walk(home); return out;
}
const get = (s, path) => new Promise((ok, bad) => { http.get({ host: '127.0.0.1', port: s.port, path, headers: { host: `127.0.0.1:${s.port}` } }, m => { const c = []; m.on('data', d => c.push(d)); m.on('end', () => ok({ status: m.statusCode, text: Buffer.concat(c).toString('utf8') })); }).on('error', bad); });
const post = (s, path, body = {}) => new Promise((ok, bad) => {
  const q = http.request({ host: '127.0.0.1', port: s.port, method: 'POST', path, headers: { host: `127.0.0.1:${s.port}`, origin: `http://127.0.0.1:${s.port}`, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', 'x-obs-token': s.token } }, m => { const c = []; m.on('data', d => c.push(d)); m.on('end', () => ok(JSON.parse(Buffer.concat(c).toString('utf8') || '{}'))); });
  q.on('error', bad); q.end(JSON.stringify(body));
});
const state = async s => JSON.parse((await get(s, '/api/state')).text);
const bars = html => (html.match(/class="pbar-status/g) || []).length;   // the frame, or the earlier notice bar (the Sources page has its own status paragraph)
const counting = count => (ctx, o) => { count.builds++; return buildGeneration(ctx, o); };

const pack = () => JSON.parse(readFileSync(PREVIEW_PACK, 'utf8')), feeds = () => JSON.parse(readFileSync(PREVIEW_FEEDS, 'utf8'));
async function oldPreviewHome() {
  const ctx = initPreviewHome(join(mkdtempSync(join(tmpdir(), 'obs-u1a-')), 'home'), { harness: true }), tr = previewTransport(pack(), feeds(), NOW);
  const s = await startServer(ctx, { transport: tr, now: () => NOW, runner: runner('old'), autoStart: false });
  await s.refresh(); await s.idle();
  const u = JSON.parse(readFileSync(join(ctx.home, rel.user), 'utf8')); const first = Object.keys(readJson(ctx, 'state/store.json', { items: {} }).items || {})[0];
  if (first) { u.saved = { ...(u.saved || {}), [first]: { at: new Date(NOW).toISOString() } }; atomicWrite(ctx, rel.user, u); }   // a saved link to keep
  await s.close(); makeOld(ctx);
  return { ctx, tr };
}

test('FR-U1-A1 a kept-stories home made before U1: opened, it is rebuilt once with the new layout from what is kept, with no request and nothing lost; reopening does not rebuild', async () => {
  const { ctx, tr } = await oldPreviewHome();
  const g0 = currentGeneration(ctx), before = kept(ctx.home), sent = tr.requests.length; assert.ok(!g0.presentation, 'no presentation revision recorded'); assert.ok(g0.itemCount > 0, 'stories are kept');
  const count = { builds: 0 }, now = NOW + 2 * 3600_000;
  let s = await startServer(ctx, { transport: tr, now: () => now, runner: runner('current'), builder: counting(count), autoStart: false });
  try {
    await s.idle();
    const g1 = currentGeneration(ctx);
    assert.equal(count.builds, 1, 'one rebuild'); assert.notEqual(g1.id, g0.id); assert.equal(g1.presentation, presentationRevision(REPO_ROOT)); assert.equal(g1.itemCount, g0.itemCount, 'every kept story is in the new pages');
    assert.equal(tr.requests.length, sent, 'no request'); assert.deepEqual(kept(ctx.home), before, 'retained stories, saved links, history, preferences, intervals and the attempt record are unchanged');
    for (const p of ['/', '/latest/', '/live/', '/sources/', '/saved/']) { const r = await get(s, p); assert.equal(r.status, 200, p); assert.match(r.text, /data-obs="status"/, p); assert.equal(bars(r.text), 1, `${p}: one bar`); assert.doesNotMatch(r.text, /OLD LAYOUT/, p); }
    assert.match((await get(s, '/')).text, /NEW LAYOUT/);
    const shell = readShellTemplate(ctx); assert.ok(shell && shell.includes('data-obs="status"'), 'the stored shell was cut from the new layout');
    for (const it of Object.values(readJson(ctx, 'state/store.json', { items: {} }).items)) assert.ok(!shell.includes(it.title), 'the stored shell stays content-free');
    assert.equal((await state(s)).frame.warn.length, 0);
  } finally { await s.close(); }
  s = await startServer(ctx, { transport: tr, now: () => now + 60_000, runner: runner('current'), builder: counting(count), autoStart: false });
  try { await s.idle(); for (let i = 0; i < 5; i++) await get(s, '/'); await s.idle(); assert.equal(count.builds, 1, 'reopening an up-to-date home does not rebuild'); } finally { await s.close(); }
});

test('FR-U1-A2 the upgrade build fails: the earlier pages stay, with the frame in place of the earlier bar; the failure is said; requests do not retry it; a Refresh does, and success clears it', async () => {
  const { ctx, tr } = await oldPreviewHome();
  const g0 = currentGeneration(ctx), count = { builds: 0 }, failing = { on: true }; let now = NOW + 2 * 3600_000;
  const s = await startServer(ctx, { transport: tr, now: () => now, runner: runner('current', { fail: st => st === 'astro' && failing.on }), builder: counting(count), autoStart: false });
  try {
    await s.idle(); assert.equal(count.builds, 1); assert.equal(currentGeneration(ctx).id, g0.id, 'the earlier pages stay live');
    const r = await get(s, '/'); assert.equal(r.status, 200); assert.match(r.text, /OLD LAYOUT/); assert.equal(bars(r.text), 1, 'the earlier bar is replaced, not doubled'); assert.match(r.text, /data-obs="status"/);
    assert.match(r.text, /href="\/_personal\/personal\.css"/); assert.match(r.text, /src="\/_personal\/personal\.js"/); assert.doesNotMatch(r.text, /"\/css\/personal\.css"|"\/js\/personal\.js"/);
    assert.equal((await get(s, '/_personal/personal.css')).text, PERSONAL_CSS); assert.equal((await get(s, '/_personal/personal.js')).text, PERSONAL_JS);
    let f = (await state(s)).frame; assert.equal(f.alert, true); assert.match(f.warn.join(' '), /^Pages not updated: the rebuild failed\. The pages shown were built .*\. Refresh or restart to try again\.$/); assert.match(r.text, /class="pbar-warn" data-obs="warn">Pages not updated/);
    for (let i = 0; i < 10; i++) { await get(s, '/'); await state(s); } await s.idle(); assert.equal(count.builds, 1, 'opening and polling do not retry the failed build');
    failing.on = false; now += 2 * 3600_000; await post(s, '/api/refresh'); await s.idle();
    assert.ok(count.builds >= 2); assert.equal(currentGeneration(ctx).presentation, presentationRevision(REPO_ROOT));
    f = (await state(s)).frame; assert.equal(f.warn.length, 0, JSON.stringify(f)); assert.match((await get(s, '/')).text, /NEW LAYOUT/);
  } finally { await s.close(); }
});

// ---- a standing session on the offline seam ----
async function session(h, net, clock, { runnerFn = runner('current'), count = { builds: 0 }, transportFactory = null, attemptWriter = null } = {}) {
  return __startRealSessionForTests(h.ctx, { standingEntry: (x, { pressedAt, ...o }) => __runStandingForTests(x, { ...o, now: () => clock.t, mono: () => performance.now(), pressedAtMono: pressedAt, transportFactory: transportFactory || (a => createTransportCore({ ...a, fetchImpl: net.fetchImpl })) }),
    runner: runnerFn, builder: counting(count), now: () => clock.t, log: () => {}, ...(attemptWriter ? { attemptWriter } : {}) });
}

test('FR-U1-A3 standing homes made before U1, reading-only and with retained stories: one rebuild with no request, every record unchanged, no rebuild on reopening', async () => {
  for (const retained of [false, true]) {
    const h = await standingHome([source('alpha', { host: retained ? 'news.example.org' : 'one.example', retained }), source('beta', { host: 'two.example' })]);
    const net = fictionalNetwork(), clock = { t: Date.now() + 1000 }, count = { builds: 0 };
    let s = await session(h, net, clock, { runnerFn: runner('old'), count });
    await s.idle(); await post(s, '/api/refresh'); await s.idle(); await s.close();
    makeOld(h.ctx); const g0 = currentGeneration(h.ctx), before = kept(h.home), sent = net.log.length, built = count.builds;
    clock.t += 10 * 60_000; s = await session(h, net, clock, { count });
    try {
      await s.idle();
      assert.equal(count.builds, built + 1, `${retained}: one rebuild`); assert.notEqual(currentGeneration(h.ctx).id, g0.id); assert.equal(currentGeneration(h.ctx).itemCount, g0.itemCount, 'retained stories kept');
      assert.equal(net.log.length, sent, 'no request'); assert.deepEqual(kept(h.home), before, 'approvals, eligibility, intervals, holds, back-offs, retained stories and the attempt record are unchanged');
      const r = await get(s, '/'); assert.match(r.text, /NEW LAYOUT/); assert.equal(bars(r.text), 1);
      const f = (await state(s)).frame; assert.equal(f.state, 'not-due', 'the intervals from the earlier Refresh still apply'); assert.match(f.key, /^Next eligible refresh/);
    } finally { await s.close(); }
    s = await session(h, net, clock, { count });
    try { await s.idle(); assert.equal(count.builds, built + 1, 'no rebuild on reopening'); } finally { await s.close(); }
  }
});

test('FR-U1-B1 collection succeeds and the page build fails: the bar says both, apart, and the later successful build clears the warning', async () => {
  const h = await standingHome([source('alpha', { host: 'news.example.org', retained: true })]);   // a real snapshot refuses .example links
  const net = fictionalNetwork(), clock = { t: Date.now() + 1000 }, failing = { on: false };
  const s = await session(h, net, clock, { runnerFn: runner('current', { fail: st => st === 'astro' && failing.on }) });
  try {
    await s.idle(); failing.on = true;
    const r = await post(s, '/api/refresh'); await s.idle();
    assert.equal(r.attempt.outcome, 'refreshed', 'the collection succeeded');
    let f = (await state(s)).frame;
    assert.equal(f.alert, true); assert.ok(f.warn.some(w => /^Pages not updated: the rebuild failed\./.test(w)), JSON.stringify(f));
    assert.ok(!f.warn.some(w => /unsuccessful|failed\.$/.test(w) && /Last attempt/.test(w)), 'the collection is not called a failure');
    assert.match([f.key, ...f.more].join(' '), /Refreshed 1 of 1 eligible source/);
    const page = (await get(s, '/')).text; assert.match(page, /class="pbar-warn" data-obs="warn">Pages not updated: the rebuild failed/);
    failing.on = false; await s.rebuild(); await s.idle();
    f = (await state(s)).frame; assert.equal(f.warn.length, 0, JSON.stringify(f) + JSON.stringify(s.session.buildProblem)); assert.equal(f.alert, false);
  } finally { await s.close(); }
});

test('FR-U1-B2 the retrieval record cannot be saved, after an earlier batch succeeded: the Refresh stops as before, the bar says so prominently, and a later successful Refresh clears it', async () => {
  const h = await standingHome([source('alpha', { host: 'one.example' }), source('beta', { host: 'two.example' })]);
  const net = fictionalNetwork(url => (url === 'https://two.example/feed.xml' && broken.on ? { status: 503, headers: { 'retry-after': '3600' } } : {}));
  const broken = { on: true };
  // alpha's origin goes first and is saved; beta's answer asks for a back-off, and saving that fails (the disk is full)
  const st0 = readJson(h.ctx, FETCH_STATE_FILE, null); st0.sources.alpha.lastRequestAt -= 3600_000; atomicWrite(h.ctx, FETCH_STATE_FILE, st0);
  const factory = args => net.factory({ ...args, update: fn => { const probe = args.read(); const before = JSON.stringify(probe.origins); fn(probe); if (broken.on && JSON.stringify(probe.origins) !== before && Object.values(probe.origins).some(o => o.blockedUntil)) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }); return args.update(fn); } });
  const clock = { t: Date.now() + 1000 }; const s = await session(h, net, clock, { transportFactory: factory });
  try {
    await s.idle(); const r = await post(s, '/api/refresh'); await s.idle();
    assert.equal(r.attempt.reason, 'retrieval-state-write-failed', JSON.stringify(r.attempt)); assert.ok(r.attempt.counts.read >= 1, 'the earlier batch was read');
    assert.match(F.attemptWords(r.attempt), /Stopped early: the retrieval record on this computer could not be saved, so nothing more was requested/);
    let f = (await state(s)).frame; assert.equal(f.alert, true); assert.match(f.warn[0], /Refreshed 1 of 2 eligible sources; 1 failed\. Stopped early: the retrieval record on this computer could not be saved, so nothing more was requested\.$/, JSON.stringify(f));
    assert.equal(loadHealth(h.ctx).lastRefreshAttempt.reason, 'retrieval-state-write-failed', 'the record says why');
    const sent = net.log.length; for (let i = 0; i < 10; i++) await state(s); await new Promise(x => setTimeout(x, 200)); assert.equal(net.log.length, sent, 'no automatic recovery request');
    broken.on = false; clock.t += 2 * 3600_000; const r2 = await post(s, '/api/refresh'); await s.idle();
    assert.equal(r2.attempt.reason, undefined); f = (await state(s)).frame; assert.ok(!f.warn.some(w => /could not be saved/.test(w)), JSON.stringify(f));
  } finally { await s.close(); }
});

test('FR-U1-B3 the attempt record cannot be saved: the bar shows THIS attempt, says it was not recorded, keeps the success honest; after a restart the older record is not shown as the latest', async () => {
  const h = await standingHome([source('alpha', { host: 'one.example' })]);
  const net = fictionalNetwork(), clock = { t: Date.now() + 1000 };
  let s = await session(h, net, clock);
  await s.idle(); await post(s, '/api/refresh'); await s.idle(); const first = loadHealth(h.ctx).lastRefreshAttempt; await s.close();
  clock.t += 2 * 3600_000;
  s = await session(h, net, clock, { attemptWriter: () => { throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }); } });
  try {
    await s.idle(); const r = await post(s, '/api/refresh'); await s.idle();
    assert.equal(r.attempt.outcome, 'refreshed', 'a successful collection stays a success');
    assert.deepEqual(loadHealth(h.ctx).lastRefreshAttempt, first, 'the saved record is the earlier one');
    const f = (await state(s)).frame; assert.equal(f.alert, false); assert.ok(f.more.includes('This attempt could not be recorded on this computer: it is shown here until Observable Personal closes.'), JSON.stringify(f));
    assert.doesNotMatch(F.subHtml(f), new RegExp(F.clockTime(Date.parse(first.at)).replace(':', '\\:') + ' [GB]'), 'the earlier attempt is not shown');
    assert.doesNotMatch(F.subHtml(f), /unsuccessful/i);
  } finally { await s.close(); }
  s = await session(h, net, clock);
  try {
    await s.idle(); const f = (await state(s)).frame, h2 = loadHealth(h.ctx);
    assert.ok(Date.parse(h2.lastSuccessfulRefresh) > Date.parse(first.at) + 60_000, 'the last success is the newer one');
    assert.doesNotMatch(F.subHtml(f), /Last attempt:/, `the older saved attempt is not shown as the latest (${F.subHtml(f)})`);
    assert.match(F.subHtml(f), new RegExp(`Last successful refresh: today, ${F.clockTime(Date.parse(h2.lastSuccessfulRefresh))}`));
  } finally { await s.close(); }
});

test('FR-U1-B4 a refusal, a not-due press, cancellation and an early stop: what is a warning and what is not; one live region, no doubled status', () => {
  const now = Date.parse('2026-12-13T02:15:00Z'), success = '2026-12-13T01:55:00Z';
  const rd = F.readinessFrom({ a: { state: 'not-due', until: '2026-12-13T02:55:00Z' } }, { kind: 'standing' });
  const a = (o, extra = {}) => F.attemptRecord({ at: now - 5 * 60_000, counts: { read: 0, notDue: 0, failed: 0, deferred: 0, held: 0, blocked: 0, cancelled: 0, ...o }, ...extra });
  const v = o => F.frameView({ now, lastSuccess: success, readiness: rd, ...o });
  const refused = v({ attempt: F.attemptRecord({ at: now - 60_000, refused: 'collection-lock-ambiguous' }) }); assert.equal(refused.alert, true); assert.match(refused.warn[0], /Refresh did not run/);
  const notDue = v({ attempt: a({ notDue: 1 }) }); assert.equal(notDue.alert, false); assert.deepEqual(notDue.warn, []);
  const cancelled = v({ attempt: a({ read: 1, cancelled: 1 }) }); assert.equal(cancelled.alert, false); assert.deepEqual(cancelled.warn, []);
  const stopped = v({ attempt: a({ read: 1, deferred: 1 }, { reason: 'refresh-deadline' }) }); assert.equal(stopped.alert, true); assert.match(stopped.warn[0], /Stopped early: /);
  const deferredOnly = v({ attempt: a({ read: 1, deferred: 1 }) }); assert.equal(deferredOnly.alert, false);
  // the old status paragraph on Sources and the frame say the same thing from the same record; the bar is the one live region on a page
  assert.equal((BAR_AS_BUILT.match(/role="status"/g) || []).length, 1); assert.match(PERSONAL_JS, /renderFrame/);
  assert.doesNotMatch(PERSONAL_JS, /needs attention/, 'the page status no longer adds its own count of problems');
});
