# Personal: the real session (prepared 9 December 2026; INACTIVE)

The narrow integration between the authorised run entry and the live Personal session, requested on 9 December (21:43). **Nothing is activated**: no real home exists or is created, no identifier is active, no approval exists, and nothing in the command line or the repository starts a real session. Tests use temporary homes, fictional data and a local fictional publisher only.

## The production boundary

| | Fictional preview (unchanged) | Real session (`src/personal/app/real-session.mjs`) |
|---|---|---|
| Home | a fictional preview home only | an existing real home only; a preview home is refused; no home is ever created |
| Requests | an injected fixture transport; nothing leaves the computer | no transport is accepted; Refresh calls the guarded approved run entry (`runApprovedRefresh`): plan, nonce, identifier, approval and expiry, per-request permission and endpoint checks, the network guard, single use |
| Refresh | the fixture refresh | at most one run per approval given at start; afterwards "No approved run is available" (the standing-approval design for ordinary use after V1 is a later step) |
| Hand-over | `adoptTransient` / `adoptRun` | only results this session produced, for this home, after it started; a result from another session or home, a copy, or an earlier one is refused |
| Destinations | reserved fictional hosts show the "Fictional destination" page | the item's own link (after the link-host check), 302 |
| Start options | test options as before | `approved`, `port`, `log` only; any other option (a transport, a fetch function, a mode, a clock, a runner) is refused |

The server module does not import the run entry: the real session passes it in. Only `real-session.mjs` imports the run entry, and nothing imports `real-session.mjs` (pinned by P5A-27). The offline tests use the run entry's own offline seam (`__executeWithTransportFactory`: the same `execute()` as the real entry, with a transport over local fictional servers), through `__startRealSessionForTests`, which the command line cannot reach.

## Lifecycle tested (fictional, offline)

`test/personal-real-session.test.mjs`: RS-1 boundary (preview refused, every extra option refused, no transport, the preview refuses a real home and still works on its own, the command line cannot start a real session); RS-2 one authorised run, robots.txt then the one feed, Reading now, a second Refresh makes no request, the original destination through `/go/`, a saved link keeps the link and note and never the wording, disabling the source removes its stories, a rebuild, the state endpoint, the logs and the run record hold no wording, closing ends every story; RS-3 permission withdrawal applied on the next request, including a change that keeps the configuration's size and modification time; RS-4 results from another home, another session, a copy, or before the session started are never adopted; RS-5 a source suspended by its publisher's answer is cleared from Reading now and shown as suspended. Browser storage stays unused (P5A-79).

## Found and corrected while connecting it

* **Every build of a real home failed.** A real home was given an empty array as its library, and the shared builder reads `library.items`. It now gets an empty library of the right shape. A real snapshot still refuses fixture-looking stories (a safeguard), which is why the tests use one reading-only source.
* **Cache invalidation by content.** The interface's state was cached by file size and modification time; a change that kept both could be missed. The small control files are now compared by content.

## What remains before a real first run

A real Personal home and configuration (separate approval), the identifier activation record (per-source identification, #58), an exact first-run plan with its approval, and P5C approval. After the controlled trial and V1 review, ordinary Refresh would move to the standing per-source approval design (`docs/product/PERSONAL-ORDINARY-REFRESH-DESIGN-NOTE.md`, in #47) rather than a new plan each time. No background retrieval.

## Corrections after review (10 December 2026, 01:24)

Reproduced on the reviewed head `b37a573` with the offline tests run against it:

* **Opening started collection.** With its production defaults the real session inherited `autoStart = true`: opening it made two requests (robots.txt and the feed) and would have spent the trial's approval. **Corrected:** a real session never refreshes on opening (an `autoStart` option is refused); opening loads the existing state and builds the pages if there are none; only Refresh starts the approved run. The fictional preview's startup is unchanged. RS-6 tests the production defaults (no `autoStart` option given).
* **Closing during collection.** With a delayed fictional response, closing the session did not stop the run: the request in flight completed, the next feed was still requested, and two stories were adopted into the closed session. **Corrected:** closing fires a stop signal that the run entry accepts as its one optional `signal` (it can only stop: once fired, every later request is refused as `session-closed`, and a request on the wire is aborted); a result that arrives after closing is discarded and its hand-over drained; a closed session adopts nothing. The interrupted approval stays spent (it was spent before the first request). RS-7; P5A-101 for the run entry.
* **Refresh status.** The real session called every finished run "ok". **Corrected:** each run is reported as `ok`, `partial` or `failed`, with counts of sources read, suspended or held for review, not available now, and failed; the last successful refresh (at least one source read) is kept apart from the last attempt; the status line, the Sources page and `/api/state` say which. RS-8.
* **Attribution.** Reading now showed the source's name but not its reviewed attribution line. It now shows the configured attribution (for RUSI, "Source: Royal United Services Institute (RUSI)") beside every story.

**Actual build.** `test/personal-real-build.test.mjs` (CI only) runs the real session on a temporary real-mode home with the ACTUAL Astro and Pagefind build and a real Chrome: RB-1 (empty store and library, no fictional or sample material presented as real, Personal identity, Reading now with attribution, refresh-to-readable recorded, no publisher wording in browser storage (local storage holds only the theme and density preferences the pages already keep; no session storage, IndexedDB, cookies or caches), no wording in any file including the decompressed Pagefind index, or in the logs, clean shutdown); RB-2 (the command line's `start` with production defaults: the actual build on opening, no request, the approval unspent; `stop` closes it).

**Command line for the trial.** `npm run personal:real -- <init|configure|identify|plan|approve|start|status|stop>` (`src/personal/app/cli-real.mjs`): it works only on a real home, collects nothing itself, and reaches a publisher only through the real session's Refresh and the approved run entry. Tests CR-1 to CR-3. Runbook: `PERSONAL-RUSI-TRIAL-RUNBOOK-WINDOWS.md`.
