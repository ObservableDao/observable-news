# Personal: standing per-source approvals, PR 1 (model, ledger and offline controls)

Design: "Observable Personal: standing per-source approvals" (amended design accepted by Dream on 11 December 2026, 23:32, with D1 to D6 approved). This is PR 1 of two; it was merged as #64.

> **Status after PR 2.** The everyday Refresh through standing approvals is PR 2, described in [PERSONAL-STANDING-REFRESH.md](PERSONAL-STANDING-REFRESH.md) and in the accepted design "Observable Personal: standing approvals PR 2, everyday Refresh design". That design **supersedes** this document's work-budget text (no batch after 8 minutes, a batch up to about 14 minutes) and the description of PR 2 below: the accepted budget is a 45-second hard collection deadline, no new request after 40 seconds, at most 20 requests, sequential collection. "Nothing collects through a standing approval yet" and SA-22's original reach described PR 1 only; SA-22 now pins that only the trial and standing modules that need each other import each other.

As merged in PR 1: Refresh, the real session, the run entry, the transport and the server were unchanged and did not read the new files (pinned by SA-22). Recording an approval makes no request.

## What PR 1 adds

| File | What it does |
|---|---|
| `src/personal/app/standing-scope.mjs` | The scope snapshot and its SHA-256 digest; the per-element comparison (narrower or wider, failing closed); `COLLECTION_PROTOCOL`; evidence age (12-month reminder, 24-month backstop) |
| `src/personal/app/standing-ledger.mjs` | The ledger (`state/standing-approvals.json`) and its marker; validation; evaluation that lowers the persisted ceiling; grant, renewal and withdrawal |
| `src/personal/app/trial-eligibility.mjs` | Verification of a successful single-use trial from the trial's own files; the durable eligibility record (`state/trial-eligibility.json`); kept plan copies (`state/trial-plans/<hash>.json`) |
| `src/personal/app/cli-real.mjs` | New commands `eligibility`, `grant`, `renew`, `withdraw`, `approvals`; `configure` and `identify` evaluate the approvals before they write; `plan` also keeps a copy of the plan under its hash; `status` shows a standing summary |
| `test/personal-standing-approvals.test.mjs` | SA-1 to SA-11 and SA-22 from the acceptance suite, plus SL-1 to SL-3 for ledger integrity |

## Commands (real home only; a preview home is refused)

```
npm run personal:real -- eligibility [--source ID]          read only: writes nothing
npm run personal:real -- eligibility --record --source ID   records verified trial evidence
npm run personal:real -- grant --source ID                  shows the scope, then asks for the source id
npm run personal:real -- renew --source ID                  the same, for a source that already has an approval
npm run personal:real -- withdraw --source ID
npm run personal:real -- approvals
```

`grant` prints every element of the scope in plain words (review finding A):
* each address and limit;
* every purpose with its status, basis, review date, clause and any dates;
* how stories are handled: kept for how long, or "Not kept: reading only"; excerpts, and their length; analysis, and its text scope;
* for a policy-required source, one line per item-policy profile, naming the organisations it matches, its rights, its expiry and its evidence, plus each exclusion with its reason;
* the conditions and attribution;
* the identification;
* the terms evidence (address, SHA-256, review date) and its age;
* any other recorded field the approval binds.

A test checks that every value in the scope appears in the text (SA-1c, SA-1d). The display also prints a scope code (the first 8 characters of its digest). It then asks Dream to type the source id. Anything else cancels and records nothing. Under the `standing` lock, the ledger must still be at the revision that was read, every precondition is checked again, and the scope is computed afresh. If its digest differs from the one shown, nothing is recorded, the new scope is shown and the question is asked again. A grant therefore records exactly what was displayed and confirmed (SA-3).

**Refresh on open wording** (15 December 2026). Before the source id is typed, `grant` and `renew` now say: "If you confirm, future refreshes you start may collect this source while its standing approval is active and its retrieval conditions are satisfied. With Refresh on open turned on, starting Observable counts as starting one." They then say whether Refresh on open is on. If it is, the recorded approval is added to the approvals Refresh on open covers. If it is off, it is not, and turning Refresh on open on lists it for confirmation. Approvals recorded before this wording are covered only once Refresh on open is turned on with its own typed confirmation (`PERSONAL-REFRESH-ON-OPEN.md`).

**After recording** (corrected in U1, 13 December 2026; reworded 15 December 2026). A successful `grant` or `renew` ends with: "Future refreshes you start may collect this source while its standing approval is active and its retrieval conditions are satisfied. With Refresh on open turned on, starting Observable counts as starting one. Nothing has been requested." Until 15 December it read "Future manual refreshes may collect this source…". Before PR 2 it said that Refresh did not use standing approvals yet; that stopped being true when PR #65 merged. The wording does not promise a request at the next press: the source must still be due (interval, back-off and origin batch period) and nothing may hold it (FR-U1-9, SA test pin).

**Grant preconditions** (SA-1). All of these must hold:
* a real home;
* a usable configuration in which `fetch` and `read-display` are effective;
* one feed address, in normal form;
* the identification resolved and the item restrictions declared;
* an active identifier that can identify this source;
* limits at or above the project floors (guaranteed by construction);
* no hold on the source or its origin;
* a reviewed terms archive date less than 24 months old;
* the same identification requirement and limit profile as any other active approval on the same origin;
* verified, recorded trial eligibility for the exact feed address.

`grant` is refused while an approval is active (use `renew`). `renew` is refused when there is none, or it was withdrawn (use `grant`).

## The ledger

`state/standing-approvals.json` keeps the complete history: `{ kind, version: 1, homeId, revision, approvals: [...] }`. A record holds:
* `granted`: the scope that was displayed and confirmed, with its digest. It is never changed.
* `ceiling`: the granted scope lowered by every narrowing since, with its digest. It is only ever lowered.
* `narrowings`: what each lowering changed, and when.
* `state`: `active`, `needs-review`, `lapsed` or `withdrawn`, with the reasons.
* `eligibility`: a reference to the trial evidence (run record, plan hash, approval, feed address).
* supersession links: a new grant or renewal writes a new record and marks the previous one superseded.

At most one record per source is current. There is no separate evidence date to reset: the evidence age is always read from the ceiling's own terms archive.

**Integrity** (SL-1, SL-2):
* Every change runs under the home's `standing` lock, against the revision read under that lock. It is validated whole, then written by atomic replacement. A withdrawal, a renewal and an evaluation cannot overwrite one another: a confirmation made against an older revision is refused and asked again. A lock held by another process refuses.
* A ledger is refused if it is unreadable, empty or malformed, holds an unknown field, has a digest that does not match its scope, has a ceiling above its grant, has two current records for one source, or belongs to another home. Every command then refuses, `configure` and `identify` included, because the ceiling consequences of a change could not be recorded. Nothing is written over the refused ledger.
* **Absent and corrupt are told apart.** The first write also creates `state/standing-approvals.marker.json`:
  * no ledger and no marker: the home has never had a standing approval. An upgraded home is in this state, Dream's included, and no ledger is created by `status`, `approvals` or `eligibility` (SA-22).
  * a marker with no ledger: the ledger is **missing**. It is refused, and the program will not start a new ledger over it. Restore it from a backup, or delete the marker deliberately.

## Narrowing, restoration and needs review (D4, amendment E)

Each evaluation compares the current scope with the **ceiling**, never with the original grant.
* **Narrower**: the ceiling is lowered at once and the approval stays active. Examples: a purpose withdrawn, expired or no longer effective; a later withdrawal date or an earlier expiry; stricter limits; fewer link hosts or feed addresses; an item-policy organisation removed or excluded; a profile right reduced or its expiry shortened.
* **Wider**: the approval moves to `needs-review` and its ceiling stays where it was. This covers anything newly effective or restored, even if it only returns to what was granted. It also covers:
  * a new address or link host;
  * a changed identification requirement, contact URL or monitored flag (where the requirement uses them);
  * a changed terms hash or date, basis, clause or review date;
  * changed conditions or attribution;
  * looser limits;
  * an added or re-allowed organisation, a widened right or an extended expiry;
  * a changed item-restriction mode or basis;
  * a `COLLECTION_PROTOCOL` change;
  * a removed source;
  * any field the comparison does not recognise.
* **Operational restrictions** (unsubscribing, holds, intervals) are not part of the scope: they leave the grant and the ceiling alone (SA-5).

Evaluation runs in `configure`, in `identify`, in `approvals`, and within every grant. It always computes the scopes from the files as they are **once it holds the `standing` lock**, never from a copy read before it. It never creates a ledger. `status` evaluates in memory only and writes nothing.

**One lock, one commit order for configuration and identifier changes** (`commitHomeChange`, review finding B). `configure` and `identify` change the files a standing approval is evaluated against. Each does so as one operation under the `standing` lock, which every grant, renewal, withdrawal and evaluation also takes:

1. Evaluate the home as it is now, and record the result. A narrowing already on disk, such as a permission that lapsed by date, is recorded first.
2. Write the change: one atomic file replacement.
3. Evaluate again, now including the change, and record the result.

If the operation is interrupted after step 1, the change was not written and the ledger matches the files. If it is interrupted after step 2, the change is on disk and the ledger reflects the state before it. The next evaluation (any command, and in PR 2 every collection) then classifies the change against the ceiling: a narrowing lowers it, and a widening or restoration needs review. No narrowing can be lost, because the state before a change is recorded before it is replaced.

A ledger that cannot be read refuses the whole change, and nothing is written. With no ledger, only the write happens. A lock held by another process refuses at once; in the same process, operations wait their turn.

Reproduced at `5645530` before this was corrected (deterministic tests, no timing races):
* An evaluation used scopes read before it held the lock. After another holder had narrowed both the record and the ceiling, this moved a consistent approval to needs review (SB-1).
* `configure` and `identify` wrote while another standing operation held the lock (SB-2).
* A narrowing `configure` interrupted between its ledger update and its configuration write left the approval needing review (SB-6).

Two further interleavings are covered by tests, both with a confirmation open: `configure` during a renewal (SB-3) and `identify` during a grant (SB-5). In each case the confirmation records nothing stale and asks again with the current scope. SB-4 shows that two configures and an evaluation started together leave the ledger consistent with the configuration written last.

**Stated limit.** A hand edit of the files that withdraws and then restores a right, with no evaluation in between, leaves no trace. Collection evaluates first (PR 2), so nothing can have been collected under the withdrawn state.

## Evidence age (D1, amendment A)

Measured only from `evidence.termsArchive.retrievedAt` in the reviewed record (the ceiling's copy):
* from 12 months: a reminder, which never blocks. *Project policy: consider re-reading them.*
* from 24 months: the approval lapses, and a grant is refused until the reviewed record carries a newer archive.

Renewal never resets the age (SA-10). Only a genuine review moves it: Dream re-reads the terms, archives the copy and records the new hash and date through `configure`. That is a wider change, so a fresh grant is needed, and that grant then rests on the new date. The program fetches, archives and monitors no terms.

## Identification and protocol (D5, amendment B)

The application version is not bound. What is bound:
* the product token and the identifier format;
* the requirement and its basis;
* the contact details where the requirement uses them;
* `COLLECTION_PROTOCOL`.

SA-11 pins the identifier's output, the transport's `Accept` header, the standing limits and the project floors to the protocol number. A change to any of them must raise the protocol, which moves every approval to needs review. Run records already keep the actual User-Agent and application version.

## Durable trial eligibility (D3, requirement 1)

`state/trial-plan.json` is replaced by every new plan, so eligibility does not depend on it after it has been recorded.

1. `eligibility` (read only) looks for a content-free run record under `state/runs/` in which the source's outcome is `ok`. It then checks:
   * a trial plan whose recomputed SHA-256 equals the record's plan hash, is bound to this home and names the source's **current** feed address. The plan is looked for under `state/trial-plans/<hash>.json` first, then in `state/trial-plan.json`.
   * the approval in the trial ledger, recorded for that plan hash and consumed for it.
Before `plan` replaces `state/trial-plan.json`, it first keeps the plan already there under its hash (review finding C). A successful trial from before PR 1, Dream's RUSI trial included, may have no other copy of its plan. Then it keeps the new plan, and only then replaces the file. If either copy cannot be kept, or the current file cannot be read as a plan, the command stops and nothing is replaced. The trial ledger and run records are not touched. SC-1 and SC-2 test this, including an upgraded home whose legacy trial stays verifiable after a different plan is prepared, with no standing approval or eligibility created.

2. `eligibility --record --source ID` writes one entry to `state/trial-eligibility.json`. The entry holds only:
   * the source id, feed address and robots.txt address;
   * the run record's name, time and SHA-256;
   * the plan hash;
   * the approval and when it was used;
   * the User-Agent and application version the trial sent;
   * the outcome, and when it was recorded.

   It also keeps the plan under its hash, if no copy is kept yet. It changes nothing else: the trial ledger, the plan file and the run records stay exactly as they are (SA-4).
3. Every later use re-verifies the entry against the parts that cannot change:
   * the run record still has the same SHA-256;
   * the trial ledger still holds the consumed approval for that plan hash;
   * the kept plan copy still has that hash and names that address.

   Anything missing, malformed, ambiguous or from another home fails closed.

A grant stores only a reference to this evidence. No permission, scope or publisher content is copied from the trial, and a consumed trial approval is never turned into anything. From PR 1 on, `plan` also keeps each new plan under its hash.

## Read-only verification of Dream's RUSI trial evidence (after PR review)

To be performed by Dream on his laptop, in his verification checkout (`C:\Users\dream\observable-news-verification`), with the PR head checked out. It makes no request and writes nothing to the Personal home. It records nothing and grants nothing.

1. Check out the PR head (detached), then install:
   ```
   git fetch origin
   git switch --detach <PR head commit>
   npm ci
   ```
2. Take a fingerprint of the home before. This step writes only outside the home, to `%TEMP%`:
   ```powershell
   $obsHome = "$env:LOCALAPPDATA\Observable\personal"   # not $home: that name is read-only in PowerShell
   Get-ChildItem -Recurse -File $obsHome | Get-FileHash -Algorithm SHA256 | Select-Object Path, Hash | Export-Csv "$env:TEMP\obs-before.csv" -NoTypeInformation
   ```
3. Run the read-only check:
   ```
   npm run personal:real -- eligibility
   ```
   For each RUSI source, the expected result is one `trialEvidence` entry with (verified by Dream on 12 December 2026 for both RUSI sources; the failed first attempt `2026-12-11T20-28-41-965Z.json` appeared under `notVerified` as `source-outcome-error`, and the 10,179 file hashes of the home were unchanged by the check):
   * `runRecord` `2026-12-11T22-40-33-050Z.json` (an earlier draft of this document said `049Z`; the file on Dream's laptop, verified on 12 December, is `050Z`);
   * `planHash` `2b99f75ae005456accde102c920afd0ffe0facc48ecb6b8610d8783cc8938529`;
   * an `approvalUsedAt` on 11 December;
   * `userAgent` `ObservablePersonal/0.5.0`;
   * `outcome` `ok`.

   `recorded.verified` will be `false`, because nothing is recorded yet. `notVerified` lists any other run record that mentions the source, with the reason it does not count. If the first, failed attempt left a run record, it appears there as `source-outcome-error`.
4. Fingerprint again, then compare. No difference is expected:
   ```powershell
   Get-ChildItem -Recurse -File $obsHome | Get-FileHash -Algorithm SHA256 | Select-Object Path, Hash | Export-Csv "$env:TEMP\obs-after.csv" -NoTypeInformation
   Compare-Object (Import-Csv "$env:TEMP\obs-before.csv") (Import-Csv "$env:TEMP\obs-after.csv") -Property Path, Hash
   ```
5. Report the output of step 3 and the result of step 4. Recording eligibility (`eligibility --record`) and granting are separate later steps, for Dream to decide after PR 1 is merged. A grant has no effect on collection until PR 2.

If the expected evidence is not found, nothing is guessed. The output names the reason (for example `trial-plan-not-available` if the plan file was replaced), and a repeat trial would be considered only for a demonstrated reason.

## Requirements recorded for PR 2 (as written before PR 2; see PERSONAL-STANDING-REFRESH.md for how each is met)

These were open when PR 1 merged:
1. Collection-lock ownership and reliable abandonment detection.
2. A bounded refresh design, with the 60-second target unchanged.
3. Compatibility of mixed identification requirements and limits (batching; PR 1 already refuses a same-origin mismatch at grant).
4. Standing authorisation checked throughout request, processing, commit and adoption.
5. Re-verification of durable eligibility wherever the runtime design needs it (PR 1 re-verifies it at every grant).

**Collection exclusivity (requirement 3).** The shared `collection` lock must identify its owner reliably, accounting for process-id reuse and for long-running operations. It needs at least a random owner token and the process id, with a start-time or session-instance check, rather than the process id alone. A live holder must never lose exclusivity merely because time has passed. Today's `withLock` (stale after 10 minutes by modification time, never renewed) is unchanged in PR 1 and is not used for collection exclusivity by anything new here.

**Bounded refresh (requirement 4; superseded by the PR 2 design's 45-second budget).** The amended design's figures (no batch starts after 8 minutes, a running batch up to about 14 minutes) allow a Refresh of about 22 minutes. That is excessive against the unchanged 60-second laptop refresh-to-readable target. Before PR 2 is implemented, a proportionate bounded approach will be proposed for review. It will cover:
* an overall deadline and cancellation;
* progressive availability of stories already collected;
* slow or unresponsive publishers;
* sources over the per-refresh budget, without the same eligible sources being omitted every time;
* the existing per-origin batch limits and the shared exclusivity.

It will add no background collection, no automatic retry and no complex scheduler.

## Unchanged

* The trial path (`plan`, `approve`, `start`, the single-use ledger, consumption, run records). `plan`'s only addition is keeping a copy of the plan under its hash. (Since PR 2 the trial session is `start --trial`; `start` opens the standing session.)
* Retrieval state, holds, permissions, item policy, network safeguards, the approved connector.
* Public isolation.
* The deferred usability items.
* The separate `guardedFetch` correction.
* Source priorities.
