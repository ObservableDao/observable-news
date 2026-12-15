// The real Personal session (prepared 9 December 2026; INACTIVE). It joins the approved run entry to the live interface, and nothing else:
//   - it opens an EXISTING real Personal home (it never creates one) and refuses a fictional preview home;
//   - its server takes no transport; Refresh calls the guarded approved run entry (runApprovedRefresh: plan, nonce, identifier, approval, expiry,
//     per-request permission and endpoint checks, the network guard, single use) at most once per approval given at start;
//   - the run's reading-only stories reach Reading now only through the one-shot hand-over, and only results this session produced for this home are
//     adopted; they are re-decided against the current permissions whenever the interface's state is recomputed (server.mjs, reconcile) and end
//     when the session closes;
//   - there is no second collection mechanism, no background retrieval and no timer. Refresh on open (refresh-on-open.mjs) is not one: when the
//     command line starts a standing session with the setting on, it asks the server once for an ordinary Refresh (openingRefresh); the server never
//     starts one by itself, and a trial session never collects on its own.
// Nothing in the repository starts it: the command line does not import this file, no approval exists and no identifier is active.
import { runApprovedRefresh, runStandingRefresh, standingReadiness } from './real-run.mjs';
import { __serveRealSession } from './server.mjs';
import { refreshOnOpenStatus } from './refresh-on-open.mjs';

// Two separate modes, chosen when the session starts and fixed until it closes (PR 2, 12 December 2026; decision 6):
//   'standing'  Refresh runs runStandingRefresh: active standing approvals only. It never reads the trial plan as authority and never consumes,
//               resets or converts a trial approval (it reads the trial's historical evidence only to verify eligibility, read-only).
//   'trial'     Refresh runs the single-use approved plan given at start, once (the controlled trial, unchanged).
// Neither falls back to the other. Opening either makes no request. Both take the same collection lock (collection-lock.mjs) around a Refresh.
export class SessionRefused extends Error { constructor(code) { super(code); this.code = code; } }
const ALLOWED = ['mode', 'approved', 'port', 'log', 'onStop'];   // onStop: what the command line does when the page asks to close (it closes the session first)

// `mode`: 'standing' or 'trial'. `approved`: for a trial session, { plan, nonce } or null (then Refresh says no approved run is available); never
// accepted in a standing session.
export async function startRealSession(ctx, options = {}) {
  const bad = Object.keys(options).filter(k => !ALLOWED.includes(k)); if (bad.length) throw new SessionRefused(`unknown-option:${bad.join(',')}`);
  return start(ctx, options, (c, a) => runApprovedRefresh(c, a), (c, o) => runStandingRefresh(c, o));
}

async function start(ctx, { mode, approved = null, port = 0, log = () => {}, ...test } = {}, runEntry, standingEntry) {
  if ('autoStart' in test) throw new SessionRefused('a-real-session-never-refreshes-on-opening');
  if (!ctx || ctx.fictionalPreview) throw new SessionRefused('a-real-session-never-uses-a-fictional-preview-home');
  if (!['standing', 'trial'].includes(mode)) throw new SessionRefused('a-real-session-needs-a-mode');
  if (mode === 'standing') {
    if (approved !== null) throw new SessionRefused('a-standing-session-takes-no-single-use-approval');
    // The interface's readiness (U1): read-only, from the persisted record; it never requests anything (real-run.mjs, standingReadiness).
    return __serveRealSession(ctx, { port, log, sessionMode: 'standing', runStanding: o => standingEntry(ctx, o), readiness: t => standingReadiness(ctx, { now: t }), refreshOnOpen: t => refreshOnOpenStatus(ctx, { now: t }), ...test, autoStart: false });
  }
  if (approved !== null && (typeof approved !== 'object' || !approved.plan || typeof approved.nonce !== 'string')) throw new SessionRefused('bad-approved-run');
  let pending = approved;   // one approval, one run: after it, Refresh needs a new approval
  // The session's stop signal goes with the run: closing the session refuses every later request of that run and aborts one in flight.
  const runOnce = async signal => { if (!pending) return null; const a = pending; pending = null; return runEntry(ctx, { plan: a.plan, nonce: a.nonce, signal }); };
  return __serveRealSession(ctx, { port, log, sessionMode: 'trial', runOnce, refreshOnOpen: t => refreshOnOpenStatus(ctx, { now: t }), ...test, autoStart: false });
}

// For the offline tests only (not reachable from the command line, a file or the environment): the same session, with the run entries' own offline
// seams (real-run.mjs: __executeWithTransportFactory for a trial, __runStandingForTests for a standing session) and a fake site builder and clock.
export const __startRealSessionForTests = (ctx, { runEntry, standingEntry, mode, ...options }) => start(ctx, { mode: mode || (standingEntry ? 'standing' : 'trial'), ...options }, runEntry, standingEntry);
