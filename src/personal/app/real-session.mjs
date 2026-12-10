// The real Personal session (prepared 9 December 2026; INACTIVE). It joins the approved run entry to the live interface, and nothing else:
//   - it opens an EXISTING real Personal home (it never creates one) and refuses a fictional preview home;
//   - its server takes no transport; Refresh calls the guarded approved run entry (runApprovedRefresh: plan, nonce, identifier, approval, expiry,
//     per-request permission and endpoint checks, the network guard, single use) at most once per approval given at start;
//   - the run's reading-only stories reach Reading now only through the one-shot hand-over, and only results this session produced for this home are
//     adopted; they are re-decided against the current permissions whenever the interface's state is recomputed (server.mjs, reconcile) and end
//     when the session closes;
//   - there is no second collection mechanism, no background retrieval and no timer.
// Nothing in the repository starts it: the command line does not import this file, no approval exists and no identifier is active.
import { runApprovedRefresh } from './real-run.mjs';
import { __serveRealSession } from './server.mjs';

export class SessionRefused extends Error { constructor(code) { super(code); this.code = code; } }
const ALLOWED = ['approved', 'port', 'log', 'onStop'];   // onStop: what the command line does when the page asks to close (it closes the session first)

// `approved`: { plan, nonce } for the single-use controlled trial, or null (then Refresh says no approved run is available).
export async function startRealSession(ctx, options = {}) {
  const bad = Object.keys(options).filter(k => !ALLOWED.includes(k)); if (bad.length) throw new SessionRefused(`unknown-option:${bad.join(',')}`);
  return start(ctx, options, (c, a) => runApprovedRefresh(c, a));
}

async function start(ctx, { approved = null, port = 0, log = () => {}, ...test } = {}, runEntry) {
  if ('autoStart' in test) throw new SessionRefused('a-real-session-never-refreshes-on-opening');
  if (!ctx || ctx.fictionalPreview) throw new SessionRefused('a-real-session-never-uses-a-fictional-preview-home');
  if (approved !== null && (typeof approved !== 'object' || !approved.plan || typeof approved.nonce !== 'string')) throw new SessionRefused('bad-approved-run');
  let pending = approved;   // one approval, one run: after it, Refresh needs a new approval
  // The session's stop signal goes with the run: closing the session refuses every later request of that run and aborts one in flight.
  const runOnce = async signal => { if (!pending) return null; const a = pending; pending = null; return runEntry(ctx, { plan: a.plan, nonce: a.nonce, signal }); };
  return __serveRealSession(ctx, { port, log, runOnce, ...test, autoStart: false });
}

// For the offline tests only (not reachable from the command line, a file or the environment): the same session, with the run entry's own offline
// seam (real-run.mjs, __executeWithTransportFactory: the same execute() as the real entry, with a transport over local fictional servers) and a fake
// site builder and clock.
export const __startRealSessionForTests = (ctx, { runEntry, ...options }) => start(ctx, options, runEntry);
