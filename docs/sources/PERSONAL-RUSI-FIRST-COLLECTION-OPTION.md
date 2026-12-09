# RUSI-only first collection: an independent option (preparation, 9 December 2026)

> **Updated 9 December 2026 (21:43 review):** the final proposed real configuration and single-use run plan are in `PERSONAL-RUSI-FIRST-RUN-PROPOSAL.md`; identification is `product-only` (#58); the real-session wiring is #59. That document's condition list supersedes section 5 below.

**Status: a preparation document. It activates no permission and authorises no collection** (P5C needs its own explicit approval). It sets out the shortest route to a first usable Personal collection that does **not** wait for the EASA inspection, because RUSI is reading-only and retains nothing.

## 1. Why RUSI can go first and independently

| | RUSI | EASA |
|---|---|---|
| Item-level question | None needed: `none-declared` on the express, narrow, feed-wide reading permission (accepted in principle, 9 December) | Open: needs a policy, which needs the feed's item structure, which needs the separately approved inspection |
| What is kept | **Nothing.** Headline and link are shown from memory and gone when the program stops | Stories are stored (14 days), so item-level narrowing must be enforced on the store |
| Item-level enforcement fix (pull request to be reviewed) | Not needed: nothing is stored | Needed before real retention |
| Contact condition | Cessation on request (express). A monitored mailbox is not required by the text; see the low-maintenance requirement | None stated |

The EASA inspection, the item-level fix and RUSI therefore do not depend on each other. RUSI readiness is not tied to the inspection.

## 2. Exactly what the use is

Only the express, private, individual, non-commercial, feed-wide reading permission:

* **Headline and a working link**, shown immediately, with attribution ("Source: Royal United Services Institute (RUSI)").
* **Ordinary retrieval** of the two feeds (the permission describes readers retrieving updates automatically), with only the rendering operations needed to show a headline, a link and attribution.
* **Cessation on request**, at once, by a switch that turns the source off and clears what is held.
* **Nothing else is inferred:** no storage of publisher wording, no excerpt (the feed description is not used), no grouping, no categorisation or analysis of article text, no image, no external AI. The source-level subject section (`defence`) is a label for where the source sits, not an analysis of any item; an item is not implied to concern defence merely because RUSI published it.
* A bookmark of a RUSI item keeps the link and the person's own note only, never the headline (wording is kept only while its source's permissions allow storing it, which RUSI's do not).
* If any feed item is ever seen to state an exclusion or restriction, the affected use stops and the mode is reviewed (`policy-required`) before anything further.

## 3. What the configuration would say (not activated; for a later approved change)

The two inactive proposals (`rusi-latest-publications`, `rusi-latest-commentary`) already carry `institution`, `defence`, `https://www.rusi.org/` and `none-declared`. A real configuration would additionally record, per source, only:

| Purpose | Status | Basis |
|---|---|---|
| read-display | `confirmed` | the archived RUSI RSS terms (published guidelines), with the archive hash, supplied page address and date, **once Dream confirms the capture address** |
| fetch | `confirmed` | the accepted interpretation (reader retrieval; an I-marked purpose, recorded with its precise interpretation and reviewed by Dream), with clause and review date |
| transient, store, excerpt, categorise, group, analyse, images | left `pending` or absent | not granted; reading-only needs only the first two |

So the effective features are **Read headlines and links** and **Retrieve the feed automatically**, and not Keep headlines on this computer. The engine's own rule already makes a source with `read-display` and `fetch` but no `store` reading-only.

## 4. The first collection, as it would be planned (a skeleton, not an approved plan)

* **Requests:** the `robots.txt` of `www.rusi.org` (read first; the fetcher checks it before any request), then the two archived feed addresses: `https://www.rusi.org/rss/latest-publications.xml` and `https://www.rusi.org/rss/latest-commentary.xml`. Three requests, one run. Their availability is untested.
* **Limits (existing project policy and safeguards):** 60 minutes per feed; one batch for the origin; at least 2 seconds between requests; no redirect followed (a redirect stops the source for manual review); `Retry-After` never shortened; robots rules obeyed; the guarded network layer; the approved plan, nonce and hash, one run.
* **Result:** the real entry returns a content-free part and a one-shot `takeTransient()` hand-over (since pull request 50, tests P5A-77 onward); the session adopts it once through `adoptRun` (pull request 55, draft), and the stories appear on "Reading now" with their source, the label "reading only", and a working link.
* **No stored item, run-record wording, snapshot, search index, log or history of RUSI wording.**

## 5. What stands between today and that run

| # | Blocker | Who | Notes |
|---|---|---|---|
| 1 | Review of this document and acceptance of `none-declared` on the recorded basis | Dream | Accepted in principle on 9 December; final acceptance is a record |
| 2 | Owner confirmation of the capture addresses | Done (9 December, 20:58) | All nine supplied addresses owner-confirmed; final addresses not recorded; no re-capture |
| 3 | The identification decision | Dream, then one reviewed code change | The Issues page is available, not routinely monitored. The current identifier rule needs a monitored route, so no run can start. Proposed: a per-source identification need (`PERSONAL-LOW-MAINTENANCE-REQUIREMENT.md`, section 4), with RUSI's express cessation met by automatic stop signals and the switch, if Dream accepts the residual delay for a request sent only to Issues |
| 4 | A real Personal configuration recording the permissions in section 3 | Dream (separate approval) | The home is not initialised; nothing is created now |
| 5 | **Real-entry hand-over wiring** | Pull request 55 (draft) | Correction: the real entry already returns a one-shot `takeTransient()` with its content-free part (since pull request 50); it did not return counts only. Pull request 55 adds `adoptRun`, which connects that hand-over to the session. The real entry stays inactive |
| 6 | An exact first-run plan with its hash, spacing, window, and nonce | Written after 4 | The skeleton above becomes the plan |
| 7 | P5C approval | Dream | Separate and explicit |

Item 5 is prepared (pull request 55); item 6 follows item 4; items 1, 3 (the decision), 4 and 7 are Dream's. RUSI does not wait for EASA.

## 6. Left alone

EASA, ONS, BBC, Guardian, Mongabay and ESA keep their existing evidence decisions. No change to Public launch gates, holds, the experimental grouping, or the Public organisation-based publisher cap.
