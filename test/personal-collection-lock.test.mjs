// The collection lock (PR 2, review finding A): one collection per home, held only by a live owner, recovered only when the owner is provably gone,
// never broken because time has passed, and race-free between contenders: nobody ever removes or renames the current record (collection-lock.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs, { mkdtempSync, readdirSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { tmpdir, hostname, uptime } from 'node:os';
import { fileURLToPath } from 'node:url';
import { main } from '../src/personal/app/cli-real.mjs';
import { openHome, rel, initPreviewHome } from '../src/personal/app/home.mjs';
import { acquireCollectionLock, __acquireCollectionLockForTests, inspectCollectionLock, challengeOwner, CollectionLockRefused, COLLECTION_LOCK_DIR, bootSessionId } from '../src/personal/app/collection-lock.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
async function home() { const d = mkdtempSync(join(tmpdir(), 'obs-lock-')), h = join(d, 'personal'); await main(['init', '--home', h], { env: {}, out: () => {}, harness: true }); return openHome(h); }
const records = ctx => readdirSync(join(ctx.home, COLLECTION_LOCK_DIR)).filter(n => /^\d{12}\.json$/.test(n)).sort();
const recordOf = (ctx, n) => JSON.parse(readFileSync(join(ctx.home, COLLECTION_LOCK_DIR, n), 'utf8'));
const top = ctx => { const r = records(ctx); return recordOf(ctx, r.at(-1)); };
const deadPid = () => spawnSync(process.execPath, ['-e', ''], { windowsHide: true }).pid;   // a process that has already exited
// Write a `held` record as another process would have, at the next number.
function plant(ctx, fields) {
  const dir = join(ctx.home, COLLECTION_LOCK_DIR); mkdirSync(dir, { recursive: true });
  const n = (records(ctx).length ? Number(records(ctx).at(-1).slice(0, 12)) : 0) + 1;
  const rec = { kind: 'observable-personal-collection-lock', version: 1, homeId: ctx.homeId, epoch: n, state: 'held', ownerId: 'f'.repeat(32), pid: deadPid(), hostname: hostname(), boot: bootNow(), instance: 'x', port: 1, mode: 'standing', acquiredAt: new Date().toISOString(), supersedes: null, ...fields };
  writeFileSync(join(dir, `${String(n).padStart(12, '0')}.json`), JSON.stringify(rec)); return rec;
}
// This boot, as the lock records it (boot-session identifier and time since boot; never the wall clock). The time since boot is read in this process
// from node:os, exactly as collection-lock.mjs reads it, and checked: a value the lock would refuse is a broken fixture and is said so, never planted.
// (It used to be read from a child `node -p`, whose output was not checked. On Dream's Windows laptop, inside the test runner, that gave NaN, written
// as null, so the planted records were refused as not understood and CL-2 to CL-4 failed: docs/product/PERSONAL-COLLECTION-LOCK-TEST-HARNESS.md.)
// OBS_LOCK_TEST_FAULT=uptime-null plants that null on purpose; it is used only by personal-collection-lock-cleanup.test.mjs.
const FAULT = process.env.OBS_LOCK_TEST_FAULT || null;
if (FAULT !== null && FAULT !== 'uptime-null') throw new Error(`unknown OBS_LOCK_TEST_FAULT: ${FAULT}`);
const uptimeMsNow = () => { const s = uptime(), ms = Math.round(s * 1000); if (!Number.isFinite(ms) || ms < 0) throw new Error(`test fixture: the time since boot cannot be read (os.uptime() gave ${s})`); return ms; };
const bootNow = () => ({ id: bootSessionId(), uptimeMs: FAULT === 'uptime-null' ? null : uptimeMsNow() });
// Ended when its test ends, passed or failed. An open server, or a child still waiting at a barrier, keeps the test file's process alive, and the
// whole run then never finishes (the U1 Windows acceptance, 14 December 2026).
async function serve(t, handler) {
  const s = http.createServer(handler);
  t.after(() => new Promise(r => { s.closeAllConnections(); s.close(() => r()); }));   // close() on a server already closed calls back with an error: fine
  await new Promise(r => s.listen(0, '127.0.0.1', r)); return s;
}
const reap = (t, c) => { t.after(() => (c.exitCode !== null || c.signalCode !== null) ? undefined : new Promise(r => { c.once('close', r); c.kill(); })); return c; };
// An earlier boot: a different boot identifier where the system gives one, otherwise a time since boot far above today's.
const earlierBoot = () => { const b = bootNow(); return b.id ? { id: `${b.id.split(':')[0]}:not-this-boot`, uptimeMs: b.uptimeMs } : { id: null, uptimeMs: b.uptimeMs + 30 * 86_400_000 }; };
const opts = { instance: 'i'.repeat(16), port: 1, mode: 'standing' };

test('CL-1 acquire, release and acquire again: every change is a new record created only if its number is free; only the newest matters; no record is ever removed', async () => {
  const ctx = await home();
  const a = await acquireCollectionLock(ctx, opts);
  assert.equal(a.epoch, 1); assert.equal(top(ctx).state, 'held'); assert.equal(top(ctx).ownerId, a.ownerId); assert.equal(top(ctx).pid, process.pid);
  const r = await a.release(); assert.deepEqual(r, { released: true, written: true, overridden: false });
  assert.equal(top(ctx).state, 'released'); assert.deepEqual(records(ctx), ['000000000001.json', '000000000002.json'], 'every record is kept (review finding A)');
  const b = await acquireCollectionLock(ctx, { ...opts, mode: 'trial' });
  assert.equal(b.epoch, 3); assert.equal(top(ctx).supersedes.state, 'released'); await b.release();
  await assert.rejects(acquireCollectionLock(initPreviewHome(join(mkdtempSync(join(tmpdir(), 'obs-lock-p-')), 'h'), { harness: true }), opts), e => e.code === 'preview-home');
});

test('CL-2 one collection at a time: in this process a second acquisition is busy; a live session elsewhere answers its challenge and keeps the lock, however long it has held it', async t => {
  const ctx = await home();
  const a = await acquireCollectionLock(ctx, opts);
  await assert.rejects(acquireCollectionLock(ctx, opts), e => e.code === 'busy' && e.detail === 'this-session-or-process-is-collecting');
  await a.release();
  // A live owner (a session's loopback server answering for its instance), with a record made long ago: still busy. Time never breaks it.
  const server = await serve(t, (q, s) => { s.writeHead(200, { 'content-type': 'application/json' }); const id = new URL(q.url, 'http://x').searchParams.get('ownerId'); s.end(JSON.stringify({ instance: 'live-1', homeId: ctx.homeId, ownerId: id, holding: id === 'a'.repeat(32) })); });
  plant(ctx, { ownerId: 'a'.repeat(32), instance: 'live-1', port: server.address().port, acquiredAt: '2020-01-01T00:00:00.000Z', pid: process.pid, boot: bootNow() });
  await assert.rejects(acquireCollectionLock(ctx, opts), e => e.code === 'busy' && e.detail === 'another-session-is-collecting');
  // The same live session saying it does NOT hold that lock (it released it but its record could not be written): free.
  plant(ctx, { ownerId: 'b'.repeat(32), instance: 'live-1', port: server.address().port, pid: process.pid, boot: bootNow() });
  const c = await acquireCollectionLock(ctx, opts); assert.equal(c.recovered, 'owner-session-not-holding'); await c.release();
  server.close();
});

test('CL-3 what proves an owner gone: its process id absent, or a restart since; a failed challenge, a reused process id, another computer or an unreadable record never do', async t => {
  const ctx = await home();
  // challenge fails (nothing listening) and the process is gone: recovered
  plant(ctx, { boot: bootNow() });
  const a = await acquireCollectionLock(ctx, opts); assert.equal(a.recovered, 'owner-process-gone'); await a.release();
  // challenge fails and a process with that id exists (a hung owner, or an id reused after a crash): ambiguous, never broken
  const pinned = plant(ctx, { pid: process.pid, boot: bootNow(), port: 9, acquiredAt: '2019-01-01T00:00:00.000Z' });
  await assert.rejects(acquireCollectionLock(ctx, opts), e => e.code === 'ambiguous' && e.detail === 'owner-process-may-be-running');
  assert.equal(top(ctx).ownerId, pinned.ownerId, 'the ambiguous record is untouched');
  assert.equal((await inspectCollectionLock(ctx)).state, 'ambiguous');
  const cli = []; await main(['collection-lock', '--home', ctx.home], { env: {}, out: s => cli.push(s), harness: true });
  assert.match(cli.join('\n'), /Not provably free[\s\S]*Recovery: close every Observable window, then restart the computer\. [\s\S]*Nothing here removes it\./);
  assert.equal(top(ctx).ownerId, pinned.ownerId, 'the command removed nothing');
  // an answer from a different program on the port (another instance) proves nothing
  const other = await serve(t, (q, s) => { s.writeHead(200, { 'content-type': 'application/json' }); s.end(JSON.stringify({ instance: 'someone-else', homeId: ctx.homeId, ownerId: new URL(q.url, 'http://x').searchParams.get('ownerId'), holding: false })); });
  plant(ctx, { pid: process.pid, boot: bootNow(), port: other.address().port, instance: 'expected' });
  await assert.rejects(acquireCollectionLock(ctx, opts), e => e.code === 'ambiguous'); other.close();
  // the computer restarted since the record was made: recovered
  plant(ctx, { pid: process.pid, boot: earlierBoot() });
  const b = await acquireCollectionLock(ctx, opts); assert.equal(b.recovered, 'computer-restarted-since'); await b.release();
  // another computer's record, or an unreadable one: ambiguous
  plant(ctx, { hostname: 'another-computer' });
  await assert.rejects(acquireCollectionLock(ctx, opts), e => e.code === 'ambiguous' && e.detail === 'held-on-another-computer');
  const dir = join(ctx.home, COLLECTION_LOCK_DIR), n = String(Number(records(ctx).at(-1).slice(0, 12)) + 1).padStart(12, '0');
  writeFileSync(join(dir, `${n}.json`), '{"kind":');
  await assert.rejects(acquireCollectionLock(ctx, opts), e => e.code === 'ambiguous' && e.detail === 'lock-record-unreadable');
  assert.equal(bootSessionId() === null || /^(linux|windows|darwin):/.test(bootSessionId()), true);
  if (process.platform === 'linux' || process.platform === 'win32') assert.ok(bootSessionId(), `this boot has an identifier on ${process.platform}`);
});

test('CL-4 two contenders recovering the same abandoned lock (deterministic, in one process): both judge it abandoned, the first takes the next number, and the second can never remove that new live lock', async t => {
  const ctx = await home();
  plant(ctx, { boot: bootNow() });   // abandoned: its process is gone
  const signal = () => { let open; const p = new Promise(r => { open = r; }); return { p, open }; };
  const gateA = signal(), gateB = signal(), seenA = signal(), seenB = signal();
  t.after(() => { gateA.open(); gateB.open(); });   // a failed test never leaves a contender paused at its gate
  const decided = [];
  const contender = (name, seen, gate) => __acquireCollectionLockForTests(ctx, { ...opts, challenge: challengeOwner, hooks: { afterDecision: async d => { decided.push([name, d.freeReason]); seen.open(); await gate.p; } } });
  // Each contender's outcome is taken as soon as it settles, so a contender refused before its decision fails this test with its own error (never as an
  // unhandled rejection that ends the test while the wait below goes on for ever, as on the U1 Windows acceptance).
  const outcome = p => p.then(value => ({ value }), error => ({ error }));
  const A = outcome(contender('A', seenA, gateA)), B = outcome(contender('B', seenB, gateB));
  t.after(async () => { for (const o of [A, B]) { const r = await o; if (r.value) await r.value.release(); } });   // nothing is left held by a failed test
  const unwrap = o => o.then(r => { if (r.error) throw r.error; return r.value; });
  // Both decisions, or the first contender to end without deciding, or the bound. Each decision normally takes milliseconds; the bound only has to
  // exceed one owner challenge (two attempts of at most 2 s each, collection-lock.mjs) with room for a slow machine.
  const BOUND_MS = 15_000; let timer;
  const first = await Promise.race([
    Promise.all([seenA.p, seenB.p]).then(() => 'both-decided'),
    A.then(r => ({ who: 'A', r })), B.then(r => ({ who: 'B', r })),
    new Promise(r => { timer = setTimeout(() => r('bound'), BOUND_MS); }),
  ]);
  clearTimeout(timer);
  if (first === 'bound') assert.fail(`the two contenders did not both reach their decision within ${BOUND_MS} ms (decided: ${JSON.stringify(decided)})`);
  if (first !== 'both-decided') assert.fail(`contender ${first.who} ended before both had decided: ${first.r.error ? `${first.r.error.name}: ${first.r.error.message}` : 'it acquired without pausing'}`);
  assert.deepEqual(decided.map(x => x[1]), ['owner-process-gone', 'owner-process-gone'], 'both judged it abandoned');
  gateA.open(); const a = await unwrap(A);
  assert.equal(a.epoch, 2); assert.equal(top(ctx).ownerId, a.ownerId);
  gateB.open(); await assert.rejects(unwrap(B), e => e.code === 'busy');
  assert.equal(top(ctx).ownerId, a.ownerId, 'A\'s live lock is intact'); assert.equal(top(ctx).state, 'held');
  await a.release();
});

test('CL-5 two contender PROCESSES recovering the same abandoned lock, paused at the same decision: one acquires; the other is refused because the winner answers its challenge, and removes nothing (Windows and Ubuntu)', { timeout: 60_000 }, async t => {
  const ctx = await home(), dir = mkdtempSync(join(tmpdir(), 'obs-lock-barrier-'));
  const child = (name, ...flags) => { const c = reap(t, spawn(process.execPath, [join(ROOT, 'test/lock-child.mjs'), ctx.home, name, dir, ...flags], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })); let out = ''; c.stdout.on('data', d => (out += d)); c.stderr.on('data', d => (out += d)); return { c, done: new Promise(r => c.on('close', code => r({ code, out }))) }; };
  const waitFile = async f => { const t0 = Date.now(); while (!existsSync(join(dir, f))) { if (Date.now() - t0 > 30_000) throw new Error(`timed out waiting for ${f}`); await new Promise(r => setTimeout(r, 20)); } return JSON.parse(readFileSync(join(dir, f), 'utf8')); };
  // C takes the lock and exits holding it: abandoned.
  const C = child('C', '--exit-holding'); await C.done; assert.equal((await waitFile('C-result.json')).acquired, true);
  const A = child('A', '--decide-and-wait'), B = child('B', '--decide-and-wait');
  const [da, db] = await Promise.all([waitFile('A-decided.json'), waitFile('B-decided.json')]);
  assert.equal(da.freeReason, 'owner-process-gone'); assert.equal(db.freeReason, 'owner-process-gone'); assert.equal(da.epoch, db.epoch);
  writeFileSync(join(dir, 'A-go'), ''); const ra = await waitFile('A-result.json');
  assert.equal(ra.acquired, true); assert.equal(ra.epoch, da.epoch + 1);
  writeFileSync(join(dir, 'B-go'), ''); const rb = await waitFile('B-result.json');
  assert.deepEqual(rb, { acquired: false, code: 'busy', detail: 'another-session-is-collecting' });
  assert.equal(top(ctx).ownerId, ra.ownerId, 'A\'s lock is the current record, untouched by B');
  writeFileSync(join(dir, 'A-release'), ''); assert.equal((await waitFile('A-released.json')).written, true);
  await Promise.all([A.done, B.done]);
  assert.equal(top(ctx).state, 'released');
});

test('CL-6 a holder whose lock was replaced (only by tampering) finds out at release and removes nothing of the newer record', async () => {
  const ctx = await home();
  const a = await acquireCollectionLock(ctx, opts);
  const intruder = plant(ctx, { ownerId: 'c'.repeat(32), pid: process.pid });
  const r = await a.release();
  assert.equal(r.overridden, true); assert.equal(top(ctx).ownerId, intruder.ownerId, 'the newer record is untouched');
});

test('CL-7 a volume without hard links is refused with a clear diagnostic, and nothing is taken (no weaker fallback)', async () => {
  const ctx = await home(), real = fs.linkSync;
  fs.linkSync = () => { throw Object.assign(new Error('operation not permitted'), { code: 'EPERM' }); }; syncBuiltinESMExports();
  try { await assert.rejects(acquireCollectionLock(ctx, opts), e => e instanceof CollectionLockRefused && e.code === 'unsupported-filesystem' && /NTFS or ext4/.test(e.message)); }
  finally { fs.linkSync = real; syncBuiltinESMExports(); }
  assert.deepEqual(records(ctx), []);
});

test('CL-8 holding the collection lock clears a refresh lock a crashed collection left behind, so the next Refresh is not refused for ten minutes', async () => {
  const ctx = await home(), f = join(ctx.home, `${rel.lock}.refresh`);
  mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, String(process.pid));
  const a = await acquireCollectionLock(ctx, opts); assert.ok(!existsSync(f)); await a.release();
});

// ---- Review of PR #65 (12 December 2026), findings A and B ----
const childOf = (t, ctx, dir) => (name, ...flags) => { const c = reap(t, spawn(process.execPath, [join(ROOT, 'test/lock-child.mjs'), ctx.home, name, dir, ...flags], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })); let out = ''; c.stdout.on('data', d => (out += d)); c.stderr.on('data', d => (out += d)); return { done: new Promise(r => c.on('exit', code => r({ code, out }))) }; };
const waitIn = dir => async (f, ms = 30_000) => { const t0 = Date.now(); while (!existsSync(join(dir, f))) { if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${f}`); await new Promise(r => setTimeout(r, 20)); } return JSON.parse(readFileSync(join(dir, f), 'utf8')); };
const liveChild = () => { const c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 120000)'], { stdio: 'ignore', windowsHide: true }); return c; };

test('CL-9 (finding A) a contender delayed past several changes of owner: after A took and released the lock and C took it again, the contender that decided long ago can never take it while C holds it, and C\'s inner refresh lock is untouched (real processes)', { timeout: 60_000 }, async t => {
  const ctx = await home(), dir = mkdtempSync(join(tmpdir(), 'obs-lock-barrier-')), child = childOf(t, ctx, dir), waitFile = waitIn(dir);
  const Z = child('Z', '--exit-holding'); await Z.done; assert.equal((await waitFile('Z-result.json')).acquired, true);   // abandoned at epoch n
  const B = child('B', '--decide-and-wait'); const db = await waitFile('B-decided.json');                                   // B decides n is recoverable, then pauses
  assert.equal(db.freeReason, 'owner-process-gone');
  const a = await acquireCollectionLock(ctx, opts); assert.equal(a.epoch, db.epoch + 1); await a.release();                 // A: n+1, released at n+2
  const c = await acquireCollectionLock(ctx, opts); assert.equal(c.epoch, db.epoch + 3);                                    // C: n+3, holding
  const inner = join(ctx.home, `${rel.lock}.refresh`); writeFileSync(inner, 'c');                                           // C is inside its refresh
  writeFileSync(join(dir, 'B-go'), ''); const rb = await waitFile('B-result.json');                                         // B resumes its old decision
  const bTop = top(ctx), innerThere = existsSync(inner);
  writeFileSync(join(dir, 'B-release'), ''); await B.done;                                                                  // (lets B end if it wrongly acquired)
  assert.equal(innerThere, true, 'C\'s inner refresh lock was not removed by B');
  assert.equal(bTop.ownerId, c.ownerId, 'while B acted, C\'s record stayed the current one');
  assert.equal(rb.acquired, false, `B must not acquire while C holds the lock (got ${JSON.stringify(rb)})`);
  assert.equal(top(ctx).ownerId, c.ownerId, 'C\'s record is the current one'); assert.equal(top(ctx).state, 'held');
  await c.release();
});

test('CL-10 (finding A) a delayed release by an owner that lost its lock writes nothing; rapid ownership turnover between two processes never gives two holders at once (real processes)', { timeout: 120_000 }, async t => {
  const ctx = await home();
  const a = await acquireCollectionLock(ctx, opts); const b0 = top(ctx);
  plant(ctx, { ownerId: 'd'.repeat(32), pid: process.pid });   // the lock moved on (as if A had been judged gone)
  const r = await a.release(); assert.equal(r.overridden, true); assert.equal(r.written, false);
  assert.equal(top(ctx).ownerId, 'd'.repeat(32), 'the delayed release changed nothing'); assert.equal(b0.ownerId, a.ownerId);
  const ctx2 = await home(), dir = mkdtempSync(join(tmpdir(), 'obs-lock-loop-'));
  const run = name => { const c = reap(t, spawn(process.execPath, [join(ROOT, 'test/lock-loop-child.mjs'), ctx2.home, name, dir, '25'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })); let out = ''; c.stderr.on('data', d => (out += d)); return new Promise(res => c.on('exit', code => res({ code, out }))); };
  const [x, y] = await Promise.all([run('X'), run('Y')]);
  assert.equal(x.code, 0, x.out); assert.equal(y.code, 0, y.out);
  const rx = JSON.parse(readFileSync(join(dir, 'X-done.json'), 'utf8')), ry = JSON.parse(readFileSync(join(dir, 'Y-done.json'), 'utf8'));
  assert.equal(rx.got + ry.got, 50); assert.equal(rx.overlaps + ry.overlaps, 0, 'never two holders');
  const nums = records(ctx2).map(n => Number(n.slice(0, 12)));
  assert.equal(nums.length, 100, 'every record is kept: 50 acquisitions and 50 releases'); assert.deepEqual(nums, nums.map((_, i) => i + 1), 'numbered without gaps');
});

test('CL-11 (finding A) records that cannot be trusted fail closed, released ones included: another home, a malformed record, an unknown state', async () => {
  for (const bad of [
    { state: 'released', homeId: 'z'.repeat(32), releasedOwnerId: 'f'.repeat(32), releasedAt: new Date().toISOString() },
    { state: 'released' },                                                          // no releasing owner, no time
    { state: 'held', ownerId: 42 },                                                  // malformed owner
    { state: 'held', pid: 'x' },
  ]) {
    const ctx = await home();
    const dir = join(ctx.home, COLLECTION_LOCK_DIR); mkdirSync(dir, { recursive: true });
    const rec = { kind: 'observable-personal-collection-lock', version: 1, homeId: ctx.homeId, epoch: 1, ...bad };
    if (bad.state === 'held') Object.assign(rec, { ownerId: 'f'.repeat(32), pid: deadPid(), hostname: hostname(), instance: 'x', port: 1, mode: 'standing', acquiredAt: new Date().toISOString() }, bad);
    writeFileSync(join(dir, '000000000001.json'), JSON.stringify(rec));
    await assert.rejects(acquireCollectionLock(ctx, opts), e => e.code === 'ambiguous', JSON.stringify(bad));
    assert.deepEqual(records(ctx), ['000000000001.json'], 'nothing was written');
  }
});

test('CL-12 (finding B) a live owner whose challenge fails is never judged gone because the wall clock moved: the lock stays refused', async () => {
  const ctx = await home(), live = liveChild();
  try {
    const rec = await (async () => { const a = await acquireCollectionLock(ctx, opts); const r = top(ctx); await a.release(); return r; })();   // a record written by this code version
    const dir = join(ctx.home, COLLECTION_LOCK_DIR), n = records(ctx).length + 1;
    writeFileSync(join(dir, `${String(n).padStart(12, '0')}.json`), JSON.stringify({ ...rec, epoch: n, ownerId: 'e'.repeat(32), pid: live.pid, port: 1, instance: 'gone-quiet' }));
    const realNow = Date.now;
    for (const shift of [11 * 60_000, -11 * 60_000, 48 * 3600_000]) {
      Date.now = () => realNow() + shift;
      try { await assert.rejects(acquireCollectionLock(ctx, opts), e => e.code === 'ambiguous', `clock moved by ${shift} ms`); } finally { Date.now = realNow; }
    }
  } finally { live.kill(); }
});

test('CL-13 (finding B) only an explicit, matching answer of "not holding" from the owner session frees the lock; incomplete or malformed answers prove nothing', async () => {
  const ctx = await home(), live = liveChild();
  try {
    const a = await acquireCollectionLock(ctx, opts); const rec = top(ctx); await a.release();
    const dir = join(ctx.home, COLLECTION_LOCK_DIR), n = records(ctx).length + 1, planted = { ...rec, epoch: n, ownerId: 'e'.repeat(32), pid: live.pid, instance: 'owner-x' };
    writeFileSync(join(dir, `${String(n).padStart(12, '0')}.json`), JSON.stringify(planted));
    for (const answer of [
      { instance: 'owner-x', homeId: ctx.homeId },                                     // no holding field
      { instance: 'owner-x', homeId: ctx.homeId, holding: 'no' },                      // not a boolean
      { instance: 'owner-x', homeId: ctx.homeId, holding: 0 },
      { instance: 'owner-x', homeId: ctx.homeId, holding: false, ownerId: 'a'.repeat(32) },   // about another owner
    ]) await assert.rejects(__acquireCollectionLockForTests(ctx, { ...opts, challenge: async () => answer }), e => e.code === 'ambiguous', JSON.stringify(answer));
    const ok = await __acquireCollectionLockForTests(ctx, { ...opts, challenge: async () => ({ instance: 'owner-x', homeId: ctx.homeId, ownerId: planted.ownerId, holding: false }) });
    assert.equal(ok.recovered, 'owner-session-not-holding'); await ok.release();
  } finally { live.kill(); }
});

test('CL-14 (finding B) the challenge has a genuine time bound, body included: an endpoint that trickles bytes for ever is abandoned within the bound', { timeout: 30_000 }, async () => {
  const timers = new Set();
  const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.write('{'); const t = setInterval(() => res.write(' '), 300); timers.add(t); req.on('close', () => clearInterval(t)); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try {
    const t0 = Date.now();
    const r = await Promise.race([challengeOwner({ port: server.address().port, ownerId: 'a'.repeat(32) }), new Promise(res => setTimeout(() => res('still-waiting'), 12_000))]);
    assert.notEqual(r, 'still-waiting', 'the challenge did not end'); assert.equal(r, null); assert.ok(Date.now() - t0 < 6_000, `took ${Date.now() - t0} ms`);
  } finally { for (const t of timers) clearInterval(t); server.closeAllConnections(); server.close(); }
});
