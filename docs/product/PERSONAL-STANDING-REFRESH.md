# Personal: standing approvals PR 2, the everyday Refresh

Design: "Observable Personal: standing approvals PR 2, everyday Refresh design", accepted by Dream on 12 December 2026 with decisions 1 to 7 approved and requirements A to F. PR 1 (the ledger, eligibility and commands) is [PERSONAL-STANDING-APPROVALS.md](PERSONAL-STANDING-APPROVALS.md).

> **Corrected after the targeted review of PR #65 (12 December 2026), and after the final targeted review (13 December 2026: findings A to C, reproduced against `548bebb`).** Findings A to F were reproduced against head `7acf4c8` and corrected in the same PR. The sections below describe the corrected behaviour; "Superseded statements" at the end lists what earlier text said that is no longer true.

This PR adds the everyday Refresh: pressing Refresh in a standing session collects the sources that have an active standing approval, within a fixed budget, and shows each origin's stories as soon as that origin is finished. There is still no background collection, no automatic retry and no scheduler. Nothing runs unless Refresh is pressed, or (since 15 December 2026, and only if Dream turns it on) a standing session is started with Refresh on open, which counts as one press at the start of that session (`PERSONAL-REFRESH-ON-OPEN.md`).

## Two sessions

| Command | Session | What Refresh does |
|---|---|---|
| `start` | standing | Collects the sources with an active standing approval that are due, within the budget below. Uses no single-use approval. |
| `start --trial` | single-use trial | Runs one prepared, approved plan, at most once (unchanged from before; only the command gained `--trial`). |

Opening either session makes no request. The page shows which session is open. The modes are fixed when the session opens: the standing session refuses an `approved` plan, and each session accepts only its own run entry.

**Trial evidence is read, never used up.** A standing approval rests on recorded trial eligibility, which reads the trial's own run record and plan copy. The standing session never consumes, resets or converts a single-use approval (SS-5 compares the single-use ledger byte for byte). Standing run records are written as `<time>-standing-<batchId>.json` with `kind: "standing"`; trial records now carry `kind: "trial"`, and eligibility refuses any record whose kind is not a trial (`not-a-single-use-trial-record`), so a standing run can never be counted as trial evidence. Older trial records without a kind are still read as trial records, so Dream's RUSI evidence (`2026-12-11T22-40-33-050Z.json`) stays valid.

Dream's RUSI approvals, configuration, health state and saved link are not touched by this PR: no migration rewrites them.

## Budget (decisions 1, 2, 5)

* **45 seconds** hard collection deadline from the press, collection-lock acquisition included. At 45 s every request still open is cancelled, including a body still arriving and its decompression.
* **No new request after 40 seconds.** The cut-off is checked at the actual request boundary: after the spacing wait and the permission check, immediately before the reservation is written. A request that would start at 40.5 s because of spacing is not started.
* **Checked again after the reservation.** Writing the reservation can wait on the retrieval-state lock. So the session's stop, the source's withdrawal, the cut-off and the deadline are checked once more immediately before the connection is initiated. A reservation that is not followed by a request keeps its interval (conservatively) and is marked `unsentAt` in the retrieval state. It is counted as `reservedNotSent` in the run record, never as a request: the publisher received nothing.
* Both are measured on the **monotonic clock** from the moment Refresh was pressed (the session passes that moment in; `performance.now()`), so setting the computer's clock forward or back neither ends a Refresh early nor extends it. The spacing between requests within a Refresh, and each batch's 60-second internal plan, are kept on the monotonic clock too. The spacing marker is shared by every origin's transport in the Refresh, in the production binding as well as the test seam (the final review found the production binding dropped it, so moving the wall clock forward shortened the gap between two origins to 21 ms: RN-S4). The wall clock is used only for dates: evidence age, dated permissions and the persisted retrieval record.
* **At most 20 requests** per Refresh, robots.txt included, so at most 19 feeds at one origin.
* **Sequential**: one request at a time, with the existing spacing between requests.
* The 60-second figure remains the target for the stories being readable, not a limit.

Origins are taken in order of the least recently attempted. One origin is one batch: robots.txt, then its due feeds. If the next origin's batch does not fit in the requests left, the Refresh stops there (it does not skip ahead), and that origin comes first next time because its persisted last attempt is older. An origin with more than 19 due feeds takes its 19 least recently attempted feeds; the rest are next. If the deadline arrives in the middle of an origin, the remaining feeds of that origin wait for that origin's usual 60-minute window. All of this comes from the persisted retrieval state; there is no queue.

## The collection lock (requirement A)

The collection lock makes sure only one collection runs against a home at a time, across windows and processes.

**Records, never deleted.** The lock is a folder of numbered records, `state/collection-lock/000000000001.json`, `…002.json` and so on. Each record says either `held` (by an owner: random owner id, session instance, home id, process id, host name, boot evidence, session port) or `released`. The newest number is the lock's state.

**One atomic step.** Every change creates the next number by writing a temporary file completely and then hard-linking it to the next number. A hard link to a name that exists fails (EEXIST), so of two contenders that both decide to take number n+1, exactly one succeeds; the other learns it lost and judges the new record. **No record is ever removed** (the review showed that tidying old numbers let a contender that had decided long ago re-create a removed number and take the lock while another session held it). Because every number stays taken, a delayed contender can only ever try a number that already exists, however many owners have come and gone since.

*Storage.* About 0.5 KB per record and two records per Refresh: twenty Refreshes a day for a year is about 15,000 records, about 7 MB of content (on NTFS, files this small live in the file table, roughly 1 KB each). Listing them takes milliseconds. No compaction is done.

**No fallback.** If the volume cannot make hard links (EPERM, ENOTSUP, EOPNOTSUPP, ENOSYS, EXDEV or EMLINK), Refresh is refused with `unsupported-filesystem`. There is no exclusive-create fallback.

**Records that cannot be trusted fail closed.** A record that is not exactly what this program writes is refused as ambiguous, `released` records included. That covers another home's id, a missing or malformed field, an unknown state, or unreadable JSON.

**Judging a held record**, in this order:

1. held by this process (in-process registry): busy;
2. released by this process: free;
3. a different computer: cannot be judged, so busy;
4. the owner challenge: a GET to `http://127.0.0.1:<port>/api/collection-owner?ownerId=…`. It is loopback only, needs no token and changes nothing. Each attempt is ended after 2 seconds whatever happens (connection, headers or body), a body over 4 KB is abandoned, and there are two attempts at most. The answer counts only if it is a JSON object naming the record's session instance, home id and owner id, with `holding` exactly `true` or `false`. `true` means busy; `false` means free. Anything else, such as a missing field or `"holding": "no"`, proves nothing;
5. no usable answer, and **boot-session evidence** shows the computer restarted since the record was made: free. The evidence is the identifier the operating system gives each boot (Linux `/proc/sys/kernel/random/boot_id`; Windows `BootId`, which counts up at every start; macOS `kern.bootsessionuuid`). Where there is none, the time since boot (a count that starts again at every boot and is not affected by setting the clock) must have fallen well below what the record saw. The wall clock is never used: an earlier version estimated the boot time as "now minus uptime", which moves when the clock is set;
6. no usable answer, and no process with that id exists: free;
7. otherwise (no answer, the process may still be alive): cannot be judged, so busy.

If the current record changes while it is being judged (its owner released it meanwhile), it is judged again from the new record rather than refused on the stale one.

**The owner's answer.** A session answers the challenge from its process's own registry. That registry is filled before a lock record is created and emptied only after the release record exists, so there is no moment at which a lock being taken or held is called "not held". (The first version answered from a field set only once acquisition had returned, which left such a moment.)

**When exclusivity ends.** The lock is taken when Refresh is pressed. It is released once collection, commit and adoption are finished and before the final retained-content build (the build has its own lock). It is also released when the Refresh ends early, whether it fails or the session closes (each open request is cancelled first). Release writes a `released` record as the next number; if that number already exists, the lock was taken over, and nothing is written. Time alone never frees the lock.

**Recovery.** There is no `--clear`. `npm run personal:real -- collection-lock` reports the state read-only, with the holder's details and what to do. If it says another collection may be running, close every Observable window and command. If it still says so, restart the computer: the next Refresh then judges the old holder free by its boot evidence.

A stale `state/.refresh.lock.refresh` (left by a killed run) is removed when the collection lock is acquired. Only the holder of the current record ever does this.

## Retrieval-state integrity (requirements B and D)

Before every request (robots.txt or feed), the transport persists a reservation. This happens after the permission, cut-off, deadline and budget checks and after spacing. It records:

* `lastRequestAt` and `reservedAt` on the feed's retrieval state;
* the global `lastWireAt`;
* the origin's batch start.

If the reservation cannot be written, nothing is sent. After the response, the reservation is reconciled: `reservedAt` is removed, and `lastRequestAt` and `lastWireAt` take the later of the reserved and actual times. No response is ever invented for an interrupted request.

**Restrictions at header time.** A restriction in the publisher's answer is written as soon as the response headers arrive, before the body is read or the fetch completes. This covers a 429 or 503 Retry-After (long values included), a cessation answer (401, 403, 410 or 451), a redirect, and a refusing robots.txt. A crash, a stalled body or a cancellation therefore cannot lose it. The end of the request applies it again; this is idempotent (back-off only moves later, and an existing hold is kept).

**Field-level validation.** The fields that decide whether a request may be made must be what this program writes:
* times are non-negative numbers (`lastRequestAt`, `reservedAt`, `unsentAt`, `blockedUntil`, `batchAt`, `lastWireAt`);
* holds and reviews are objects with a code;
* validators and the batch run are text;
* source and origin records are objects.

Anything else makes the file unreadable, never "no restriction". Every field is optional, so files written by earlier versions are read as before, and fields this program does not know are left alone.

**A known persistence failure stops the collection.** If the reservation, a header-time restriction or the end-of-request reconciliation cannot be written (a full disk, a lock not obtained, an unreadable file), the program knows a restriction or reservation may not be on disk. The response in hand is abandoned and nothing more is requested in that Refresh. Remaining origins are reported as deferred with `retrieval-state-write-failed`, and the page says so. The reservation and any holds already on disk stay. Only a crash in the moment between the headers arriving and that write can lose a restriction unnoticed; the reservation, written before the connection, still keeps the interval then.

**Unreadable state is never empty.** `state/fetch-state.json` that exists but cannot be read, or has the wrong shape, is refused (`retrieval-state-unreadable`), never treated as empty:
* the everyday Refresh is refused before anything is requested;
* the trial refuses before its approval is spent;
* holds read it as "every source held";
* nothing writes over it.

**One writer at a time.** Every change is a read-modify-write of the current file under the home's `fetch-state` lock. This applies to reservations, reconciliation, header-time restrictions, validator removal (after a commit, a build or a deletion) and hold clearance. It is the innermost lock: nothing else is taken while it is held, and it covers one read and one write only, with no network and no waiting on anything else. Before this, two processes could each read, change and write the file, and one would lose the other's change.

CI-1 (trial) and CI-2 (standing) kill the process during a feed body, recover the lock (`owner-process-gone`) and press Refresh again: the interrupted feed is not requested again. CI-3 kills the process after a 429 answer's headers arrived with its body still open: the Retry-After is on disk and the next Refresh respects it. The shared guardedFetch correction is a separate later PR.

## Authorisation through to adoption (requirement C)

Four gates:

1. **Network eligibility**, before every request. It checks:
   * the recorded product identifier;
   * the batch's internal plan, which lasts 60 s on the monotonic clock;
   * an active standing approval for this source and ceiling;
   * subscribed, automatic refresh on, the same endpoint and identification;
   * limits not stricter than the plan's.

   A narrowing it notices that the ledger has not recorded yet is recorded immediately under the `standing` lock, held only for that write. The ceiling is therefore lowered at once, and restoring the wider scope later needs review instead of being silently allowed again. If stricter limits appear in the middle of a batch, the batch stops for that source (`limits-narrowed`).
2. **Processing**, immediately before the shared collector parses a source's response. Besides the approval and holds, it checks the source's effective processing permissions as they stand now against those the batch started with: every feature's availability (read-display, local retention, excerpts and analysis), the derived rights, the permissions, the item policy and the subscription, all evaluated on today's date. If anything changed, including a permission expiring by date, the response is not parsed under the superseded decision; the commit then refuses the batch as before. The final review reproduced parsing after a withdrawal of read-display or local retention. An identifier change, a running interval or the deadline do not stop processing. The collector gathers a batch's responses before parsing them; this gate used to be asked when each response arrived, so a withdrawal in between was missed. A refused response is never parsed. The collector's new `admitResponse` option is optional and only narrows: Public passes none, and every Public response is parsed exactly as before.
3. **Commit**, under the lock order `standing` then `state`. This is the only order either is taken in; each is waited for at most 3 s, on the monotonic clock. The ledger is re-evaluated under the held lock, and any narrowing found is persisted. Each source is then checked on its own: a source withdrawn after its final response is dropped while the others survive, and a change to the whole-batch decision digest still supersedes the whole batch. A session that closed during the batch commits nothing.
4. **Adoption** in the session, before stories are shown.

Gates 2 to 4 check the approval and any publisher hold or review on the source or its origin (`standingContentAuthorised`). Intervals, the request budget and the deadline are network matters: they never invalidate material already retrieved.

**Durable eligibility, every origin batch.** Before each origin's batch starts, each feed is checked again as things stand now: its approval (same id, still usable), its permissions, its trial evidence (eligibility re-verified) and its holds. Evidence that becomes invalid while an earlier origin is collecting stops the later origin before any request.

**Each restriction at its boundary:**

| Change during a Refresh | Network (gate 1) | Processing and commit (gates 2, 3) | Display (gate 4) |
|---|---|---|---|
| Approval withdrawn or replaced | next request refused | that source dropped; others kept | gone at the next page load |
| Approval needs review or lapsed | refused | dropped | gone |
| Permission withdrawn or expired by date | refused | the whole batch superseded (decision digest) | decided by the permissions |
| Identifier deactivated or changed | refused | not affected, unless the change puts the approval into review | as the approval |
| Narrowing (stricter limits, narrower rights) | recorded, then refused if the limits are stricter than the plan | recorded; items decided by the narrower rights | decided by the narrower rights |
| Publisher hold or review (cessation, redirect, Retry-After beyond the bound) | refused | that source dropped (a 403 on one feed of an origin holds the origin's other feeds too) | hidden |
| Interval, budget, cut-off, deadline | not started | not affected | not affected |

**Display cache.** The session's cached view is recomputed when any file that decides an approval changes: the configuration, user choices, item policy, retrieval state, the ledger and its marker, the operator-identifier record and the trial-eligibility record. They are compared by content.

## Refresh behaviour (requirement D)

* **Reasons.** These are kept distinct:
  * the per-request time limit (`timeout`, 20 s);
  * the overall deadline (`refresh-deadline`, 45 s);
  * the start cut-off (`refresh-start-cutoff`, 40 s, nothing sent);
  * session closure (`session-closed`);
  * one source's withdrawal (`approval-withdrawn`);
  * work deferred before a request (`request-budget`, `more-than-19-feeds-at-this-origin`);
  * `limits-narrowed`.
* **Outcomes per source.** read, not-due, deferred, blocked, held, cancelled, failed, superseded.
* **Progressive.** After each origin's batch is committed its stories are handed to the session in memory (no extra disk or browser storage), through the existing one-shot hand-over and provenance; an open page reloads Reading now when more stories arrive, unless a confirmation is open. A later batch's failure never removes earlier results. The page keeps following a Refresh whose first state answer arrived before the server had registered it (a real-browser test, RB-3, found that the page stopped following in that case and never reloaded); it counts stories handed over from its first answer, so none is missed.
* **One build, started after the commits.** No per-origin builds. If any source keeps stories (or there is no site yet), one build runs after the lock is released. It is a build that starts after the request: if another build is already running (its snapshot taken earlier), one follow-up build runs after it, and later requests share that follow-up. Its time and outcome (`ok`, `failed`, `superseded`) are reported separately. A failed or superseded build is never reported as a current generation, and does not turn a successful collection into a failure; its message is shown.
* **Timings**, monotonic, from the press:
  * `firstReadableMs`: the first stories a reader can actually open, either reading-only stories handed over to Reading now or kept stories once a generation containing them is live. A committed store write alone is not readable;
  * `finalReadingOnlyMs`: the last hand-over of reading-only stories;
  * `retainedCommitMs`: the first commit of kept stories;
  * `retainedReadableMs`: when the build including them succeeded;
  * `collectionMs`, `buildMs`, `buildOutcome`, `totalMs`, plus counts and requests.
* **Accounting.** Every attempted request counts against the Refresh budget and is recorded in the batch's run record (attempted, answered, refused locally, no answer), whatever became of the batch. A batch that fails before its commit commits nothing and says why. A failure after the commit, such as writing the run record, writing health or revoking the connector, is reported as `bookkeepingError` and never hides what was committed: the outcome stays read, and the kept stories still reach the final build.
* **Session close against deadline.** Closing the session stops the current unfinished batch from committing, including feeds already retrieved in it. The collection deadline keeps what was retrieved and is still authorised.
* **Deferred honestly.** A source deferred before any request (start cut-off, request budget) gets no attempt time and no reservation, so no interval starts for it. It is reported as deferred and goes first at its origin's next opportunity. Within a batch, feeds are requested least recently attempted first.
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
| `test/personal-collection-interruption.test.mjs` | CI-1 and CI-2: kill during a body, lock recovery, another Refresh, no repeat request; CI-3: kill after a 429's headers |
| `test/personal-standing-refresh.test.mjs` | SR-1 to SR-19: budget, cut-off, deadline, fairness, gates, narrowing, outcomes, timing matrix |
| `test/personal-standing-session.test.mjs` | SS-1 to SS-6: the session around it (no request on opening, progressive hand-over, gate 4, withdraw control, two sessions, the trial ledger untouched, build reported apart) |
| `test/personal-standing-review.test.mjs` | RV-C1 to RV-E4 (review findings C, D and E): parsing gate, per-batch eligibility, holds during a batch, narrowing recorded at detection, each restriction at its boundary, header-time restrictions, unreadable state, accounting after failures, two-process writers, monotonic time, press-based deadline, session close against deadline, honest deferral |
| `test/personal-collection-lock.test.mjs` CL-9 to CL-14 | finding A: a delayed contender past several owners (real processes), delayed release and rapid turnover, untrusted records; finding B: wall-clock change, incomplete answers, a challenge that trickles for ever |
| `test/personal-standing-session.test.mjs` SS-7 to SS-10 | finding F: a kept story through a successful build, a build already running, the identifier record, withdrawal never restoring material |
| `test/personal-standing-final.test.mjs` | FR-A1 (the boundary after the reservation), FR-B1 and FR-B2 (processing permissions before parsing), FR-C1 to FR-C3 (field validation, known persistence failures) |
| `test/personal-real-network.test.mjs` RN-S4 | the production binding keeps the 2 s spacing across origins on the monotonic clock when the wall clock moves forward |
| `test/personal-real-build.test.mjs` RB-3 (CI) | finding F with the ACTUAL Astro and Pagefind build and a real Chrome: Reading now updating in the browser origin by origin, the kept story in the pages and the search index, a running build not replacing the final one, nothing reading-only or withdrawn kept |
| `test/personal-real-network.test.mjs` | RN-S1 to RN-S3 in real time: the actual `start` command, Refresh through the session's API, the standing entry, the production transport and the approved connector over validated TLS to fictional hosts |

The production entry (`runStandingRefresh`) accepts only a stop signal, the session's hand-over callbacks and the press time (which can only shorten the Refresh: a time in the future or more than a minute old is ignored). It accepts no clock, no transport, no plan and no permission bypass. Simulated time and the fictional network reach it only through `__runStandingForTests`.

## Superseded statements

What earlier versions of this document and of the PR 2 design said that is no longer true:
* "Tidying removes only numbers below one's own newest": no record is ever removed.
* Restart judged by "boot time differs by more than 10 minutes": boot-session evidence only, never the wall clock.
* The owner challenge used a 2-second socket idle timeout, and an answer naming the instance and home counted as "not holding" unless `holding` was true. Now each attempt is bounded by a timer, body included, and only an explicit, matching answer counts.
* "Content handling: when a feed's response is processed" (gate 2 at response arrival): gate 2 is asked immediately before parsing.
* Eligibility "re-verified at every Refresh": now at every origin batch.
* The 40/45 s limits "from the press" used the wall clock and started after lock acquisition: now monotonic, from the press, acquisition included.
* `firstReadableMs` counted a store write as readable, and `buildOk` was derived from "a generation exists". Both were replaced as described above.
* Reading now in the browser "reloads when more stories arrive": it did not when the page's first answer came before the server had registered the Refresh. Corrected, and checked in a real browser (RB-3).
* "A deadline mid-origin … the remaining feeds wait": unchanged. A session close, by contrast, now commits nothing of the unfinished batch.

## Not in this PR

The wider Personal interface refinement, the shared guardedFetch correction, and BBC, EASA and broader source preparation are separate later work. P3-23 (Windows preview clean after stop, EPERM) and P3-B3 remain watch items. The performance of a populated Windows home is a later manual acceptance measurement; no publisher is contacted for it.

Watch items: P3-23, P3-B3 and the Windows retrieval-lock timing. On Windows, a lock file being deleted by another process briefly refuses both creation and path resolution; this was found and corrected in two steps by RV-D4, with passing Windows runs since.

Accepted residual risk for this milestone: the home's other short locks (`refresh`, `state`, `build`, `standing`, `fetch-state`) still treat a lock file older than ten minutes as left by a crash. They are held for milliseconds to seconds, so this matters only if the wall clock jumps forward by more than ten minutes while one is held. The collection lock never uses time.
