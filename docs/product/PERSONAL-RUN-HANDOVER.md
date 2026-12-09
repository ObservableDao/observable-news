# Personal: adopting an approved run's reading-only stories into the session (9 December 2026)

Status: a small wiring change, fictional data and local test servers only. **The real entry stays inactive**: nothing calls `runApprovedRefresh`, no approval exists, the operator identifier is inactive, and the server and command line do not import the real-run module (P5A-79, P5A-92). This creates no second collection mechanism.

## What already existed

`runApprovedRefresh` (`src/personal/app/real-run.mjs`) returns a content-free part (the run record, per-source statuses and counts) **and a one-shot `takeTransient()` function** that hands the reading-only stories over exactly once (P5A-77). Earlier wording that the real entry "returns counts only" describes the state before the P5A corrective review and is corrected here: since #50 it returns counts and the one-shot hand-over.

## What this adds

`adoptRun(session, result)` (`src/personal/app/transient-handoff.mjs`) and the server method `adoptRun(result)`:

* takes the stories through the one-shot hand-over and passes them to the existing `adoptTransient`;
* refuses a result that is not a run result (a serialised or logged copy carries no hand-over), and a result whose hand-over was already taken (a second adoption cannot clear or replace what the first showed);
* adopts nothing from a superseded run, and only stories of sources the run actually read;
* returns a count only.

Unchanged safeguards: the approved-run entry with its plan, nonce, expiry and single use; the per-request permission and endpoint checks (`permitNow`); the network guard; nothing written (store, run record, health, snapshot, search index, logs); a withdrawal, unsubscription or changed address ends a story on the next request (`reassessTransient`); shutdown ends it.

## Why RUSI

RUSI's narrow none-declared interpretation (headline-and-link reading, attribution, cessation on request) uses exactly this path: its stories are shown on Reading now and never kept. RUSI is not a policy-required source, so it does not depend on the item-level work in #54. A policy-required reading-only source relies on #54's per-item re-decision of transient stories.

## Tests

P5A-90 (an approved run over a local fictional publisher adopted by the running session; shown; second adoption refused without clearing; serialised copy refused; nothing in any file after a rebuild; withdrawal ends it; restart ends it), P5A-91 (superseded run; a source the run did not read), P5A-92 (the real entry stays unreachable from the server and the command line).
