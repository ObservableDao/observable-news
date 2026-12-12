// The collection lock (PR 2, 12 December 2026): one collection at a time in a Personal home, trial and standing alike, held only by a running session.
//
// Records, never deleted while current. The lock is a folder of numbered records, state/collection-lock/000000000001.json, 000000000002.json, ...
// The record with the HIGHEST number is the current state: `held` by an owner, or `released`. Every change of state creates the NEXT number with a
// hard link from a fully written temporary file, which the file system creates only if that name is free (NTFS and ext4 alike). So:
//   - acquiring = creating number n+1 as `held`, after judging number n free; two contenders that both judged n free race for n+1, and exactly one
//     wins; the other finds n+1 taken, judges again, and finds a live owner;
//   - releasing = the owner creating n+1 as `released`;
//   - recovering an abandoned lock = the same as acquiring: nobody ever deletes or renames the current record, so a contender acting on an old
//     observation can never remove a newer owner's lock. Older numbers are removed later, by whoever holds the newest, and only as tidying.
// A volume without hard links (FAT, exFAT, some network shares) is refused with a clear diagnostic: no weaker fallback is used.
//
// Judging a `held` record. Elapsed time is never a reason. In order:
//   1. this process holds it                                                  -> busy
//   2. this process released it (its `released` record could not be written)  -> free
//   3. another computer's record (the home on a shared volume)                -> ambiguous (refused)
//   4. the owner's session answers its loopback challenge: GET /api/collection-owner?ownerId=... on the port in the record. The answer counts only if
//      it names the record's session instance and home: "holding" -> busy; "not holding" (that live session says it holds no such lock) -> free.
//      No token is sent or revealed, and the endpoint changes nothing. No answer, or an answer from another program, proves nothing.
//   5. the computer has restarted since the record was made (boot time differs by more than 10 minutes)          -> free
//   6. the owner's process id no longer exists (process.kill(pid, 0) fails with ESRCH, on Windows and Ubuntu alike) -> free
//   7. otherwise (the process id exists: a hung owner, or an id reused after a crash)                             -> ambiguous (refused)
// An ambiguous lock is never broken by a command. The documented recovery is to close every Observable window and restart the computer: step 5
// then proves the owner gone (PERSONAL-STANDING-REFRESH.md).
//
// The 'refresh' lock (home.mjs withLock) is taken only inside a collection in a real home. Once this lock is held, a 'refresh' lock file can only be
// what a crashed collection left behind, and it is removed, so a crash does not block the next Refresh for ten minutes.
import { linkSync, writeFileSync, readFileSync, readdirSync, mkdirSync, unlinkSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { hostname, uptime } from 'node:os';
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { pathIn, rel } from './home.mjs';

export const COLLECTION_LOCK_DIR = 'state/collection-lock';
const KIND = 'observable-personal-collection-lock';
const NAME = /^(\d{12})\.json$/;
const RESTART_MARGIN_MS = 10 * 60_000;
const UNSUPPORTED = new Set(['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EXDEV', 'EMLINK']);

export class CollectionLockRefused extends Error {
  constructor(code, detail, record = null) { super(`collection lock: ${code}${detail ? ` (${detail})` : ''}`); this.name = 'CollectionLockRefused'; this.code = code; this.detail = detail || null; this.record = record; }
}

// This process's own locks: ownerId -> { home, epoch }. Released ones are remembered for step 2 above.
const held = new Map(), released = new Set();
export const holdsCollection = (ownerId, homeId) => { const h = held.get(ownerId); return !!h && (homeId === undefined || h.homeId === homeId); };

const pad = n => String(n).padStart(12, '0');
const bootTime = () => Date.now() - uptime() * 1000;
function dirOf(ctx) { const d = ctx.resolveWrite(pathIn(ctx, COLLECTION_LOCK_DIR)); mkdirSync(d, { recursive: true }); return d; }
// The newest record. A record removed by tidying between listing and reading means a newer one exists: list again.
function top(dir) {
  for (let i = 0; ; i++) {
    const nums = readdirSync(dir).map(n => NAME.exec(n)).filter(Boolean).map(m => Number(m[1])).sort((a, b) => b - a);
    if (!nums.length) return { epoch: 0, record: null };
    let text; try { text = readFileSync(join(dir, `${pad(nums[0])}.json`), 'utf8'); } catch (e) { if (e.code === 'ENOENT' && i < 20) continue; return { epoch: nums[0], record: null, unreadable: true }; }
    return checked(nums[0], text);
  }
}
function checked(epoch, text) {
  let record = null; try { record = JSON.parse(text); } catch { return { epoch, record: null, unreadable: true }; }
  const nums = [epoch];
  if (!record || record.kind !== KIND || record.epoch !== nums[0] || !['held', 'released'].includes(record.state)) return { epoch: nums[0], record, unreadable: true };
  return { epoch: nums[0], record };
}
// Create record number `n` only if that name is free. Throws EEXIST when someone else created it first.
function create(dir, n, record, tag) {
  const tmp = join(dir, `.tmp-${tag}-${n}-${randomBytes(4).toString('hex')}`);
  writeFileSync(tmp, JSON.stringify(record));
  try { linkSync(tmp, join(dir, `${pad(n)}.json`)); }
  catch (e) { if (UNSUPPORTED.has(e.code)) throw new CollectionLockRefused('unsupported-filesystem', `the Personal home's volume does not support hard links (${e.code}); use a local NTFS or ext4 volume`); throw e; }
  finally { try { unlinkSync(tmp); } catch { /* tidied later */ } }
}
// Tidying only: records older than the newest. Never the newest record, and never a temporary file (another contender may be about to link its own).
// Failures (for example a refused delete on Windows) are harmless: the files are simply left for later.
function tidy(dir, keepFrom) {
  for (const n of readdirSync(dir)) { const m = NAME.exec(n); if (m && Number(m[1]) < keepFrom) { try { unlinkSync(join(dir, n)); } catch { /* next time */ } } }
}

// The owner's own answer over loopback: { instance, homeId, holding } or null. Two attempts of 2 s each.
export async function challengeOwner(record) {
  const port = Number(record && record.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  const once = () => new Promise(resolve => {
    const q = http.get({ host: '127.0.0.1', port, path: `/api/collection-owner?ownerId=${encodeURIComponent(String(record.ownerId))}`, headers: { host: `127.0.0.1:${port}` }, timeout: 2000, agent: false }, res => {
      let b = ''; res.setEncoding('utf8'); res.on('data', d => { if (b.length < 4096) b += d; }); res.on('end', () => { try { resolve(res.statusCode === 200 ? JSON.parse(b) : null); } catch { resolve(null); } });
    });
    q.on('timeout', () => { q.destroy(); resolve(null); }); q.on('error', () => resolve(null));
  });
  for (let i = 0; i < 2; i++) { const a = await once(); if (a) return a; }
  return null;
}
const processExists = pid => { if (!Number.isInteger(pid) || pid <= 0) return true; try { process.kill(pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; } };

// Judge a `held` record: { busy } | { free: reason } | { ambiguous: reason }.
export async function judgeHeld(ctx, record, { challenge = challengeOwner } = {}) {
  if (record.homeId !== ctx.homeId) return { ambiguous: 'lock-for-another-home' };
  if (held.has(record.ownerId)) return { busy: 'this-session-or-process-is-collecting' };
  if (released.has(record.ownerId)) return { free: 'released-by-this-process' };
  if (record.hostname !== hostname()) return { ambiguous: 'held-on-another-computer' };
  const a = await challenge(record);
  if (a && a.instance === record.instance && a.homeId === record.homeId) return a.holding === true ? { busy: 'another-session-is-collecting' } : { free: 'owner-session-not-holding' };
  if (Number.isFinite(record.bootTime) && Math.abs(bootTime() - record.bootTime) > RESTART_MARGIN_MS) return { free: 'computer-restarted-since' };
  if (!processExists(record.pid)) return { free: 'owner-process-gone' };
  return { ambiguous: 'owner-process-may-be-running' };
}

async function acquire(ctx, { instance, port, mode, challenge = challengeOwner, hooks = {} } = {}) {
  if (!ctx || ctx.fictionalPreview) throw new CollectionLockRefused('preview-home');
  if (!['standing', 'trial'].includes(mode)) throw new CollectionLockRefused('bad-mode');
  const dir = dirOf(ctx), ownerId = randomBytes(16).toString('hex');
  for (let attempt = 0; attempt < 20; attempt++) {
    const t = top(dir);
    let freeReason;
    if (t.epoch === 0) freeReason = 'no-earlier-lock';
    else if (t.unreadable) throw new CollectionLockRefused('ambiguous', 'lock-record-unreadable', t.record);
    else if (t.record.state === 'released') freeReason = 'released';
    else {
      const v = await judgeHeld(ctx, t.record, { challenge });
      if (v.busy) throw new CollectionLockRefused('busy', v.busy, t.record);
      if (v.ambiguous) throw new CollectionLockRefused('ambiguous', v.ambiguous, t.record);
      freeReason = v.free;
    }
    if (hooks.afterDecision) await hooks.afterDecision({ epoch: t.epoch, record: t.record, freeReason });
    const n = t.epoch + 1, at = new Date().toISOString();
    const record = { kind: KIND, version: 1, homeId: ctx.homeId, epoch: n, state: 'held', ownerId, pid: process.pid, hostname: hostname(), bootTime: bootTime(), instance: String(instance || ''), port: Number(port) || 0, mode, acquiredAt: at,
      supersedes: t.epoch ? { epoch: t.epoch, state: t.record.state, ownerId: t.record.ownerId || t.record.releasedOwnerId || null, reason: freeReason } : null };
    held.set(ownerId, { homeId: ctx.homeId, epoch: n, dir });   // before the record exists, so a challenge never sees it unowned
    try { create(dir, n, record, ownerId); }
    catch (e) { held.delete(ownerId); if (e.code === 'EEXIST') continue; throw e; }
    tidy(dir, n);
    if (!ctx.fictionalPreview) { try { rmSync(ctx.resolveWrite(pathIn(ctx, `${rel.lock}.refresh`)), { force: true }); } catch { /* reported by withLock if it matters */ } }
    return { ownerId, epoch: n, recovered: ['owner-process-gone', 'computer-restarted-since', 'owner-session-not-holding', 'released-by-this-process'].includes(freeReason) ? freeReason : null, release: () => release(ctx, dir, ownerId, n) };
  }
  throw new CollectionLockRefused('busy', 'contended');
}

// Exclusivity ends when the `released` record exists. If it cannot be written (a refused write on Windows), this process remembers the release, its
// session answers "not holding", and the next contender proceeds (steps 2 and 4). Returns { released, overridden }.
async function release(ctx, dir, ownerId, n) {
  if (!held.has(ownerId)) return { released: false };
  const marker = { kind: KIND, version: 1, homeId: ctx.homeId, epoch: n + 1, state: 'released', releasedOwnerId: ownerId, releasedAt: new Date().toISOString() };
  let overridden = false, written = false;
  for (let i = 0; i < 5 && !written && !overridden; i++) {
    try { create(dir, n + 1, marker, ownerId); written = true; }
    catch (e) { if (e.code === 'EEXIST') overridden = true; else await new Promise(r => setTimeout(r, 200)); }
  }
  held.delete(ownerId); released.add(ownerId);
  if (written) tidy(dir, n + 1);
  return { released: true, written, overridden };
}

export const acquireCollectionLock = (ctx, { instance, port, mode } = {}) => acquire(ctx, { instance, port, mode });
// Read-only, for the command line: what the lock says now and what can be proved about it. Writes nothing.
export async function inspectCollectionLock(ctx) {
  const d = ctx.resolveRead(pathIn(ctx, COLLECTION_LOCK_DIR));
  let t; try { t = top(d); } catch { return { state: 'none' }; }
  if (t.epoch === 0) return { state: 'none' };
  if (t.unreadable) return { state: 'ambiguous', reason: 'lock-record-unreadable', epoch: t.epoch };
  if (t.record.state === 'released') return { state: 'free', epoch: t.epoch, releasedAt: t.record.releasedAt };
  const v = await judgeHeld(ctx, t.record);
  const r = t.record, who = { epoch: t.epoch, mode: r.mode, acquiredAt: r.acquiredAt, pid: r.pid, hostname: r.hostname, port: r.port };
  return v.busy ? { state: 'held', reason: v.busy, ...who } : v.free ? { state: 'recoverable', reason: v.free, ...who } : { state: 'ambiguous', reason: v.ambiguous, ...who };
}
// For the offline tests only: the same acquisition with a supplied challenge and deterministic pause points.
export const __acquireCollectionLockForTests = acquire;
