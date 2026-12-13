// The collection lock (PR 2, 12 December 2026; corrected after the review of PR #65): one collection at a time in a Personal home, trial and standing
// alike, held only by a running session.
//
// Records, NEVER deleted. The lock is a folder of numbered records, state/collection-lock/000000000001.json, 000000000002.json, ... The record with the
// HIGHEST number is the current state: `held` by an owner, or `released`. Every change of state creates the NEXT number with a hard link from a fully
// written temporary file, which the file system creates only if that name is free (NTFS and ext4 alike). So:
//   - acquiring = creating number n+1 as `held`, after judging number n free; two contenders that both judged n free race for n+1, and exactly one
//     wins; the other finds n+1 taken, judges again, and finds a live owner;
//   - releasing = the owner creating n+1 as `released`;
//   - recovering an abandoned lock = the same as acquiring.
// Because no number is ever removed, a number once used can never be created again: a contender acting on an old decision (that n was free) can only
// try to create n+1, which exists, however many owners have come and gone since (review finding A: the first version tidied old numbers away, and a
// delayed contender could then re-create a removed number and take the lock while another session held it). Storage: about 0.5 KB per record, two
// records per Refresh; twenty Refreshes a day for a year is about 15,000 records (about 7 MB of content; on NTFS files this small are kept in the file
// table, roughly 1 KB each). Listing them takes milliseconds.
// A volume without hard links (FAT, exFAT, some network shares) is refused with a clear diagnostic: no weaker fallback is used.
//
// A record that is not exactly what this program writes (another home, a missing or malformed field, an unknown state), released ones included, cannot
// be judged and is refused (ambiguous): it fails closed.
//
// Judging a `held` record. Elapsed time is never a reason, and neither is the wall clock. In order:
//   1. this process holds it                                                  -> busy
//   2. this process released it (its `released` record could not be written)  -> free
//   3. another computer's record (the home on a shared volume)                -> ambiguous (refused)
//   4. the owner's session answers its loopback challenge: GET /api/collection-owner?ownerId=... on the port in the record, ended after 2 s whatever
//      happens (body included), twice at most. The answer counts only if it is a JSON object naming the record's session instance, home and owner id,
//      with `holding` true or false: true -> busy; false (that live session says it does not hold this lock) -> free. Anything else proves nothing.
//      No token is sent or revealed, and the endpoint changes nothing.
//   5. the computer has restarted since the record was made: proved only by boot-session evidence, never by the wall clock (review finding B): the
//      boot identifier the operating system gives each boot (Linux /proc/sys/kernel/random/boot_id; Windows BootId, counted up at every start;
//      macOS kern.bootsessionuuid) differs; or, where there is none, the time since boot (a monotonic count that starts again at every boot and is
//      not affected by setting the clock) is now well below what the record saw                                    -> free
//   6. the owner's process id no longer exists (process.kill(pid, 0) fails with ESRCH, on Windows and Ubuntu alike) -> free
//   7. otherwise (the process id exists: a hung owner, or an id reused after a crash)                             -> ambiguous (refused)
// If the current record changes while it is being judged (its owner released it meanwhile), it is judged again from the new current record.
// An ambiguous lock is never broken by a command. The documented recovery is to close every Observable window and restart the computer: step 5
// then proves the owner gone (PERSONAL-STANDING-REFRESH.md).
//
// The 'refresh' lock (home.mjs withLock) is taken only inside a collection in a real home. Once this lock is held, a 'refresh' lock file can only be
// what a crashed collection left behind, and it is removed, so a crash does not block the next Refresh for ten minutes. Only the holder of the
// current record ever does this: a contender that does not hold the lock never reaches that step.
import { linkSync, writeFileSync, readFileSync, readdirSync, mkdirSync, unlinkSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { hostname, uptime } from 'node:os';
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { pathIn, rel } from './home.mjs';

export const COLLECTION_LOCK_DIR = 'state/collection-lock';
const KIND = 'observable-personal-collection-lock';
const NAME = /^(\d{12})\.json$/;
const UPTIME_MARGIN_MS = 60_000;   // the uptime count must have fallen by more than this to show a restart
const HEX32 = /^[0-9a-f]{32}$/, ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const CHALLENGE_MS = 2000, CHALLENGE_BODY_MAX = 4096;
const UNSUPPORTED = new Set(['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EXDEV', 'EMLINK']);

export class CollectionLockRefused extends Error {
  constructor(code, detail, record = null) { super(`collection lock: ${code}${detail ? ` (${detail})` : ''}`); this.name = 'CollectionLockRefused'; this.code = code; this.detail = detail || null; this.record = record; }
}

// This process's own locks: ownerId -> { home, epoch }. Released ones are remembered for step 2 above.
const held = new Map(), released = new Set();
export const holdsCollection = (ownerId, homeId) => { const h = held.get(ownerId); return !!h && (homeId === undefined || h.homeId === homeId); };

const pad = n => String(n).padStart(12, '0');
// Boot-session evidence (finding B). The identifier the operating system gives this boot, if it gives one, read once per process (it cannot change
// while the process runs). Never derived from the wall clock.
let bootIdCache;
export function bootSessionId() {
  if (bootIdCache !== undefined) return bootIdCache;
  bootIdCache = null;
  try {
    if (process.platform === 'linux') { const v = readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim(); if (/^[0-9a-f-]{36}$/.test(v)) bootIdCache = `linux:${v}`; }
    else if (process.platform === 'win32') {
      const r = spawnSync('reg', ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management\\PrefetchParameters', '/v', 'BootId'], { encoding: 'utf8', timeout: 5000, windowsHide: true });
      const m = /BootId\s+REG_DWORD\s+0x([0-9a-f]+)/i.exec(r.stdout || ''); if (r.status === 0 && m) bootIdCache = `windows:${parseInt(m[1], 16)}`;
    } else if (process.platform === 'darwin') {
      const r = spawnSync('sysctl', ['-n', 'kern.bootsessionuuid'], { encoding: 'utf8', timeout: 5000 }); const v = String(r.stdout || '').trim(); if (r.status === 0 && /^[0-9A-F-]{36}$/i.test(v)) bootIdCache = `darwin:${v}`;
    }
  } catch { bootIdCache = null; }
  return bootIdCache;
}
const bootNow = () => ({ id: bootSessionId(), uptimeMs: Math.round(uptime() * 1000) });
// Did the computer restart since `boot` was recorded? true only on evidence; false when it is known not to have; null when it cannot be told.
function restartedSince(boot) {
  if (!boot) return null;
  const cur = bootNow();
  if (boot.id && cur.id && boot.id.split(':')[0] === cur.id.split(':')[0]) return boot.id !== cur.id;
  if (Number.isFinite(boot.uptimeMs) && cur.uptimeMs + UPTIME_MARGIN_MS < boot.uptimeMs) return true;
  return null;
}
function dirOf(ctx) { const d = ctx.resolveWrite(pathIn(ctx, COLLECTION_LOCK_DIR)); mkdirSync(d, { recursive: true }); return d; }
const numbers = dir => readdirSync(dir).map(n => NAME.exec(n)).filter(Boolean).map(m => Number(m[1])).sort((a, b) => b - a);
// The newest record. Records are never removed, so what is listed can be read.
function top(dir, ctx) {
  const nums = numbers(dir);
  if (!nums.length) return { epoch: 0, record: null };
  let text; try { text = readFileSync(join(dir, `${pad(nums[0])}.json`), 'utf8'); } catch { return { epoch: nums[0], record: null, unreadable: 'lock-record-unreadable' }; }
  return checked(nums[0], text, ctx);
}
// Exactly the fields this program writes, with the right types, for this home. Anything else cannot be judged: it fails closed.
const HELD_KEYS = new Set(['kind', 'version', 'homeId', 'epoch', 'state', 'ownerId', 'pid', 'hostname', 'boot', 'instance', 'port', 'mode', 'acquiredAt', 'supersedes']);
const RELEASED_KEYS = new Set(['kind', 'version', 'homeId', 'epoch', 'state', 'releasedOwnerId', 'releasedAt']);
function checked(epoch, text, ctx) {
  let r = null; try { r = JSON.parse(text); } catch { return { epoch, record: null, unreadable: 'lock-record-unreadable' }; }
  const bad = why => ({ epoch, record: r, unreadable: why });
  if (!r || typeof r !== 'object' || Array.isArray(r) || r.kind !== KIND || r.version !== 1 || r.epoch !== epoch) return bad('lock-record-not-understood');
  if (r.homeId !== ctx.homeId) return bad('lock-for-another-home');
  if (r.state === 'released') {
    if (Object.keys(r).some(k => !RELEASED_KEYS.has(k)) || !HEX32.test(String(r.releasedOwnerId)) || !ISO.test(String(r.releasedAt))) return bad('lock-record-not-understood');
    return { epoch, record: r };
  }
  if (r.state !== 'held') return bad('lock-record-not-understood');
  const okBoot = b => b && typeof b === 'object' && (b.id === null || (typeof b.id === 'string' && b.id.length <= 80)) && Number.isFinite(b.uptimeMs) && b.uptimeMs >= 0;
  if (Object.keys(r).some(k => !HELD_KEYS.has(k)) || !HEX32.test(String(r.ownerId)) || !Number.isInteger(r.pid) || r.pid <= 0 || typeof r.hostname !== 'string' || !r.hostname
    || !okBoot(r.boot) || typeof r.instance !== 'string' || !Number.isInteger(r.port) || r.port < 0 || r.port > 65535 || !['standing', 'trial'].includes(r.mode) || !ISO.test(String(r.acquiredAt))) return bad('lock-record-not-understood');
  return { epoch, record: r };
}
// Create record number `n` only if that name is free. Throws EEXIST when someone else created it first.
function create(dir, n, record, tag) {
  const tmp = join(dir, `.tmp-${tag}-${n}-${randomBytes(4).toString('hex')}`);
  writeFileSync(tmp, JSON.stringify(record));
  try { linkSync(tmp, join(dir, `${pad(n)}.json`)); }
  catch (e) { if (UNSUPPORTED.has(e.code)) throw new CollectionLockRefused('unsupported-filesystem', `the Personal home's volume does not support hard links (${e.code}); use a local NTFS or ext4 volume`); throw e; }
  finally { try { unlinkSync(tmp); } catch { /* a temporary file left by a refused delete is harmless: it never has a record's name */ } }
}
// The owner's own answer over loopback: { instance, homeId, ownerId, holding } exactly as sent, or null. Each attempt ends after 2 s whatever happens
// (connection, headers or body: a timer destroys the request), and a body over 4 KB is abandoned. Two attempts.
export async function challengeOwner(record) {
  const port = Number(record && record.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  const once = () => new Promise(resolve => {
    let done = false; const finish = v => { if (done) return; done = true; clearTimeout(timer); try { q.destroy(); } catch { /* already ended */ } resolve(v); };
    const q = http.get({ host: '127.0.0.1', port, path: `/api/collection-owner?ownerId=${encodeURIComponent(String(record.ownerId))}`, headers: { host: `127.0.0.1:${port}` }, agent: false }, res => {
      if (res.statusCode !== 200) { res.resume(); return finish(null); }
      let b = ''; res.setEncoding('utf8');
      res.on('data', d => { b += d; if (b.length > CHALLENGE_BODY_MAX) finish(null); });
      res.on('end', () => { try { finish(JSON.parse(b)); } catch { finish(null); } });
      res.on('error', () => finish(null));
    });
    const timer = setTimeout(() => finish(null), CHALLENGE_MS);
    q.on('error', () => finish(null));
  });
  for (let i = 0; i < 2; i++) { const a = await once(); if (a) return a; }
  return null;
}
// What an answer proves about `record`: 'holding', 'not-holding', or null (nothing). Only an explicit, matching answer counts.
export function answerAbout(record, a) {
  if (!a || typeof a !== 'object' || Array.isArray(a)) return null;
  if (a.instance !== record.instance || a.homeId !== record.homeId || a.ownerId !== record.ownerId || typeof a.holding !== 'boolean') return null;
  return a.holding ? 'holding' : 'not-holding';
}
const processExists = pid => { if (!Number.isInteger(pid) || pid <= 0) return true; try { process.kill(pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; } };

// Judge a `held` record (already checked by `checked`): { busy } | { free: reason } | { ambiguous: reason }.
export async function judgeHeld(ctx, record, { challenge = challengeOwner } = {}) {
  if (record.homeId !== ctx.homeId) return { ambiguous: 'lock-for-another-home' };
  if (held.has(record.ownerId)) return { busy: 'this-session-or-process-is-collecting' };
  if (released.has(record.ownerId)) return { free: 'released-by-this-process' };
  if (record.hostname !== hostname()) return { ambiguous: 'held-on-another-computer' };
  const said = answerAbout(record, await challenge(record));
  if (said === 'holding') return { busy: 'another-session-is-collecting' };
  if (said === 'not-holding') return { free: 'owner-session-not-holding' };
  if (restartedSince(record.boot) === true) return { free: 'computer-restarted-since' };
  if (!processExists(record.pid)) return { free: 'owner-process-gone' };
  return { ambiguous: 'owner-process-may-be-running' };
}

async function acquire(ctx, { instance, port, mode, challenge = challengeOwner, hooks = {} } = {}) {
  if (!ctx || ctx.fictionalPreview) throw new CollectionLockRefused('preview-home');
  if (!['standing', 'trial'].includes(mode)) throw new CollectionLockRefused('bad-mode');
  const dir = dirOf(ctx), ownerId = randomBytes(16).toString('hex');
  for (let attempt = 0; attempt < 20; attempt++) {
    const t = top(dir, ctx);
    let freeReason;
    if (t.epoch === 0) freeReason = 'no-earlier-lock';
    else if (t.unreadable) throw new CollectionLockRefused('ambiguous', t.unreadable, t.record);
    else if (t.record.state === 'released') freeReason = 'released';
    else {
      const v = await judgeHeld(ctx, t.record, { challenge });
      if (!v.free) {
        // The owner may have released (or been replaced) while it was being judged, for example a session that released and then closed: judge the
        // current record again rather than refuse on a stale one.
        if (numbers(dir)[0] !== t.epoch) continue;
        if (v.busy) throw new CollectionLockRefused('busy', v.busy, t.record);
        throw new CollectionLockRefused('ambiguous', v.ambiguous, t.record);
      }
      freeReason = v.free;
    }
    if (hooks.afterDecision) await hooks.afterDecision({ epoch: t.epoch, record: t.record, freeReason });
    const n = t.epoch + 1, at = new Date().toISOString();
    const record = { kind: KIND, version: 1, homeId: ctx.homeId, epoch: n, state: 'held', ownerId, pid: process.pid, hostname: hostname(), boot: bootNow(), instance: String(instance || ''), port: Number(port) || 0, mode, acquiredAt: at,
      supersedes: t.epoch ? { epoch: t.epoch, state: t.record.state, ownerId: t.record.ownerId || t.record.releasedOwnerId || null, reason: freeReason } : null };
    held.set(ownerId, { homeId: ctx.homeId, epoch: n, dir });   // before the record exists, so a challenge never sees it unowned
    try { create(dir, n, record, ownerId); }
    catch (e) { held.delete(ownerId); if (e.code === 'EEXIST') continue; throw e; }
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
  return { released: true, written, overridden };
}

export const acquireCollectionLock = (ctx, { instance, port, mode } = {}) => acquire(ctx, { instance, port, mode });
// Read-only, for the command line: what the lock says now and what can be proved about it. Writes nothing.
export async function inspectCollectionLock(ctx) {
  const d = ctx.resolveRead(pathIn(ctx, COLLECTION_LOCK_DIR));
  let t; try { t = top(d, ctx); } catch { return { state: 'none' }; }
  if (t.epoch === 0) return { state: 'none' };
  if (t.unreadable) return { state: 'ambiguous', reason: t.unreadable, epoch: t.epoch };
  if (t.record.state === 'released') return { state: 'free', epoch: t.epoch, releasedAt: t.record.releasedAt };
  const v = await judgeHeld(ctx, t.record);
  const r = t.record, who = { epoch: t.epoch, mode: r.mode, acquiredAt: r.acquiredAt, pid: r.pid, hostname: r.hostname, port: r.port };
  return v.busy ? { state: 'held', reason: v.busy, ...who } : v.free ? { state: 'recoverable', reason: v.free, ...who } : { state: 'ambiguous', reason: v.ambiguous, ...who };
}
// For the offline tests only: the same acquisition with a supplied challenge and deterministic pause points.
export const __acquireCollectionLockForTests = acquire;
