// Refresh on open (15 December 2026): the acceptance tests of the proposal (RO-1 to RO-13), at the command line and in the actual session on the
// offline seams. Gates (RO-5) are also covered by the FR-U1-D tests, which run with the trigger "open" as well (personal-frame-readiness.test.mjs).
// The browser checks are in refresh-on-open-browser-support.mjs (run with the actual build by personal-real-build.test.mjs RB-ROO).
// Fictional sources, temporary homes and in-process fictional servers only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { source, standingHome, fictionalNetwork, cli } from './standing-refresh-support.mjs';
import { startCli, req, until } from './refresh-on-open-support.mjs';
import { REFRESH_ON_OPEN_FILE, readRefreshOnOpen, refreshOnOpenStatus } from '../src/personal/app/refresh-on-open.mjs';
import { loadHealth, atomicWrite } from '../src/personal/app/home.mjs';
import { readLedger, prepareGrant, confirmGrant } from '../src/personal/app/standing-ledger.mjs';
import { inspectCollectionLock } from '../src/personal/app/collection-lock.mjs';
import { FETCH_STATE_FILE, readFetchState } from '../src/personal/app/fetch-state.mjs';
import { attemptWords } from '../src/personal/app/frame.mjs';
import { installNetworkGuard } from '../src/personal/app/guard.mjs';

installNetworkGuard();
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const NAV = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', 'sec-fetch-user': '?1', 'sec-fetch-site': 'none' };
const two = (o = {}) => standingHome([source('alpha', { host: 'one.example' }), source('beta', { host: 'two.example' })], o);
const enable = h => cli(['refresh-on-open', '--home', h.home, '--enable'], { ask: async () => 'enable' });
const feedsAsked = net => net.log.filter(e => e.path !== '/robots.txt').map(e => e.host).sort();
const attempt = h => loadHealth(h.ctx).lastRefreshAttempt || null;
const state = async s => JSON.parse((await req(s, '/api/state')).text);
const currentIds = h => readLedger(h.ctx).ledger.approvals.filter(r => r.supersededBy === null && r.state === 'active').map(r => r.id).sort();

test('RO-1 default off: an existing home, a new one, and a missing, empty or malformed setting all start with no request and no attempt', async () => {
  const h = await two(), before = attempt(h), ok = currentIds(h);
  assert.equal(readRefreshOnOpen(h.ctx).state, 'off', 'no setting is created by init, configure, identify, eligibility or grant');
  const cases = [['absent', null], ['empty', ''], ['not JSON', '{'], ['an array', '[]'], ['null', 'null'],
    ['an extra field', JSON.stringify({ enabledAt: new Date().toISOString(), confirmedApprovals: ok, scheduler: true })],
    ['a missing field', JSON.stringify({ enabledAt: new Date().toISOString() })], ['an id that is not an approval id', JSON.stringify({ enabledAt: new Date().toISOString(), confirmedApprovals: ['alpha'] })],
    ['a date that is not a date', JSON.stringify({ enabledAt: 'today', confirmedApprovals: ok })], ['a repeated id', JSON.stringify({ enabledAt: new Date().toISOString(), confirmedApprovals: [ok[0], ok[0]] })]];
  for (const [name, content] of cases) {
    if (content !== null) writeFileSync(join(h.home, REFRESH_ON_OPEN_FILE), content);
    assert.equal(readRefreshOnOpen(h.ctx).state, content === null ? 'off' : 'unreadable', name);
    const net = fictionalNetwork(), st = await startCli(h, net);
    try {
      const o = await st.opening; await st.s.idle(); await new Promise(r => setTimeout(r, 200));
      assert.equal(net.log.length, 0, `${name}: nothing requested`); assert.deepEqual(attempt(h), before, `${name}: no attempt recorded`);
      assert.equal(o.status, content === null ? 'off' : 'unreadable', name);
      assert.match(st.text, content === null ? /^Refresh on open: off\.$/m : /^Refresh on open: off \(its setting could not be read\)\.$/m, name);
      const roo = (await state(st.s)).frame.roo;
      assert.match(roo.text, content === null ? /^Refresh on open: off\. Nothing is collected until you press Refresh\.$/ : /^Refresh on open: off, because its setting could not be read\./, name);
      assert.equal(roo.canTurnOff, content !== null, `${name}: an unreadable record can be removed from the page`);
    } finally { await st.down(); }
  }
  // A new home (configured and identified, nothing granted) and one with approvals but no setting: the same.
  const fresh = await standingHome([source('gamma', { host: 'three.example' })], { grant: [] });
  const net = fictionalNetwork(), st = await startCli(fresh, net);
  try { assert.equal((await st.opening).status, 'off'); await st.s.idle(); assert.equal(net.log.length, 0); assert.equal(attempt(fresh), null); } finally { await st.down(); }
});

test('RO-2 enabling: a typed confirmation that lists every approval it covers; a wrong entry records nothing; no page or request can turn it on', async () => {
  const none = await standingHome([source('gamma', { host: 'three.example' })], { grant: [] });
  const refusedEmpty = await enable(none);
  assert.equal(refusedEmpty.r.recorded, false); assert.match(refusedEmpty.text, /No subscribed source has an active standing approval/); assert.equal(existsSync(join(none.home, REFRESH_ON_OPEN_FILE)), false);
  const h = await two(), { ledger } = readLedger(h.ctx);
  const wrong = await cli(['refresh-on-open', '--home', h.home, '--enable'], { ask: async () => 'yes' });
  assert.equal(wrong.r.recorded, false); assert.match(wrong.text, /Cancelled\. Nothing was recorded\./); assert.equal(existsSync(join(h.home, REFRESH_ON_OPEN_FILE)), false, 'a wrong entry records nothing');
  for (const r of ledger.approvals.filter(x => x.supersededBy === null)) assert.ok(wrong.text.includes(`  ${r.sourceId}: standing approval ${r.id}, scope code `), `the confirmation lists ${r.sourceId}`);
  assert.match(wrong.text, /counts as one press of Refresh, made once at the start of that session/); assert.match(wrong.text, /Nothing is retried and nothing is collected later on its own/);
  assert.match(wrong.text, /passage of time never start collection/); assert.match(wrong.text, /A trial session never collects on its own/); assert.match(wrong.text, /start --no-refresh/); assert.match(wrong.text, /refresh-on-open --disable/);
  const right = await enable(h);
  assert.equal(right.r.recorded, true, right.text); assert.match(right.text, /Refresh on open is on, for 2 standing approvals\. From the next start/);
  const rec = JSON.parse(readFileSync(join(h.home, REFRESH_ON_OPEN_FILE), 'utf8'));
  assert.deepEqual(Object.keys(rec).sort(), ['confirmedApprovals', 'enabledAt'], 'the record holds exactly enabledAt and the confirmed approval ids');
  assert.deepEqual(rec.confirmedApprovals.slice().sort(), currentIds(h));
  const shown = await cli(['refresh-on-open', '--home', h.home]); assert.match(shown.text, /on, for 2 sources: alpha, beta/); assert.deepEqual(JSON.parse(readFileSync(join(h.home, REFRESH_ON_OPEN_FILE), 'utf8')), rec, 'showing it writes nothing');
  // The page: no route turns it on, the only route turns it off and needs the session token; a GET changes nothing.
  writeFileSync(join(h.home, REFRESH_ON_OPEN_FILE), JSON.stringify(rec));
  const net = fictionalNetwork(), st = await startCli(h, net, ['--no-refresh']);
  try {
    for (const p of ['/api/refresh-on-open/enable', '/api/refresh-on-open', '/api/refresh-on-open/on', '/api/refresh-on-open/confirm']) assert.equal((await req(st.s, p, { method: 'POST', body: { confirmedApprovals: currentIds(h) } })).status, 404, p);
    assert.equal((await req(st.s, '/api/refresh-on-open/disable', { method: 'POST', body: {}, token: false })).status, 403, 'turning off needs the session token');
    assert.notEqual((await req(st.s, '/api/refresh-on-open/disable')).status, 200, 'a GET is not a change');
    assert.deepEqual(JSON.parse(readFileSync(join(h.home, REFRESH_ON_OPEN_FILE), 'utf8')), rec, 'nothing was changed by any of these');
    for (const p of ['/', '/sources/', '/live/']) { const t = (await req(st.s, p, { headers: NAV })).text; assert.doesNotMatch(t, /Turn on|data-roo-on|refresh-on-open\/enable/, `${p}: no control turns it on`); }
    assert.equal(net.log.length, 0);
  } finally { await st.down(); }
  // A record cannot be turned on for a preview home.
  await assert.rejects(cli(['refresh-on-open', '--home', mkdtempSync(join(tmpdir(), 'obs-roo-none-')), '--enable'], { ask: async () => 'enable' }));
});

test('RO-3 one Refresh per session: start makes exactly one standing Refresh with every gate; reloads, navigation, polls, tabs and a second window add nothing', async () => {
  const h = await two(); await enable(h);
  const net = fictionalNetwork(), st = await startCli(h, net);
  try {
    assert.match(st.text, /^Refresh on open: collecting the sources that are due\.$/m);
    const o = await st.opening; await st.s.idle();
    assert.equal(o.status, 'ok', JSON.stringify(o)); assert.equal(net.log.length, 4, 'two feeds and two robots.txt, once');
    const a = attempt(h); assert.equal(a.trigger, 'open'); assert.equal(a.outcome, 'refreshed'); assert.equal(a.counts.read, 2);
    assert.match(st.text, /^Refresh on open: refreshed 2 of 2 eligible sources\.$/m, 'the command line says what it did');
    const s0 = await state(st.s); assert.match(s0.frame.roo.text, /^Refresh on open: on, for 2 sources\. Starting Observable counts as one press of Refresh; nothing is collected later on its own\. This session pressed Refresh once when it started\.$/);
    assert.ok(s0.frame.details.some(x => /Refresh on open: refreshed 2 of 2 eligible sources/.test(x)), 'Details says the opening Refresh collected');
    // Twenty page loads and reloads across five pages (as reloads, navigation and new tabs and windows make them), each with the status poll and a
    // Reading now update: no request.
    const paths = ['/', '/live/', '/sources/', '/saved/', '/latest/'];
    for (let i = 0; i < 20; i++) { assert.equal((await req(st.s, paths[i % 5], { headers: NAV })).status, 200); await req(st.s, '/api/state'); await req(st.s, `/api/reading-now?variant=${['lead', 'page', 'panel'][i % 3]}`); }
    await new Promise(r => setTimeout(r, 300)); await st.s.idle();
    assert.equal(net.log.length, 4, 'no page, reload, poll, tab or window started collection'); assert.deepEqual(attempt(h), a, 'and no other attempt was made');
    assert.equal((await st.s.openingRefresh()).status, 'already-used', 'the opening Refresh is made once per session'); assert.equal((await st.s.openingRefresh({ skip: true })).status, 'already-used');
    assert.equal(net.log.length, 4);
    // A press is still a press.
    const p = JSON.parse((await req(st.s, '/api/refresh', { method: 'POST', body: {} })).text); await st.s.idle();
    assert.equal(p.attempt.trigger, 'press'); assert.equal(p.attempt.outcome, 'not-due', 'inside the interval a press requests nothing either'); assert.equal(net.log.length, 4);
  } finally { await st.down(); }
});

test('RO-4 not due: a session started again within the interval makes its Refresh, requests nothing, and says that nothing was due', async () => {
  const h = await two(); await enable(h);
  const n1 = fictionalNetwork(), a = await startCli(h, n1); await a.opening; await a.s.idle(); await a.down(); assert.equal(n1.log.length, 4);
  const n2 = fictionalNetwork(), b = await startCli(h, n2);
  try {
    const o = await b.opening; await b.s.idle();
    assert.equal(n2.log.length, 0, 'nothing was due, so nothing was requested');
    const at = attempt(h); assert.equal(at.trigger, 'open'); assert.equal(at.outcome, 'not-due'); assert.equal(at.counts.notDue, 2);
    assert.equal(attemptWords(at), 'Refresh on open: no sources were due, so nothing was requested');
    assert.match(b.text, /^Refresh on open: no sources were due, so nothing was requested\.$/m);
    const f = (await state(b.s)).frame; assert.match(f.short, /^Nothing due until /, 'the bar says when the next one is due'); assert.ok(f.details.some(x => /Refresh on open: no sources were due/.test(x)));
    assert.equal(o.attempt.outcome, 'not-due');
  } finally { await b.down(); }
});

test('RO-5 every gate applies to the opening Refresh as to a press: a withdrawn approval and a held source are not requested (and FR-U1-D runs with the trigger "open")', async () => {
  const h = await standingHome([source('alpha', { host: 'one.example' }), source('beta', { host: 'two.example' }), source('gamma', { host: 'three.example' })]); await enable(h);
  await cli(['withdraw', '--home', h.home, '--source', 'beta']);
  const fs = readFetchState(h.ctx); fs.sources.gamma = { ...fs.sources.gamma, hold: { code: 'suspended-http-403', httpStatus: 403, at: new Date().toISOString() } }; atomicWrite(h.ctx, FETCH_STATE_FILE, fs);
  const net = fictionalNetwork(), st = await startCli(h, net);
  try {
    const o = await st.opening; await st.s.idle();
    assert.deepEqual(feedsAsked(net), ['one.example'], 'only the source every gate allows');
    assert.equal(o.outcomes.beta, undefined, 'a withdrawn approval is not covered, so beta is not part of the opening Refresh at all');
    assert.equal(o.outcomes.gamma.outcome, 'held', 'a covered source under a hold is held by the same gate as for a press');
    assert.match(st.text, /^Refresh on open: collecting the sources that are due\.$/m);
  } finally { await st.down(); }
});

test('RO-6 approvals since confirmation: one granted without the Refresh on open wording is not collected on open until confirmed again; one granted at the command line while it is on is', async () => {
  const h = await standingHome([source('alpha', { host: 'one.example' }), source('beta', { host: 'two.example' }), source('gamma', { host: 'three.example' })], { grant: ['alpha'] });
  await enable(h);
  // beta: recorded by the ledger directly (no grant text naming Refresh on open was shown), as an approval granted before this feature was.
  const p = prepareGrant(h.ctx, 'beta', { now: Date.now() }); await confirmGrant(h.ctx, p, 'beta', { now: Date.now() });
  // gamma: granted at the command line while Refresh on open is on; its text says so before the source id is typed.
  const g = await cli(['grant', '--home', h.home, '--source', 'gamma'], { ask: async () => 'gamma' });
  assert.match(g.text, /If you confirm, future refreshes you start may collect this source while its standing approval is active and its retrieval conditions are satisfied\. With Refresh on open turned on, starting Observable counts as starting one\. Refresh on open is on: confirming also lets starting Observable count as one Refresh for this source\.\n\nNothing is recorded yet\./);
  assert.match(g.text, /Refresh on open covers this approval\./); assert.equal(g.r.refreshOnOpen, true);
  const st0 = refreshOnOpenStatus(h.ctx); assert.deepEqual(st0.covered.map(c => c.sourceId).sort(), ['alpha', 'gamma']); assert.deepEqual(st0.uncovered, ['beta']);
  const net = fictionalNetwork(), st = await startCli(h, net);
  try {
    await st.opening; await st.s.idle();
    assert.deepEqual(feedsAsked(net), ['one.example', 'three.example'], 'beta is not collected on open');
    assert.match(st.text, /1 source with a standing approval is not covered until you confirm again \(refresh-on-open --enable\)\./);
    assert.match((await state(st.s)).frame.roo.text, /on, for 2 sources\.[\s\S]*1 source with a standing approval is not covered until you confirm again: npm run personal:real -- refresh-on-open --enable\./);
    const pr = JSON.parse((await req(st.s, '/api/refresh', { method: 'POST', body: {} })).text); await st.s.idle();
    assert.equal(pr.attempt.trigger, 'press'); assert.ok(feedsAsked(net).includes('two.example'), 'a press still collects beta, which is approved for presses');
  } finally { await st.down(); }
  const again = await enable(h); assert.equal(again.r.recorded, true); assert.deepEqual(refreshOnOpenStatus(h.ctx).uncovered, [], 'confirmed again: beta is covered');
  // A renewal while Refresh on open is off says so, and is not covered when it is turned on again until confirmed.
  await cli(['refresh-on-open', '--home', h.home, '--disable']);
  const rn = await cli(['renew', '--home', h.home, '--source', 'alpha'], { ask: async () => 'alpha' });
  assert.match(rn.text, /Refresh on open is off: confirming does not make starting Observable collect this source\./); assert.equal(rn.r.refreshOnOpen, false);
  writeFileSync(join(h.home, REFRESH_ON_OPEN_FILE), JSON.stringify({ enabledAt: new Date().toISOString(), confirmedApprovals: again.r.confirmedApprovals }));
  assert.deepEqual(refreshOnOpenStatus(h.ctx).uncovered, ['alpha'], 'the renewed approval is a new approval: not covered until confirmed');
});

test('RO-7 the collection lock: with another process collecting, the opening Refresh is refused before any request and is not retried', { timeout: 60_000 }, async t => {
  const h = await two(); await enable(h);
  const dir = mkdtempSync(join(tmpdir(), 'obs-roo-lock-'));
  const c = spawn(process.execPath, [join(ROOT, 'test/lock-child.mjs'), h.home, 'C', dir], { cwd: ROOT, stdio: 'ignore', windowsHide: true });
  const done = new Promise(r => c.on('exit', r)); t.after(() => { try { c.kill(); } catch { /* gone */ } });
  await until(() => existsSync(join(dir, 'C-result.json')), 30_000); assert.equal(JSON.parse(readFileSync(join(dir, 'C-result.json'), 'utf8')).acquired, true);
  const net = fictionalNetwork(), st = await startCli(h, net);
  try {
    const o = await st.opening; await st.s.idle();
    assert.equal(o.status, 'another-collection-running'); assert.equal(net.log.length, 0, 'refused before any request');
    const a = attempt(h); assert.equal(a.outcome, 'refused'); assert.equal(a.reason, 'another-collection-running'); assert.equal(a.trigger, 'open');
    assert.match(st.text, /^Refresh on open did not run: another Observable window was collecting for this home\.$/m);
    writeFileSync(join(dir, 'C-release'), ''); await done;
    await new Promise(r => setTimeout(r, 1500)); await st.s.idle();
    assert.equal(net.log.length, 0, 'not retried when the lock is free again'); assert.deepEqual(attempt(h), a, 'no further attempt');
  } finally { await st.down(); }
});

test('RO-8 closing during the opening Refresh cancels its request; the next start resumes nothing', async () => {
  const h = await two(); await enable(h);
  const net = fictionalNetwork(url => (url === 'https://one.example/feed.xml' ? { stall: true, latencyMs: 50 } : {})), st = await startCli(h, net);
  await until(() => net.log.some(e => e.url === 'https://one.example/feed.xml'));
  await st.down();
  const o = await st.opening;
  assert.ok(net.log.find(e => e.url === 'https://one.example/feed.xml').aborted, 'the request on the wire was cancelled');
  assert.ok(o.attempt && o.attempt.trigger === 'open' && o.attempt.counts.cancelled >= 1, JSON.stringify(o.attempt));
  assert.equal((await inspectCollectionLock(h.ctx)).state, 'free', 'the lock was released');
  const n2 = fictionalNetwork(), again = await startCli(h, n2, ['--no-refresh']);
  try { await again.s.idle(); await new Promise(r => setTimeout(r, 500)); assert.equal(n2.log.length, 0, 'nothing resumes'); } finally { await again.down(); }
});

test('RO-9 a trial session never collects on its own, whatever the setting', async () => {
  const h = await two(); await enable(h);
  const net = fictionalNetwork(), st = await startCli(h, net, ['--trial']);
  try {
    assert.equal(st.opening, undefined, 'start --trial asks for no opening Refresh');
    assert.match(st.text, /Refresh on open does not apply to a trial session: it never collects on its own\./);
    assert.equal((await st.s.openingRefresh()).status, 'not-a-standing-session');
    await st.s.idle(); await new Promise(r => setTimeout(r, 300)); assert.equal(net.log.length, 0); assert.equal(attempt(h), null);
    assert.match((await state(st.s)).frame.roo.text, /does not apply to a trial session/);
  } finally { await st.down(); }
});

test('RO-10 start --no-refresh skips the opening Refresh once and leaves the setting on', async () => {
  const h = await two(); await enable(h); const rec = readFileSync(join(h.home, REFRESH_ON_OPEN_FILE), 'utf8');
  const n1 = fictionalNetwork(), a = await startCli(h, n1, ['--no-refresh']);
  try {
    assert.equal((await a.opening).status, 'skipped'); await a.s.idle(); assert.equal(n1.log.length, 0);
    assert.match(a.text, /^Refresh on open: skipped for this session \(--no-refresh\)\. It stays on, for 2 sources\.$/m);
    assert.match((await state(a.s)).frame.roo.text, /Skipped for this session \(started with --no-refresh\)\./);
    assert.equal(readFileSync(join(h.home, REFRESH_ON_OPEN_FILE), 'utf8'), rec, 'the setting is unchanged');
  } finally { await a.down(); }
  const n2 = fictionalNetwork(), b = await startCli(h, n2);
  try { await b.opening; await b.s.idle(); assert.equal(n2.log.length, 4, 'the next start refreshes again'); } finally { await b.down(); }
});

test('RO-11 turning off works from the page and the command line, needs no confirmation, and applies from the next start', async () => {
  const h = await two(); await enable(h);
  const n1 = fictionalNetwork(), a = await startCli(h, n1);
  try {
    await a.opening; await a.s.idle(); assert.equal(n1.log.length, 4);
    const src = (await req(a.s, '/sources/', { headers: NAV })).text;
    assert.match(src, /<p class="body-s" id="refresh-on-open"><span data-roo-page>Refresh on open: on, for 2 sources\.[^<]*<\/span> <button type="button" class="roo-off" data-roo-off>Turn off<\/button><\/p>/);
    assert.match((await req(a.s, '/', { headers: NAV })).text, /<p class="pbar-roo" data-obs="roo">Refresh on open: on, for 2 sources\.[^<]*<button type="button" class="pbar-roo-off" data-roo-off>Turn off<\/button><\/p>/, 'Details holds the control');
    const r = JSON.parse((await req(a.s, '/api/refresh-on-open/disable', { method: 'POST', body: {} })).text);
    assert.deepEqual(r, { ok: true, changed: true }); assert.equal(existsSync(join(h.home, REFRESH_ON_OPEN_FILE)), false);
    assert.match((await state(a.s)).frame.roo.text, /^Refresh on open: off\./); assert.equal((await state(a.s)).frame.roo.canTurnOff, false);
    assert.doesNotMatch((await req(a.s, '/sources/', { headers: NAV })).text, /data-roo-off/, 'nothing left to turn off');
    assert.equal(n1.log.length, 4, 'turning off requested nothing');
  } finally { await a.down(); }
  const n2 = fictionalNetwork(), b = await startCli(h, n2);
  try { await b.opening; await b.s.idle(); assert.equal(n2.log.length, 0); assert.match(b.text, /^Refresh on open: off\.$/m); } finally { await b.down(); }
  await enable(h);
  const off = await cli(['refresh-on-open', '--home', h.home, '--disable']); assert.match(off.text, /^Refresh on open is off\. From the next start/); assert.equal(existsSync(join(h.home, REFRESH_ON_OPEN_FILE)), false);
  assert.match((await cli(['refresh-on-open', '--home', h.home, '--disable'])).text, /already off/);
  const n3 = fictionalNetwork(), c = await startCli(h, n3);
  try { await c.opening; await c.s.idle(); assert.equal(n3.log.length, 0); } finally { await c.down(); }
});

test('RO-12 no timers: nothing schedules, repeats or retries the opening Refresh (code check), and a 10-minute idle session makes no further request', async () => {
  const src = f => readFileSync(join(ROOT, 'src/personal/app', f), 'utf8');
  assert.doesNotMatch(src('refresh-on-open.mjs'), /setTimeout|setInterval|setImmediate|queueMicrotask/, 'the setting module has no timer');
  const server = src('server.mjs'), fn = server.slice(server.indexOf('async function openingRefresh('), server.indexOf('function rooNow('));
  assert.doesNotMatch(fn, /setTimeout|setInterval|setImmediate|\bwhile\s*\(|\bfor\s*\(|\.then\(/, 'openingRefresh neither waits, loops nor chains a later step');
  assert.equal(server.split("doRefresh('open'").length, 2, 'the trigger "open" is used in one place only'); assert.doesNotMatch(server, /setInterval/);
  const calls = readdirSync(join(ROOT, 'src'), { recursive: true }).filter(f => /\.mjs$/.test(f)).map(f => [f, readFileSync(join(ROOT, 'src', f), 'utf8').split('.openingRefresh(').length - 1]).filter(([, n]) => n);
  assert.deepEqual(calls.map(([f, n]) => [f.replace(/\\/g, '/'), n]), [['personal/app/cli-real.mjs', 1]], 'only `start` asks for it, once');
  // A session left idle for ten simulated minutes, its pages polled every 15 seconds as an open window does.
  const h = await two(); await enable(h);
  let T = Date.now(); const net = fictionalNetwork(), st = await startCli(h, net, [], { now: () => T });
  try {
    await st.opening; await st.s.idle(); assert.equal(net.log.length, 4); const a = attempt(h);
    for (let i = 0; i < 40; i++) { T += 15_000; await req(st.s, '/api/state'); if (i % 4 === 0) await req(st.s, '/', { headers: NAV }); }
    await st.s.idle(); assert.equal(net.log.length, 4, 'one Refresh at start and none after'); assert.deepEqual(attempt(h), a);
  } finally { await st.down(); }
});

// RO-13: start, stop and kill on this runner (Windows and Ubuntu), each in its own process, with the retrieval-lock watch item: a session killed
// while its opening Refresh holds the collection lock leaves a lock the next start recovers (owner gone), and nothing of the killed Refresh resumes.
async function childSession(t, h) {
  const dir = mkdtempSync(join(tmpdir(), 'obs-roo-child-'));
  const c = spawn(process.execPath, [join(ROOT, 'test/roo-session-child.mjs'), h.home, dir], { cwd: ROOT, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  let err = ''; c.stderr.on('data', d => { err += d; });
  const exited = new Promise(r => c.on('exit', (code, signal) => r({ code, signal })));
  t.after(() => { try { c.kill(); } catch { /* gone */ } });
  const file = f => join(dir, f), read = f => JSON.parse(readFileSync(file(f), 'utf8'));
  await until(() => existsSync(file('requested.json')) || c.exitCode !== null, 30_000);
  assert.ok(existsSync(file('requested.json')), `the child's opening Refresh reached its feed (${err.slice(0, 300)})`);
  return { c, dir, exited, read, file, started: read('started.json') };
}
test('RO-13 start, stop and kill in separate processes on this runner: stop cancels and releases; a kill leaves a lock the next start recovers, and nothing resumes', { timeout: 120_000 }, async t => {
  // stop: the command line's stop while the opening Refresh is collecting
  const h = await two(); await enable(h);
  const s1 = await childSession(t, h);
  assert.match(s1.started.text, /^Refresh on open: collecting the sources that are due\.$/m);
  assert.equal((await inspectCollectionLock(h.ctx)).state, 'held');
  const stop = await cli(['stop', '--home', h.home]); assert.match(stop.text, /Closing Observable Personal\./);
  assert.equal((await s1.exited).code, 0); const o1 = s1.read('opening.json');
  assert.equal(o1.attempt.trigger, 'open'); assert.ok(o1.attempt.counts.cancelled >= 1, JSON.stringify(o1)); assert.ok(o1.aborted.some(p => /feed\.xml$/.test(p)), 'its request was cancelled');
  assert.equal((await inspectCollectionLock(h.ctx)).state, 'free', 'stop released the lock');
  // kill: the process is ended while it holds the collection lock (TerminateProcess on Windows, SIGKILL elsewhere)
  const h2 = await two(); await enable(h2);
  const s2 = await childSession(t, h2);
  s2.c.kill('SIGKILL'); await s2.exited;
  const lk = await inspectCollectionLock(h2.ctx); assert.ok(['held', 'recoverable'].includes(lk.state), `a lock is left behind (${lk.state})`);
  const reserved = readFetchState(h2.ctx).sources, killedAt = Date.now();
  const net = fictionalNetwork(), st = await startCli(h2, net);
  try {
    const o = await st.opening; await st.s.idle();
    assert.notEqual(o.status, 'another-collection-running', `the next start recovers the abandoned lock (${JSON.stringify(o.attempt)})`);
    assert.equal(attempt(h2).trigger, 'open'); assert.notEqual(attempt(h2).outcome, 'refused');
    // nothing resumes: a source whose request the killed process had already reserved is inside its interval and is not requested again
    const byKilled = Object.keys(reserved).filter(k => reserved[k] && reserved[k].lastRequestAt > killedAt - 10 * 60_000);   // not the trial's, hours earlier
    assert.deepEqual(byKilled, ['alpha'], 'the killed Refresh had reserved its first request');
    assert.equal(o.outcomes.alpha.outcome, 'not-due', 'alpha is not requested again'); assert.ok(!net.log.some(e => e.host === 'one.example' && e.path !== '/robots.txt'));
    assert.equal((await inspectCollectionLock(h2.ctx)).state, 'free');
  } finally { await st.down(); }
});

// Review of PR #69 (15 December 2026): coverage is bound to the consent actually displayed. A grant or renewal shown while Refresh on open was off
// is never covered, even if it is turned on while the confirmation is pending; one shown while it was on is covered only if that same setting is
// still in force when the approval is recorded (a disable, or a disable and re-enable, while pending leaves it uncovered).
test('RO-14 a grant or renewal is covered only by the Refresh on open setting its confirmation displayed, whatever changes while it is pending', async () => {
  const sources = [source('alpha', { host: 'one.example' }), source('beta', { host: 'two.example' }), source('gamma', { host: 'three.example' }), source('delta', { host: 'four.example' })];
  const h = await standingHome(sources, { grant: ['alpha'] });
  const roo = () => readRefreshOnOpen(h.ctx), covers = id => { const r = readLedger(h.ctx).ledger.approvals.find(x => x.sourceId === id && x.supersededBy === null); const s = roo(); return s.state === 'on' && s.confirmed.has(r.id); };
  // Shown OFF; turned on (by a separate, typed confirmation) while pending; then confirmed: not covered, and the opening Refresh does not request it.
  const a = await cli(['grant', '--home', h.home, '--source', 'beta'], { ask: async () => { assert.equal((await enable(h)).r.recorded, true); return 'beta'; } });
  assert.match(a.text, /Refresh on open is off: confirming does not make starting Observable collect this source\./, 'the confirmation said off');
  assert.equal(a.r.recorded, true); assert.equal(a.r.refreshOnOpen, false); assert.doesNotMatch(a.text, /Refresh on open covers this approval/);
  assert.equal(roo().state, 'on'); assert.equal(covers('beta'), false, 'an approval shown as excluded is not covered by a setting turned on while it was pending');
  const net = fictionalNetwork(), st = await startCli(h, net);
  try { await st.opening; await st.s.idle(); assert.deepEqual(feedsAsked(net), ['one.example'], 'beta is not collected on open'); } finally { await st.down(); }
  // The same for a renewal shown OFF.
  await cli(['refresh-on-open', '--home', h.home, '--disable']);
  const b = await cli(['renew', '--home', h.home, '--source', 'alpha'], { ask: async () => { await enable(h); return 'alpha'; } });
  assert.match(b.text, /Refresh on open is off: confirming does not make/); assert.equal(b.r.refreshOnOpen, false); assert.equal(covers('alpha'), false, 'the renewal is not covered');
  // Shown ON; turned off while pending: not covered, and the setting is not recreated.
  const c = await cli(['grant', '--home', h.home, '--source', 'gamma'], { ask: async () => { await cli(['refresh-on-open', '--home', h.home, '--disable']); return 'gamma'; } });
  assert.match(c.text, /Refresh on open is on: confirming also lets starting Observable count as one Refresh for this source\./, 'the confirmation said on');
  assert.equal(c.r.refreshOnOpen, false); assert.equal(roo().state, 'off', 'turning off while pending stays off'); assert.equal(existsSync(join(h.home, REFRESH_ON_OPEN_FILE)), false);
  assert.match(c.text, /Refresh on open changed while this was open, so this approval is not covered\./);
  // Shown ON; turned off and on again while pending: a different setting, which did not list this approval: not covered.
  await enable(h);
  const d = await cli(['grant', '--home', h.home, '--source', 'delta'], { ask: async () => { await cli(['refresh-on-open', '--home', h.home, '--disable']); await new Promise(r => setTimeout(r, 5)); await enable(h); return 'delta'; } });
  assert.match(d.text, /Refresh on open is on: confirming also lets/); assert.equal(d.r.refreshOnOpen, false); assert.equal(roo().state, 'on'); assert.equal(covers('delta'), false, 'not covered by the re-enabled setting');
  // Control: shown ON and unchanged while pending: covered.
  await cli(['withdraw', '--home', h.home, '--source', 'delta']);
  const e = await cli(['grant', '--home', h.home, '--source', 'delta'], { ask: async () => 'delta' });
  assert.equal(e.r.refreshOnOpen, true); assert.match(e.text, /Refresh on open covers this approval\./); assert.equal(covers('delta'), true);
});

test('RO-15 coverGrantedApproval adds an approval only to the exact setting the confirmation displayed, checked under the lock', async () => {
  const { coverGrantedApproval } = await import('../src/personal/app/refresh-on-open.mjs');
  const h = await two(), id = 'f'.repeat(24);
  assert.equal(await coverGrantedApproval(h.ctx, id, { shown: { state: 'off' } }), false, 'nothing to add to when none is on');
  await enable(h); const shown = readRefreshOnOpen(h.ctx);
  assert.equal(await coverGrantedApproval(h.ctx, id, { shown: { state: 'off' } }), false, 'shown off: never added, even though it is on now');
  assert.equal(await coverGrantedApproval(h.ctx, id, { shown: { state: 'on', enabledAt: '2020-01-01T00:00:00.000Z' } }), false, 'shown a different setting: not added');
  assert.equal(await coverGrantedApproval(h.ctx, id), false, 'no displayed setting: not added');
  assert.equal(readRefreshOnOpen(h.ctx).confirmed.has(id), false);
  assert.equal(await coverGrantedApproval(h.ctx, id, { shown }), true, 'the displayed setting, still in force: added');
  assert.equal(readRefreshOnOpen(h.ctx).confirmed.has(id), true);
});
