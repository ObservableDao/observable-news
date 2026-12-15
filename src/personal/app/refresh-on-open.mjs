// Refresh on open (15 December 2026): an optional setting, off unless Dream turns it on at the command line. When it is on, starting an everyday
// (standing) session with `start` counts as one press of Refresh, made once by the program at the start of that session. It is the same Refresh as a
// press (server.mjs doRefresh, real-run.mjs runStandingRefresh) with every gate, narrowed to the standing approvals the setting was confirmed for.
//   - Default off. A missing, empty or malformed record is off. Preview homes and trial sessions never use it.
//   - Turned on only from the command line, with a typed confirmation that lists the approvals it covers; no page can turn it on.
//   - Turned off from the command line or the page; that only narrows, so it needs no confirmation. It applies from the next start.
//   - An approval covers the trigger only if its id was confirmed: listed when the setting was turned on, or granted (or renewed) at the command line
//     while the setting was on, whose grant text then said so. An approval granted any other way waits until the setting is confirmed again.
//   - Nothing here makes a request, starts a timer or retries anything: the session's start (cli-real.mjs) calls the server's openingRefresh once.
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { pathIn, atomicWrite, withLock, loadUser } from './home.mjs';
import { readLedger, currentRecord, currentScopes, approvalStatus } from './standing-ledger.mjs';
import { scopeCode } from './standing-scope.mjs';

export const REFRESH_ON_OPEN_FILE = 'config/refresh-on-open.json';
const ID = /^[0-9a-f]{24}$/, MAX_IDS = 2000;
const isoDay = ms => new Date(ms).toISOString().slice(0, 10);
const iso = s => typeof s === 'string' && !Number.isNaN(Date.parse(s)) && new Date(Date.parse(s)).toISOString() === s;
export class RefreshOnOpenRefused extends Error { constructor(code, detail) { super(`refresh on open: ${code}${detail ? ` (${detail})` : ''}`); this.code = code; this.detail = detail || null; } }

// The setting as recorded: { state: 'off' } (no record), { state: 'unreadable', code } (treated as off), or { state: 'on', enabledAt, confirmed: Set }.
// Strict: exactly { enabledAt, confirmedApprovals }, nothing repaired.
export function readRefreshOnOpen(ctx) {
  if (!ctx || ctx.fictionalPreview) return { state: 'off' };
  let f; try { f = ctx.resolveRead(pathIn(ctx, REFRESH_ON_OPEN_FILE)); } catch { return { state: 'unreadable', code: 'path-refused' }; }
  if (!existsSync(f)) return { state: 'off' };
  let v; try { v = JSON.parse(readFileSync(f, 'utf8')); } catch { return { state: 'unreadable', code: 'not-json' }; }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { state: 'unreadable', code: 'not-an-object' };
  const keys = Object.keys(v);
  if (keys.length !== 2 || !keys.includes('enabledAt') || !keys.includes('confirmedApprovals')) return { state: 'unreadable', code: 'fields' };
  if (!iso(v.enabledAt)) return { state: 'unreadable', code: 'enabledAt' };
  const ids = v.confirmedApprovals;
  if (!Array.isArray(ids) || ids.length > MAX_IDS || ids.some(x => typeof x !== 'string' || !ID.test(x)) || new Set(ids).size !== ids.length) return { state: 'unreadable', code: 'confirmedApprovals' };
  return { state: 'on', enabledAt: v.enabledAt, confirmed: new Set(ids) };
}

// The approvals a Refresh could use now (current, active and usable, for a subscribed source), from the ledger as it is now. The Refresh applies
// every gate again itself. Read only.
function usableApprovals(ctx, now) {
  const { ledger } = readLedger(ctx), today = isoDay(now), cur = currentScopes(ctx, today);
  if (cur.unusable) return { ledger, rows: [], unusable: cur.unusable };
  const rows = [], user = loadUser(ctx);
  for (const s of cur.cfg.sources.filter(x => user.subscriptions[x.id] === true)) {
    const r = currentRecord(ledger, s.id); if (!r) continue;
    const st = approvalStatus(r, cur.scopes.get(s.id), today);
    if (st.usable) rows.push({ sourceId: s.id, approvalId: r.id, code: scopeCode(r.ceiling.digest) });
  }
  return { ledger, rows, unusable: null };
}

// What Refresh on open would cover now: { state, covered: [{ sourceId, approvalId }], uncovered: [sourceId], code? }. state is 'off', 'unreadable',
// 'on' or 'unknown' (the approvals cannot be read: nothing is covered). Read only.
export function refreshOnOpenStatus(ctx, { now = Date.now() } = {}) {
  const s = readRefreshOnOpen(ctx);
  if (s.state !== 'on') return { state: s.state, covered: [], uncovered: [], ...(s.code ? { code: s.code } : {}) };
  let u; try { u = usableApprovals(ctx, now); } catch (e) { return { state: 'unknown', enabledAt: s.enabledAt, covered: [], uncovered: [], code: e.code || 'ledger-unreadable' }; }
  if (u.unusable) return { state: 'unknown', enabledAt: s.enabledAt, covered: [], uncovered: [], code: 'configuration-unusable' };
  return { state: 'on', enabledAt: s.enabledAt, covered: u.rows.filter(r => s.confirmed.has(r.approvalId)).map(r => ({ sourceId: r.sourceId, approvalId: r.approvalId })),
    uncovered: u.rows.filter(r => !s.confirmed.has(r.approvalId)).map(r => r.sourceId) };
}

// The text the person reads before turning it on, and what would be recorded. Read only.
export function prepareEnable(ctx, { now = Date.now() } = {}) {
  if (!ctx || ctx.fictionalPreview) throw new RefreshOnOpenRefused('preview-home', 'Refresh on open exists only in the real Personal home');
  const u = usableApprovals(ctx, now);
  if (u.unusable) throw new RefreshOnOpenRefused('configuration-unusable', u.unusable);
  const list = u.rows.map(r => `  ${r.sourceId}: standing approval ${r.approvalId}, scope code ${r.code}`).join('\n');
  const text = `Refresh on open
When this is on, starting Observable Personal with \`start\` counts as one press of Refresh, made once at the start of that session.
It is the same Refresh as a press: only the sources below that are due are requested, within their standing approvals, limits, holds, back-off and
request budget. Nothing is retried and nothing is collected later on its own. Opening, reloading or navigating a page, a new tab or window, and the
passage of time never start collection. A trial session never collects on its own.
Skip it once with \`start --no-refresh\`. Turn it off with \`refresh-on-open --disable\` or the Turn off button in Details or on Sources.

It would cover these standing approvals:
${list}
An approval granted or renewed later is covered only if it is granted at the command line while Refresh on open is on (its grant text then says so).`;
  return { rows: u.rows, ledgerRevision: u.ledger.revision, text };
}

// Record exactly what was shown. Under the standing-approvals lock, the ledger must still be at the revision that was read and the approvals must be
// the same; otherwise nothing is recorded ('approvals-changed-while-open').
export function confirmEnable(ctx, prepared, typed, { now = Date.now() } = {}) {
  if (typed !== 'enable') return Promise.reject(new RefreshOnOpenRefused('not-confirmed', 'type enable exactly to turn it on; nothing was recorded'));
  if (!prepared.rows.length) return Promise.reject(new RefreshOnOpenRefused('nothing-to-cover', 'no source has an active standing approval'));
  return withLock(ctx, 'standing', async () => {
    const fresh = prepareEnable(ctx, { now });
    const same = fresh.ledgerRevision === prepared.ledgerRevision && fresh.rows.map(r => r.approvalId).join() === prepared.rows.map(r => r.approvalId).join();
    if (!same) throw new RefreshOnOpenRefused('approvals-changed-while-open', 'the standing approvals changed while this was open; nothing was recorded');
    const rec = { enabledAt: new Date(now).toISOString(), confirmedApprovals: prepared.rows.map(r => r.approvalId) };
    atomicWrite(ctx, REFRESH_ON_OPEN_FILE, rec);
    return rec;
  });
}

// A grant or renewal made at the command line: its id is added only to the setting its confirmation DISPLAYED (`shown`, read when the text was
// shown, before the source id was typed), and only if that same setting is still in force now, under the standing-approvals lock. Conservative:
// shown off (or unreadable, or nothing shown) is never added, even if Refresh on open was turned on while the confirmation was pending; shown on, then
// turned off, or turned off and on again (a different setting, with a different enabledAt), is not added. Nothing is ever turned on here.
export function coverGrantedApproval(ctx, approvalId, { shown = null } = {}) {
  if (!ID.test(String(approvalId)) || !shown || shown.state !== 'on' || !iso(shown.enabledAt)) return Promise.resolve(false);
  return withLock(ctx, 'standing', async () => {
    const s = readRefreshOnOpen(ctx); if (s.state !== 'on' || s.enabledAt !== shown.enabledAt) return false;
    if (s.confirmed.has(approvalId)) return true;
    atomicWrite(ctx, REFRESH_ON_OPEN_FILE, { enabledAt: s.enabledAt, confirmedApprovals: [...s.confirmed, approvalId] });
    return true;
  });
}

// Turn it off: the record is removed (absent is off). Works whatever the record holds. Returns whether anything changed.
export function disableRefreshOnOpen(ctx) {
  if (!ctx || ctx.fictionalPreview) return Promise.resolve({ changed: false });
  return withLock(ctx, 'standing', async () => {
    const f = ctx.resolveWrite(pathIn(ctx, REFRESH_ON_OPEN_FILE));
    if (!existsSync(f)) return { changed: false };
    rmSync(f, { force: true });
    return { changed: true };
  });
}

// One line for the grant and renew text (the grant wording itself is in cli-real.mjs), from the setting as read when the text is shown.
export const grantCoverLine = shown => (shown && shown.state === 'on'
  ? 'Refresh on open is on: confirming also lets starting Observable count as one Refresh for this source.'
  : 'Refresh on open is off: confirming does not make starting Observable collect this source.');
