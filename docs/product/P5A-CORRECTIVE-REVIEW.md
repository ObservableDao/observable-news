# P5A corrective review (pull request 50)

Scope: P5A only. No new runtime dependency, no real network request, nothing activated. Each item below was first written as a failing reproduction against the code as reviewed (commit 3bfffff), then corrected, and the reproduction was kept as the test of the correction. The numbers are test numbers in `test/p5a-offline.test.mjs`.

## Reproduction results against the reviewed code

| Item | Reproduction | Result before the correction |
|---|---|---|
| A1 | Permission withdrawn while the robots.txt request is in flight | A feed request was sent afterwards |
| A2 | Permission withdrawn during the global spacing wait | The feed was requested after the wait |
| A3 | Permission withdrawn between the robots.txt answer and the feed request, and a second source after a first | Every request after the first check ran unchecked |
| B1 | Conditional validators and a redirect to the other approved feed | The redirect was followed (two requests to it) and the validators were sent to the destination |
| B2 | Redirect counted after the fact, with a limit of zero | Not reproduced: exactly one feed request was sent. Kept as a test |
| C1 | Valid Retry-After of 30 days | The source was requested again after 8 days |
| C2 | Connection refused with no HTTP response, robots.txt already read | A second attempt was made at once |
| C3 | Timeout with no response, robots.txt already read | The source was contacted again straight after |
| D1 | A caller-supplied time given to the real entry | Accepted |
| E1 | Layout script changed after the kept stories were deleted | Served with the old wording (status 200) |
| E2 | One extra, unlisted file in the shell | Served (status 200) |
| E3 | Template changed after the kept stories were deleted | Pages were built from it and showed the old wording |
| F | Reading-only source, two runs with a restart between | The validator was kept; the second run sent `If-None-Match`, received 304 and showed nothing (fetched 0, transient 0) |
| G | Subscriptions page | 11 buttons sent a delete request on a single click |

Raw output: the A to D results and the E, F and G results were captured from the reviewed commit and are summarised here. C2 and C3 only reproduce once robots.txt is cached: the first request of a run sets the status that masked them, so the reproduction reads robots.txt first and then makes a second get.

## Corrections

**A. Permission at the network boundary.** Every actual request, robots.txt included, passes through one gate. Immediately before sending it, and after any spacing wait, the gate rechecks identifier activity, plan expiry, approval expiry, eligibility, subscription, automatic-refresh availability on the date of the request, the exact endpoint (the reviewed configuration must still name the plan's feed address, and the request must be that feed or its own origin's robots.txt) and the conditions (the plan's interval may not be below the configuration's minimum). A refusal sets a code (`identifier-inactive`, `plan-expired`, `approval-expired`, `permission-withdrawn`, `endpoint-no-longer-approved`, `conditions-changed`) and no request is sent. Outdated configuration or an expired approval never enables a further request.

**B. Redirects.** The plan must say `maxRedirects: 0` or it is refused. No redirect is followed. A 3xx answer stops the source and holds it for manual review; the destination is not requested and not recorded, and no validator is ever sent to it. `clearHold` lets a person release the hold after review. A 304 answer to a request that carried no conditions is treated as unexpected, not as a result.

**C. Retry-After.** The period is never shortened. A valid value beyond seven days sets a manual-review state for the origin (`retry-after-beyond-supported-bound`) rather than being cut to seven days. Malformed values use the plan's conservative back-off. A connection failure or timeout with no response starts the attempt interval, the same as an HTTP answer.

**D. Clock.** `runApprovedRefresh` takes only the plan and the approval, and refuses a time option. It uses the real clock. Simulated time exists only through `__executeWithTransportFactory`, which is for isolated offline tests. Approval and plan validity and permission are rechecked during the run (P5A-46).

**E. Persistent shell.** The shell is cut with a manifest (`shell.json`: name, size and SHA-256 of the template and every layout file). It is used only when the files on disk are exactly the manifest, of layout types only, within size bounds, free of a data block or long data attribute, and free of everything the program holds, now including each source's name and address. Anything else (changed, added, removed, unreadable, no manifest) invalidates the whole shell, which is removed; the pages then use the first-run layout and assets are not served. Assets are re-hashed at the moment they are served. The old path-based serving (`safeShellFile`) is gone. Because the manifest is checked, deleting the content first does not make a changed file acceptable (P5A-54 to 60).

**F. 304 and reading-only sources.** Validators are sent only for a source that keeps its stories and holds some, and are kept only after the body was read and stored. A reading-only source never has validators kept, so it is not left empty after a restart (P5A-49). Withdrawal, expiry of keeping, deletion of kept stories and a malformed answer all lead to an unconditional next request with no validator left behind (P5A-51, 52). A deletion made while a request is in flight is not undone by the transport saving an older copy of the state (P5A-53).

**G. Destructive deletion.** Each Delete control (per source, and all) opens a confirmation region (`aria-expanded`, `aria-controls`, `role="group"`, labelled by its heading, hidden until opened). It says that the kept copies cannot be recovered, that it does not unsubscribe and does not remove saved links, and that it does not stop a later refresh from fetching again if the rules allow. The confirm button is the only control carrying the request. Cancel and Escape close the region and return focus to the opener; opening moves focus to Cancel. Cancelling changes nothing (P5A-61, 62, and a browser scenario in `personal-interactions.test.mjs`, which runs in CI).

**H. Version.** `0.5.0` is accepted as the pre-release development version. The root `package.json` is the only place it is held (there is no root lockfile; the site has its own, with no version). It is the version the identifier carries. It does not mean that Personal V1 or real collection is ready (P5A-63).

## Not changed, noted for the reviewer

- The explanation wording "Selected each morning, the same for every reader" in the shared menu is a Public-site matter; see pull request 49.
- The browser scenario for the confirmation, and any change to the Subscriptions page fingerprints, can only be shown by CI (the browsers are not available in the working environment).
- The redirect-limit concern (B2: an extra request when the limit is zero) was **not reproduced** and is kept as a test only. It is distinct from the confirmed defects above.

## Second review (9 December 2026): what was found, corrected and left for P5B

The second review accepted the first corrections in principle and asked for six further items. Test numbers are P5A-64 to P5A-83 in `test/p5a-offline.test.mjs`.

| Item | What was established | Result |
|---|---|---|
| A. Several feeds of one organisation | The proposed EASA configuration listed two feed addresses under one source id. The shared pipeline fetches only a source's first feed, and the plan validator refuses a repeated source id, so the second feed could never be collected. | Each feed is its own source with the same `ownerGroup` (one publisher in every count), its own interval, attribution and deduplication. A configuration listing two addresses under one source is refused (`one-feed-per-source`). Demonstrated offline: two fictional feeds of one origin, one robots read, each feed once (P5A-64, 66). |
| B. Item-level restrictions | Personal passed `NO_ITEM_POLICY` to the shared pipeline, so only source-level rights applied. A licence that excludes some material cannot grant every item. | Fail closed. See "Item-level restrictions" below. |
| C. Reading-only delivery | The real entry returned counts only, so reading-only stories could not reach the interface. | A contract, below. Real server path still inactive. |
| D. Build failure | `currentGeneration(ctx)` is null before a first build; the failure message dereferenced it, so a failed first build was an unhandled rejection. | Fixed. A failed first build or rebuild leaves a working interface that says what happened and retries; a withdrawn permission still retires the site while builds fail (P5A-70, 71). |
| E. Boundaries | See below. | Corrected where reproduced; guarantees stated exactly. |
| F. Product decisions | Recorded below. | No code change. |

**A. Project policy and the origin batch.** The approved project floors are enforced at the real entry, before any request (`project-policy.mjs`): at least 60 minutes between requests to one feed, one collection batch per origin per 60 minutes (the reviewed feeds of one origin may all be collected within that batch), at least 2 seconds between outbound requests, at most 14 days' retention and 240-character excerpts, no publisher imagery, no article bodies, no external AI. The origin batch time and the last request time are kept in `state/fetch-state.json`, so the limits hold across separate runs and restarts and are not an in-memory delay (P5A-65). A plan below any floor is refused (P5A-67). A stricter publisher requirement always prevails over a floor.

**B. Item-level restrictions.** Findings: Public already has a fail-closed per-item mechanism (A4: `src/ingest/item-policy.mjs`, organisation read from one declared field, exact match, unknown excluded before anything is stored, a profile can only narrow). Personal did not use it. Now:
- Every source in a live configuration declares `scope.itemRestrictions = { mode, basis }`. An undeclared source is refused, because unknown restrictions fail closed (P5A-76). `none-declared` records that the reviewer established that the permission applies to every item in the reviewed feed; `policy-required` says some items may be restricted.
- A `policy-required` source is unusable (every purpose not effective, reason `item-level-policy-required`) unless the home holds an item policy for it (`config/item-policy.json`, the A4 format), no profile of it has lapsed, and at least one profile allows (P5A-73, 74). A policy file that is not understood makes the whole configuration unusable (P5A-75).
- With a policy, each item is decided before anything is stored, shown or counted: an item whose organisation is missing, unmatched, excluded, or only partly approved is dropped, and only a count by reason survives, in the run result and the run record (P5A-72).
- A changed policy changes the decision digest, so work done under the old policy is superseded.
- **Retained items follow the current decision (corrective PR, `docs/product/PERSONAL-ITEM-LEVEL-PROVENANCE.md`).** An earlier version decided an item once, at collection, and built from the store at source level. That is closed: a retained item of a policy-required source carries the minimum provenance to be decided again and is re-decided at every sweep and every build.

What this does **not** establish, and is a P5B requirement to resolve before P5C: whether a given publisher's feed carries any field that identifies restricted items. For EASA and RUSI nothing in the archived terms has been shown to put such a field in the feed, so each of them needs one of two recorded findings before activation: (1) `none-declared`, with the reviewer's basis (for example that the permitted use is limited to headline, link and attribution of the publisher's own feed items, and no image or body is ever retrieved), or (2) `policy-required`, with an organisation field observed in the real feed (a separate, approved inspection). Neither is decided here.

**C. Contract for reading-only delivery (P5C, not started).** A reading-only source (read-display and transient, no store) has its stories fetched, shown and then gone. `runApprovedRefresh` now returns the content-free result (counts, statuses, excluded counts, the run record) together with `takeTransient()`: a function that hands the stories over exactly once. Being a function, serialising or logging the result cannot carry wording; a second call returns nothing (P5A-77). The interface keeps them in memory only (`adoptTransient`, `transient-handoff.mjs`), re-decides them at every request against the current permissions, replaces a source's earlier stories on a new hand-over, drops them at withdrawal, and loses them at a restart (P5A-78). They are in no file of the home after a rebuild, not in the state endpoint, not in any log line, and no script in `src/personal` uses browser storage (P5A-78, 79). Nothing in the server or the command line reaches the real run (P5A-79); `adoptTransient` on the server handle is inert until P5C is approved.

**E. Boundaries.**
- *Retry-After.* Reproduced: a valid value of more than 308 digits became the 15-minute default, a 23-digit value threw `RangeError` inside the transport, and an HTTP date beyond year 275760 became the default. A well-formed value too large to represent is now held for manual review until the latest representable time; it is never given a shorter wait and cannot raise an exception (P5A-80).
- *Expiry between collection and commit.* The commit is decided as of the time it happens, not the run's start date. If the date moved on and anything that decides what may be kept differs, nothing is written and the run reports `superseded`; otherwise it commits under the later date, so a retention end is applied (P5A-81).
- *Validators.* When retained copies expire or are deleted while a conditional request is in flight, the validators are dropped at the commit and the next request is unconditional (P5A-82).
- *Shell integrity.* Full verification (every file's hash, the structural rules, the search for held content) is cached under a signature of file sizes, modification times and held content. Reproduced: the page template was trusted from the cache, so a same-size change that kept its modification time was not noticed. The template is now re-hashed at every use; assets were already re-read and re-hashed when served. The manifest is a guard against damage, stale files and held wording; it is not a defence against someone who can already write to the home folder (P5A-83).
- Not changed: no wider hardening research was undertaken.

## Decisions recorded

1. One confirmation is sufficient for deleting a source's retained stories or all retained stories. No second confirmation or typed phrase is added.
2. A held redirect stays subject to manual review. A future interface may show the reason and review status but must not clear the hold itself or authorise a new endpoint (`clearHold` is not exposed).
3. Version `0.5.0` remains accepted as a development version.
4. Merge approval for this pull request is for the reviewer, once the CI evidence is reported.
