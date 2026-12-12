# Personal: standing approvals PR 2, the everyday Refresh

Design: "Observable Personal: standing approvals PR 2, everyday Refresh design", accepted by Dream on 12 December 2026 with decisions 1 to 7 approved and requirements A to F. PR 1 (the ledger, eligibility and commands) is [PERSONAL-STANDING-APPROVALS.md](PERSONAL-STANDING-APPROVALS.md).

This PR adds the everyday Refresh: pressing Refresh in a standing session collects the sources that have an active standing approval, within a fixed budget, and shows each origin's stories as soon as that origin is finished. There is still no background collection, no automatic retry and no scheduler. Nothing runs unless Refresh is pressed.

## Two sessions

| Command | Session | What Refresh does |
|---|---|---|
| `start` | standing | Collects the sources with an active standing approval that are due, within the budget below. Uses no single-use approval. |
| `start --trial` | single-use trial | Runs one prepared, approved plan, at most once (unchanged from before; only the command gained `--trial`). |

Opening either session makes no request. The page shows which session is open. The modes are fixed when the session opens: the standing session refuses an `approved` plan, and each session accepts only its own run entry.

**Trial evidence is read, never used up.** A standing approval rests on recorded trial eligibility, which reads the trial's own run record and plan copy. The standing session never consumes, resets or converts a single-use approval (SS-5 compares the single-use ledger byte for byte). Standing run records are written as `<time>-standing-<batchId>.json` with `kind: "standing"`; trial records now carry `kind: "trial"`, and eligibility refuses any record whose kind is not a trial (`not-a-single-use-trial-record`), so a standing run can never be counted as trial evidence. Older trial records without a kind are still read as trial records, so Dream's RUSI evidence (`2026-12-11T22-40-33-050Z.json`) stays valid.

Dream's RUSI approvals, configuration, health state and saved link are not touched by this PR: no migration rewrites them.

## Budget (decisions 1, 2, 5)

* **45 seconds** hard collection deadline from the press. At 45 s every request still open is cancelled, including a body still arriving and its decompression.
* **No new request after 40 seconds.** The cut-off is checked at the actual request boundary, after the spacing wait, so a request that would start at 40.5 s because of spacing is not started.
* **At most 20 requests** per Refresh, robots.txt included, so at most 19 feeds at one origin.
* **Sequential**: one request at a time, with the existing spacing between requests.
* The 60-second figure remains the target for the stories being readable, not a limit.

Origins are taken in order of the least recently attempted. One origin is one batch: robots.txt, then its due feeds. If the next origin's batch does not fit in the requests left, the Refresh stops there (it does not skip ahead), and that origin comes first next time because its persisted last attempt is older. An origin with more than 19 due feeds takes its 19 least recently attempted feeds; the rest are next. If the deadline arrives in the middle of an origin, the remaining feeds of that origin wait for that origin's usual 60-minute window. All of this comes from the persisted retrieval state; there is no queue.

## The collection lock (requirement A)

The collection lock makes sure only one collection runs against a home at a time, across windows and processes.

**Records.** The lock is a folder of numbered records, `state/collection-lock/000000000001.json`, `…002.json` and so on. Each record says either `held` (by an owner: random owner id, session instance, home id, process id, host name, boot time, session port) or `released`. The newest number is the lock's state.

**One atomic step.** Every change creates the next number by writing a temporary file completely and then hard-linking it to the next number. A hard link to a name that exists fails (EEXIST), so of two contenders that both decide to take number n+1, exactly one succeeds; the other learns it lost and judges the new record. Nobody ever deletes or renames the newest record. Tidying removes only numbers below one's own newest, and never another process's temporary file. This is why two contenders recovering the same abandoned lock cannot remove each other's new lock: nothing is removed by reading and then unlinking.

**No fallback.** If the volume cannot make hard links (EPERM, ENOTSUP, EOPNOTSUPP, ENOSYS, EXDEV or EMLINK), Refresh is refused with `unsupported-filesystem`. There is no exclusive-create fallback.

**Judging a held record**, in this order:

1. held by this process (in-process registry): busy;
2. released by this process: free;
3. a different home id, or a different computer: cannot be judged, so busy;
4. the owner challenge: a GET to `http://127.0.0.1:<port>/api/collection-owner?ownerId=…` (loopback only, no token sent or needed, changes nothing). It is believed only if the answer names the recorded session instance and home id. "Holding" means busy; "not holding" means free;
5. no answer, and the computer has restarted since the record was written (boot time differs by more than 10 minutes): free;
6. no answer, and no process with that id exists: free;
7. otherwise (no answer, the process may still be alive): cannot be judged, so busy.

An unresponsive server is not taken as proof that its holder stopped. An unreadable record cannot be judged either. Time alone never frees the lock: a holder keeps exclusivity however long it runs.

**When exclusivity ends.** The lock is taken when Refresh is pressed and released when collection, commit and adoption are finished and before the final retained-content build (the build has its own lock). It is also released when the Refresh ends early, whether it fails or the session closes (each open request is cancelled first). Release writes a `released` record as the next number; if that number already exists, the lock was overridden, which is reported.

**Recovery.** There is no `--clear`. `npm run personal:real -- collection-lock` reports the state read-only, with the holder's details and what to do. If it says another collection may be running: close every Observable window and command, and if it still says so, restart the computer. After a restart the old holder is judged free by its boot time, and the next Refresh takes over the lock.

A stale `state/.refresh.lock.refresh` (left by a killed run) is removed when the collection lock is acquired, because the collection lock proves that no refresh is running.

## Crash-safe retrieval state (requirement B)

Before every request (robots.txt or feed) the transport persists a reservation, after the permission, cut-off, deadline and budget checks and after spacing:

* `lastRequestAt` and `reservedAt` on the feed's retrieval state;
* the global `lastWireAt`;
* the origin's batch start.

After the response the reservation is reconciled: `reservedAt` is removed and `lastRequestAt` and `lastWireAt` take the later of the reserved and actual times. Retry-After, cessation and the byte and request accounting are unchanged. No response is ever invented for a request that was interrupted: an interrupted feed simply has its attempt recorded, so its interval and the origin window apply.

CI-1 (trial) and CI-2 (standing) kill the process during a feed body, recover the lock (`owner-process-gone`), and press Refresh again: the interrupted feed is not requested again, and other sources are. Before this PR the same experiment on main left the retrieval state empty, left the refresh lock behind, and re-requested the feed. The shared guardedFetch correction is a separate later PR.

## Authorisation through to adoption (requirement C)

Four gates:

1. **Network eligibility**, before each batch and before each request: the recorded product identifier, the plan not expired, an active standing approval for this source and this ceiling, subscribed, automatic refresh on, the same endpoint and identification, and limits not stricter than the plan's. If stricter limits appear in the middle of a batch, the batch stops for that source (`limits-narrowed`) rather than continue on the wider plan.
2. **Content handling**, when a feed's response is processed.
3. **Commit**, under the lock order `standing` then `state` (the only order anything takes these two in; each waits at most 3 seconds locally). It re-evaluates the ledger under the held lock, persisting any narrowing it finds, and checks each source again. A source withdrawn after its final response and before commit is dropped; the other sources in the batch survive. A change to the whole-batch decision digest still supersedes the whole batch.
4. **Adoption** in the session, before stories are shown: a source withdrawn after commit is not shown.

No approval lock is held across a network request. Intervals and the deadline decide only whether a request may start; they never invalidate material already retrieved. The approval tag is part of the display cache signature, so a withdrawal from another window or the command line removes a source's stories at the next page load.

## Refresh behaviour (requirement D)

* **Reasons.** `refresh-start-cutoff` (not started, 40 s), `refresh-deadline` (cancelled at 45 s), `approval-withdrawn`, `session-closed`, `request-budget` (deferred), `limits-narrowed`.
* **Outcomes per source.** read, not-due, deferred, blocked, held, cancelled, failed, superseded.
* **Progressive.** After each origin's batch is committed its stories are handed to the session in memory (no extra disk or browser storage), through the existing one-shot hand-over and provenance; an open page reloads Reading now when more stories arrive, unless a confirmation is open. A later batch's failure never removes earlier results.
* **One build.** No per-origin builds. If any source keeps stories (or there is no site yet), one build runs after the lock is released. Its time and result are reported separately: a failed build does not turn a successful collection into a failure, and its message is shown.
* **Timings.** Each Refresh records `firstReadableMs`, `finalReadingOnlyMs`, `collectionMs`, `buildMs`, `buildOk` and `totalMs`, with counts and requests.
* **Last successful refresh / last attempt.** Every press is one attempt. A source's last successful refresh is set once per press, to the time Refresh was pressed, whatever batch it was in.
* **Withdraw.** The Sources page has a withdraw control for each standing approval (with a confirmation). It withdraws the approval and cancels that source's open request.

## Timing matrix (simulated, fictional; SR-1 to SR-19)

Simulated time through the test seam only, in-process fictional network, real 2-second spacing, fictional latencies. These are not measurements of Dream's laptop or of any publisher.

| Case | Requests | Result |
|---|---|---|
| Two feeds, one origin | 3 | readable 4.1 s |
| Five origins | 10 | first readable 2.1 s, last 18.1 s |
| Slow publisher (robots.txt and the feed each 15 s) | 6 | all read, 36.1 s |
| Stalled body | 6 | that source `failed:timeout` (its 20 s limit), 26.2 s |
| 20-request cap | 20 | last start 38 s, collection 45.0 s, one source `cancelled:refresh-deadline` |
| One feed returns 500 | 6 | partial, 10.1 s |
| Over budget, first Refresh | 20 | 10 read, 5 deferred `request-budget`, 38.1 s |
| Over budget, next Refresh | 10 | exactly those 5 read, 18.1 s |
| Withdrawal mid-batch | 6 | that source `cancelled:approval-withdrawn` |
| Session closed mid-batch | 4 | remaining `cancelled:session-closed` |
| Pressed again at once | 0 | all not-due |
| Cut-off | 4 | second feed deferred `refresh-start-cutoff` |

The design's matrix assumed the slow publisher delayed only the feed, and gave the stalled body as about 28 s. Both are corrected above: the slow publisher delays robots.txt and the feed, and the stalled body is about 26 s.

## Tests

| File | What it covers |
|---|---|
| `test/personal-collection-lock.test.mjs` | CL-1 to CL-8: records and tidying; one collection at a time with no lock lost to time; what proves an owner gone (and what never does); two contenders recovering the same abandoned lock, in one process (CL-4) and in two processes paused at the same decision (CL-5), exactly one winning and neither removing the other's record; a replaced lock found at release; no hard links refused; a crashed refresh lock cleared |
| `test/personal-collection-interruption.test.mjs` | CI-1 and CI-2: kill during a body, lock recovery, another Refresh, no repeat request |
| `test/personal-standing-refresh.test.mjs` | SR-1 to SR-19: budget, cut-off, deadline, fairness, gates, narrowing, outcomes, timing matrix |
| `test/personal-standing-session.test.mjs` | SS-1 to SS-6: the session around it (no request on opening, progressive hand-over, gate 4, withdraw control, two sessions, the trial ledger untouched, build reported apart) |
| `test/personal-real-network.test.mjs` | RN-S1 to RN-S3 in real time: the actual `start` command, Refresh through the session's API, the standing entry, the production transport and the approved connector over validated TLS to fictional hosts |

The production entry (`runStandingRefresh`) accepts only a stop signal and the session's hand-over callbacks: no clock, no transport, no plan and no permission bypass. Simulated time and the fictional network reach it only through `__runStandingForTests`.

## Not in this PR

The wider Personal interface refinement, the shared guardedFetch correction, and BBC, EASA and broader source preparation are separate later work. P3-23 (Windows preview clean after stop, EPERM) and P3-B3 remain watch items.
