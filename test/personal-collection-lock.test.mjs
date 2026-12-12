// The collection lock (PR 2, review finding A): one collection per home, held only by a live owner, recovered only when the owner is provably gone,
// never broken because time has passed, and race-free between contenders: nobody ever removes or renames the current record (collection-lock.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs, { mkdtempSync, readdirSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { tmpdir, hostname } from 'node:os';
import { fileURLToPath } from 'node:url';
import { main } from '../src/personal/app/cli-real.mjs';
import { openHome, rel, initPreviewHome } from '../src/personal/app/home.mjs';
import { acquireCollectionLock, __acquireCollectionLockForTests, inspectCollectionLock, challengeOwner, CollectionLockRefused, COLLECTION_LOCK_DIR } from '../src/personal/app/collection-lock.mjs';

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
  const rec = { kind: 'observable-personal-collection-lock', version: 1, homeId: ctx.homeId, epoch: n, state: 'held', ownerId: 'f'.repeat(32), pid: deadPid(), hostname: hostname(), bootTime: Date.now() - 3600_000 * 0, instance: 'x', port: 1, mode: 'standing', acquiredAt: new Date().toISOString(), supersedes: null, ...fields };
  writeFileSync(join(dir, `${String(n).padStart(12, '0')}.json`), JSON.stringify(rec)); return rec;
}
const bootNow = () => { return Date.now() - Number(spawnSync(process.execPath, ['-p', 'require("os").uptime()'], { windowsHide: true, encoding: 'utf8' }).stdout) * 1000; };
const opts = { instance: 'i'.repeat(16), port: 1, mode: 'standing' };

test('CL-1 acquire, release and acquire again: every change is a new record created only if its number is free; only the newest matters; older ones are tidied', async () => {
  const ctx = await home();
  const a = await acquireCollectionLock(ctx, opts);
  assert.equal(a.epoch, 1); assert.equal(top(ctx).state, 'held'); assert.equal(top(ctx).ownerId, a.ownerId); assert.equal(top(ctx).pid, process.pid);
  const r = await a.release(); assert.deepEqual(r, { released: true, written: true, overridden: false });
  assert.equal(top(ctx).state, 'released'); assert.deepEqual(records(ctx), ['000000000002.json'], 'the older record was tidied');
  const b = await acquireCollectionLock(ctx, { ...opts, mode: 'trial' });
  assert.equal(b.epoch, 3); assert.equal(top(ctx).supersedes.state, 'released'); await b.release();
  await assert.rejects(acquireCollectionLock(initPreviewHome(join(mkdtempSync(join(tmpdir(), 'obs-lock-p-')), 'h'), { harness: true }), opts), e => e.code === 'preview-home');
});

test('CL-2 one collection at a time: in this process a second acquisition is busy; a live session elsewhere answers its challenge and keeps the lock, however long it has held it', async () => {
  const ctx = await home();
  const a = await acquireCollectionLock(ctx, opts);
  await assert.rejects(acquireCollectionLock(ctx, opts), e => e.code === 'busy' && e.detail === 'this-session-or-process-is-collecting');
  await a.release();
  // A live owner (a session's loopback server answering for its instance), with a record made long ago: still busy. Time never breaks it.
  const server = http.createServer((q, s) => { s.writeHead(200, { 'content-type': 'application/json' }); s.end(JSON.stringify({ instance: 'live-1', homeId: ctx.homeId, holding: new URL(q.url, 'http://x').searchParams.get('ownerId') === 'a'.repeat(32) })); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  plant(ctx, { ownerId: 'a'.repeat(32), instance: 'live-1', port: server.address().port, acquiredAt: '2020-01-01T00:00:00.000Z', pid: process.pid, bootTime: bootNow() });
  await assert.rejects(acquireCollectionLock(ctx, opts), e => e.code === 'busy' && e.detail === 'another-session-is-collecting');
  // The same live session saying it does NOT hold that lock (it released it but its record could not be written): free.
  plant(ctx, { ownerId: 'b'.repeat(32), instance: 'live-1', port: server.address().port, pid: process.pid, bootTime: bootNow() });
  const c = await acquireCollectionLock(ctx, opts); assert.equal(c.recovered, 'owner-session-not-holding'); await c.release();
  server.close();
});

test('CL-3 what proves an owner gone: its process id absent, or a restart since; a failed challenge, a reused process id, another computer or an unreadable record never do', async () => {
  const ctx = await home();
  // challenge fails (nothing listening) and the process is gone: recovered
  plant(ctx, { bootTime: bootNow() });
  const a = await acquireCollectionLock(ctx, opts); assert.equal(a.recovered, 'owner-process-gone'); await a.release();
  // challenge fails and a process with that id exists (a hung owner, or an id reused after a crash): ambiguous, never broken
  const pinned = plant(ctx, { pid: process.pid, bootTime: bootNow(), port: 9, acquiredAt: '2019-01-01T00:00:00.000Z' });
  await assert.rejects(acquireCollectionLock(ctx, opts), e => e.code === 'ambiguous' && e.detail === 'owner-process-may-be-running');
  assert.equal(top(ctx).ownerId, pinned.ownerId, 'the ambiguous record is untouched');
  assert.equal((await inspectCollectionLock(ctx)).state, 'ambiguous');
  const cli = []; await main(['collection-lock', '--home', ctx.home], { env: {}, out: s => cli.push(s), harness: true });
  assert.match(cli.join('\n'), /Not provably free[\s\S]*Recovery: close every Observable window, then restart the computer\. [\s\S]*Nothing here removes it\./);
  assert.equal(top(ctx).ownerId, pinned.ownerId, 'the command removed nothing');
  // an answer from a different program on the port (another instance) proves nothing
  const other = http.createServer((q, s) => { s.writeHead(200, { 'content-type': 'application/json' }); s.end(JSON.stringify({ instance: 'someone-else', homeId: ctx.homeId, holding: false })); });
  await new Promise(r => other.listen(0, '127.0.0.1', r));
  plant(ctx, { pid: process.pid, bootTime: bootNow(), port: other.address().port, instance: 'expected' });
  await assert.rejects(acquireCollectionLock(ctx, opts), e => e.code === 'ambiguous'); other.close();
  // the computer restarted since the record was made: recovered
  plant(ctx, { pid: process.pid, bootTime: bootNow() - 86_400_000 });
  const b = await acquireCollectionLock(ctx, opts); assert.equal(b.recovered, 'computer-restarted-since'); await b.release();
  // another computer's record, or an unreadable one: ambiguous
  plant(ctx, { hostname: 'another-computer' });
  await assert.rejects(acquireCollectionLock(ctx, opts), e => e.code === 'ambiguous' && e.detail === 'held-on-another-computer');
  const dir = join(ctx.home, COLLECTION_LOCK_DIR), n = String(Number(records(ctx).at(-1).slice(0, 12)) + 1).padStart(12, '0');
  writeFileSync(join(dir, `${n}.json`), '{"kind":');
  await assert.rejects(acquireCollectionLock(ctx, opts), e => e.code === 'ambiguous' && e.detail === 'lock-record-unreadable');
});

test('CL-4 two contenders recovering the same abandoned lock (deterministic, in one process): both judge it abandoned, the first takes the next number, and the second can never remove that new live lock', async () => {
  const ctx = await home();
  plant(ctx, { bootTime: bootNow() });   // abandoned: its process is gone
  let goA, goB; const gateA = new Promise(r => { goA = r; }), gateB = new Promise(r => { goB = r; });
  const decided = [];
  const A = __acquireCollectionLockForTests(ctx, { ...opts, challenge: challengeOwner, hooks: { afterDecision: async d => { decided.push(['A', d.freeReason]); await gateA; } } });
  const B = __acquireCollectionLockForTests(ctx, { ...opts, challenge: challengeOwner, hooks: { afterDecision: async d => { decided.push(['B', d.freeReason]); await gateB; } } });
  while (decided.length < 2) await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(decided.map(x => x[1]), ['owner-process-gone', 'owner-process-gone'], 'both judged it abandoned');
  goA(); const a = await A;
  assert.equal(a.epoch, 2); assert.equal(top(ctx).ownerId, a.ownerId);
  goB(); await assert.rejects(B, e => e.code === 'busy');
  assert.equal(top(ctx).ownerId, a.ownerId, 'A\'s live lock is intact'); assert.equal(top(ctx).state, 'held');
  await a.release();
});

test('CL-5 two contender PROCESSES recovering the same abandoned lock, paused at the same decision: one acquires; the other is refused because the winner answers its challenge, and removes nothing (Windows and Ubuntu)', { timeout: 60_000 }, async () => {
  const ctx = await home(), dir = mkdtempSync(join(tmpdir(), 'obs-lock-barrier-'));
  const child = (name, ...flags) => { const c = spawn(process.execPath, [join(ROOT, 'test/lock-child.mjs'), ctx.home, name, dir, ...flags], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); let out = ''; c.stdout.on('data', d => (out += d)); c.stderr.on('data', d => (out += d)); return { c, done: new Promise(r => c.on('close', code => r({ code, out }))) }; };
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
