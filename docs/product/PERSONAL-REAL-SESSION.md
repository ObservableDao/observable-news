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

**Two sessions (since PR 2).** `start` opens the **standing** session: Refresh collects the sources with an active standing approval, within the everyday budget, and uses no single-use approval. `start --trial` opens the **single-use trial** session described here, which runs one prepared, approved plan at most once. Opening either makes no request. A standing session never consumes, resets or converts a trial approval; it reads trial evidence (through recorded eligibility) only. See [PERSONAL-STANDING-REFRESH.md](PERSONAL-STANDING-REFRESH.md).

**Command line for the trial.** `npm run personal:real -- <init|configure|identify|plan|approve|start --trial|status|stop>` (`src/personal/app/cli-real.mjs`): it works only on a real home, collects nothing itself, and reaches a publisher only through the real session's Refresh and the approved run entry. Tests CR-1 to CR-3. Runbook: `PERSONAL-RUSI-TRIAL-RUNBOOK-WINDOWS.md`.

**Standing approvals, PR 1 (12 December 2026).** The same command line also has `eligibility`, `grant`, `renew`, `withdraw` and `approvals`. They record standing per-source approvals offline, and nothing collects through them yet. See `PERSONAL-STANDING-APPROVALS.md`.

## Correction after the first trial attempt (11 December 2026)

**What happened.** On Dream's Windows laptop at `67f3029` the first controlled RUSI trial was prepared and approved correctly (plan `4b6cc401…c5fa`). Refresh then failed at once for both sources: `robots.txt unreachable (network-disabled)`. The real command line installs the process-wide network guard (`installNetworkGuard()` in `cli-real.mjs`). That guard replaces `https.request` with a function that refuses, and refuses sockets to anything but loopback. The production transport (`createProductionTransport`) connected through the shared `guardedFetch`, which calls `https.request`, so the guard refused the authorised run along with everything else. The existing tests did not cover this boundary: RB-1 uses the offline transport seam, and RB-2 starts the actual command line but does not press Refresh.

**Evidence that RUSI received nothing.** The guard's replacement throws synchronously, inside `https.request`, before a DNS lookup or a socket exists. The offline reproduction of the same run (RN-1, below, against `67f3029`) recorded the same reasons, with zero DNS lookups, zero connections and zero requests at the fictional publisher. The run record nevertheless says `"requests": 1`: the transport counted the robots.txt attempt before handing it to the connection. That field counts attempts, not requests sent. The approval was spent (correctly, before the first request), and the attempt started the per-source interval and the origin batch period. Those records are kept as they are.

**The correction: an approved connector, not an exception to the guard.** The guard stays installed for the whole session and still refuses `fetch`, `https.request`/`get`, `http` to anything but loopback, and every socket to a non-loopback host. It now issues one capability, `issueApprovedConnector(urls)`. Only `createProductionTransport` calls it (a test pins this), with exactly the plan's feed addresses and their origins' `robots.txt`, and it is revoked when the run ends (`close()`, called by the run entry in a `finally`). A connector:

* accepts a request only for one of those exact, normalised https addresses: default port, no credentials, no fragment, a public host;
* connects through the guarded lookup (every DNS answer must be public, checked at connect time), on port 443 only, with a fresh per-request agent (no connection reuse) and TLS certificate and host-name validation forced on (`rejectUnauthorized: true`, server name set);
* marks the sockets it creates. The guard lets a non-loopback socket connect only if it carries a live connector's mark for exactly that host, port and lookup. A socket anyone else makes, even to the approved host while the run is in progress, is refused;
* refuses everything once revoked.

All the transport's own safeguards still apply, in the same order, before anything reaches the connector:
* exact endpoints;
* permission, subscription, identifier and expiry rechecks immediately before every request;
* robots.txt;
* the request budget, the spacing between requests, the per-source interval and the origin batch period;
* no redirects and no retries;
* cancellation when the session closes.

The connector is a second, independent check of the destination at the connection itself.

*Why not the alternatives.* Removing the guard, or lifting it around Refresh, would let any code in the process reach any host during the run. An unrestricted "real mode" would do the same for the whole session. A separate collection process would also be sound, but it would need the approval, the home's state and the reading-only hand-over (which must never be written) to cross a process boundary. The connector keeps the reviewed run entry and hand-over exactly as they were, and narrows the exception to the plan's own addresses for the length of one run.

*Security implications.* The connector is reachable by any code running in the same process: the guard is a safety net against accidental or misdirected requests, not a sandbox against hostile code that is already running. That was already true of the guard. Even through the connector, only the plan's exact addresses can be requested, only while that run is live. The connector does not widen what a plan can approve. The plan, the typed hash, single use, the home binding and the per-request checks decide that, unchanged.

**Also corrected (found while testing this).** Node's own `net.connect`, `net.createConnection` and agents call `socket.connect` with one internal `[options, callback]` array. The guard read that form as "no host" and treated it as loopback, so `net.connect({ host: 'example.com', port: 443 })` was not refused (verified offline against `67f3029`). Nothing in Personal used it, so the trial was not affected. The guard now reads both forms (RN-4).

**Run record.** The record keeps `requests` (attempts, as the budget counts them) and adds `wire: { attempted, answered, refusedLocally, noAnswer }`:
* `answered`: an HTTP response arrived, which is evidence the publisher received the request.
* `refusedLocally`: refused inside this program before anything was sent.
* `noAnswer`: the attempt produced no HTTP response. This does **not** establish that an HTTP request was sent or reached the publisher. A DNS, connection or TLS failure comes before any HTTP request is transmitted, while a timeout or cancellation may come after one.

Records written before this change have no `wire` field and do not distinguish these cases. The first trial's record is not changed.

**Regression tests** (`test/personal-real-network.test.mjs`, offline, on every platform):
* **RN-1** drives the actual command line (`init`, `configure`, `identify`, `plan`, `approve`, `start`), presses Refresh through the session's API, and lets `runApprovedRefresh` and `createProductionTransport` run unmodified. Below the guard, a test-only interceptor (`test/wire-interceptor.mjs`) answers DNS for one fictional host with a public-looking address and turns its connections into loopback connections to a local TLS server. That server presents a certificate for the fictional host from a throwaway CA made at test time (`test/tls-test-cert.mjs`). RN-1 checks that:
  * opening makes no request;
  * Refresh makes exactly robots.txt and the two approved feed requests, once each, identified, over validated TLS, each through its own guarded connection;
  * Reading now shows the stories;
  * a second Refresh is refused (`no-approved-run`, `approval-already-used`);
  * while the session runs, direct `https.request`, `https.get`, `fetch`, `http.request` and a socket to the approved host itself are still refused;
  * the run record holds counts only.
* **RN-2** covers the connector's limits and revocation.
* **RN-3** pins that only the production transport obtains a connector, and that the preview command line and server reach none.
* **RN-4** covers the socket forms.
* **RN-5** covers the run-record accounting.

All five fail against `67f3029` and pass with the correction. P5A-25's "no connection reuse" check now asserts the per-request agent (keep-alive off, one socket), forced certificate validation and the server name, instead of `agent: false`.

**EASA.** The structure inspection command (`scripts/inspect-easa-structure-personal.mjs`) runs in its own process, uses `guardedFetch` directly and never installs the Personal guard, so it does not have this conflict. It is unchanged and was not run.

## Second review corrections (11 December 2026, PR #63)

**A. Cancellation and the time limit now cover the whole response.** ChatGPT's review found that the transport removed its joined abort signal's listeners as soon as the connector resolved, which is when the response headers arrive. That signal joins the fetcher's time limit and the session's stop. From then on, neither could reach a response whose body was still being read.

Reproduced through the actual production transport and the offline TLS interceptor, before the correction. The publisher sent headers and a first part of the body, then stalled; the time limit was 5 s:

| Case | Before | After |
|---|---|---|
| with the session's stop signal (the real-session path) | still reading after 15 s, connection open | ended at 5.0 s, `timeout` |
| stop signal fired mid-body | still reading after 17 s | ended at once, `session-closed` |
| gzip body that stalls, even **without** a stop signal | still reading after 15 s | ended at 5.0 s, `timeout` |
| without a stop signal (control) | ended at 5.0 s but recorded as `ECONNRESET` | ended at 5.0 s, `timeout` |

The gzip case is a second cause. The connector decompressed with `res.pipe(...)`, which does not pass destruction on: when the time limit destroyed the response, the decompressor never ended.

The correction:
* **Connector.** The connector itself handles the abort signal for the whole response: headers, body and decompression. Aborting destroys the request, the response and the body stream together, so the reader gets an error at once and the socket closes. The body always runs through `stream.pipeline` (a decompressor or a pass-through), so destroying either end destroys both. The signal's listener is removed when the body closes, however it ends.
* **Transport core.** The joined signal stays attached until the body is read to the end, abandoned, too large, failed or aborted. A stop during the body is recorded as `session-closed`, not `timeout`.

No limit changed (the reviewed plan still has `timeoutMs` 20000 and spacing 2000), and nothing retries.

The plan's time limit is measured from when the fetcher hands the request to the transport, so it includes the spacing wait. With the reviewed limits that leaves at least 18 s for the request itself. This is unchanged.

The shared `guardedFetch` used by Public has the same `pipe` pattern. Personal no longer uses it, and it is not changed here.

**B. Coverage while the connector is live, and TLS refusal in CI.**
* **RN-7** holds a feed body stalled with the approved connector live. While that request is in flight it checks that every direct route out is still refused, and makes no new connection: `https.request`, `https.get`, `fetch`, `http.request`, `net.connect` and `socket.connect` to the approved host. It then closes the actual session. The in-flight body is aborted, the run ends and records `session-closed` within 3 s, the second feed is never requested, nothing is adopted, and the approval stays spent.
* **RN-8** checks TLS validation on the production path:
  * a certificate from a CA that is never trusted is refused (`UNABLE_TO_VERIFY_LEAF_SIGNATURE`);
  * a trusted certificate for another host name is refused (`ERR_TLS_CERT_ALTNAME_INVALID`);
  * in both cases the TCP connection is made but no HTTP request reaches the publisher, and the record shows an attempt without an answer.
* **RN-6** checks that a stalled body ends within the time limit (plain and gzip, with and without the stop signal), that no listener is left on the stop signal, and that the connection is closed.
* **RN-9** checks the same clean-up on success, an oversized body, an oversized compressed body and a connection dropped mid-body.

RN-6 and RN-7 fail on the reviewed head `358d386` and pass with the correction. RN-8 and RN-9 pass on both: they are new coverage, not regressions.

**C. Wording.** `noAnswer` is redefined as above, in the code, the run-record comment and this document. The field names and `requests` are unchanged.

**D. Node compatibility.** The first version of the test helper trusted its test CA through `tls.setDefaultCACertificates`, which needs Node 22.19+ or 24.5+, while the project supports Node 22 or newer. The TLS scenarios now each run in their own Node process. That process trusts only the throwaway CA, through `NODE_EXTRA_CA_CERTS`, which every Node release reads at start, so they run on any supported Node and are skipped nowhere. The application's runtime requirement is unchanged, and production code needs no TLS test API.
