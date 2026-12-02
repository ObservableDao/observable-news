# A6: cumulative integration audit (2 December 2026)

**Status: accepted in principle by Dream on 2 December 2026; merged once its integration checks were green (the merge commit is recorded in the pull request and the roadmap). Merging it completes milestone M2A.** One scoped change: it adds an audit, a cumulative benchmark and tests; it changes no right, no hold, no source, no grouping rule and no threshold. Fictional material only throughout.

**Not the public launch gate, and not experimental grouping acceptance.** M2A complete is not launch readiness. Passing A6 says the pieces built so far fit together and stay inside their limits. It does not satisfy the public launch gate (five independent organisations with confirmed rights and active feeds) and it is not the acceptance of the experimental grouping work. **No real collection, deployment or publisher contact occurred** in producing it: no feed was fetched, no API probed, no mailbox, account, domain or Cloudflare project created, and the only network use was GitHub Actions running this repository's own workflows on fictional data.

Source tree: see "Provenance" at the end. Results below are from the commit named there.

## Acceptance matrix

Each row names the requirement, the test or artifact that checks it, and the result. Test ids are checked against the test files by `A6-8`, so this table cannot cite a test that does not exist. "Result" is pass unless a row says otherwise; figures are in the sections that follow.

### The original A1 to A5 requirements

These rows restate the requirements of the five earlier steps and point at tests that already exist, rather than repeating them. A6 adds no test that duplicates one of these.

| Requirement | Test or artifact | Result |
|---|---|---|
| **A1, publisher counts.** One organisation is one publisher however many feeds or articles it has; distinct organisations are counted separately; the count never depends on item order; a missing owner is an error, never a guess; every registered source has an owner | `test/attribution-characterisation.test.mjs`: A1-1, A1-2, A1-3, A1-5, A1-6 | pass |
| A shared homepage host never merges organisations; it is reported for evidence and a reviewed one is documented without changing a count | `test/attribution-characterisation.test.mjs`: A1-4, A1-4b | pass |
| Gates and penalties use organisations, not feeds; two sources returning one URL give one item and transfer no attribution or permission | `test/attribution-characterisation.test.mjs`: A1-7, A1-8, A1-10 | pass |
| **A2, publisher counts in stored state and the snapshot.** The snapshot and the stored state give the same count, in the same field with the same meaning, and it counts publishing organisations, not feeds; a second article from the same publisher adds neither a publisher nor a comparison page | `test/attribution-characterisation.test.mjs`: A2; `test/attribution-a2.test.mjs`: B1, B2, B3, B7; `test/group-summaries.test.mjs`: S5 | pass |
| Pruning keeps group summaries and counts consistent; repeated runs change nothing | `test/group-summaries.test.mjs`: S1, S2, S3, S4, S6, S7, S8, S9 | pass |
| **Story eligibility.** Grouping needs the analyse and group rights, and the prerequisites are the same in actual decisions as in readiness; an excluded or narrowed item adds no publisher, no ranking and no story page; "new reports" is a statement about time order and nothing more | `test/a4-same-source-conflicts.test.mjs`: S7, S7b, S7c; `test/item-policy.test.mjs`: A4-9, A4-13; `test/attribution-a2-integrity.test.mjs`: C1, C2, C3, C4 | pass |
| **Stable group IDs.** Group ids never repeat, even after a long gap or from older state; removing a group never lets its id be reused; a permitted group keeps its identity when one member is removed; a title change never regroups; A2 and A3 left grouping and ids as the grouper produced them | `test/ingest-fixes.test.mjs`: F5, F5b; `test/group-summaries.test.mjs`: S10; `test/a4-corrective.test.mjs`: G3, G5, G6; `test/a3-headline-revisions.test.mjs`: A3-20; `test/attribution-a2.test.mjs`: B8 | pass |
| **A3, revision handling.** The current headline follows the publisher; earlier wording is kept only with its own right and within a hard limit; a changed URL is a new item; wording is never read for meaning; a correction label comes only from a reviewed mapping and none is enabled; a hostile feed stays under the state limit | `test/a3-headline-revisions.test.mjs`: A3-1, A3-2, A3-3, A3-4, A3-5, A3-6, A3-7, A3-8, A3-9, A3-10, A3-12, A3-13, A3-19, A3-22; `test/a3-corrections-round.test.mjs`: A3-R1, A3-R2, A3-R3, A3-R5, A3-R6, A3-R12, A3-R13 | pass |
| **Neutral editorial wording.** Counts are of publishing organisations and never "N sources"; labels say what they mean (not a revision, a check, or another publisher); retired phrases are found in generated text and never in publisher-owned text; a publisher headline can neither supply nor spoof a label; the promise of corrected headlines "at the next update" is refused; a fictional-editorial label is required where a Bigger Picture assessment appears | `test/attribution-a2.test.mjs`: B4, B9, B10, B12, B13; `test/attribution-a2-integrity.test.mjs`: C5, D3a, D3b, D3c, D3d, D3e; `test/a3-corrections-round.test.mjs`: A3-R14; `test/demonstration.test.mjs`: D17 | pass |
| **A4, item-level permissions** and **A5, internal conflicting-figures flag** | see "Permissions and boundaries" below | pass |

### Attribution and editorial integrity

| Requirement | Test or artifact | Result |
|---|---|---|
| Every Astro surface, M0, the feed and search material that shows an attributed source carries the credit its register entry asks for (publisher, original link, licence, notices, author, change label) | `test/credit-rendering.test.mjs`: CR-1, CR-4, CR-8; `site/scripts/credit-checks.mjs` run by `site/scripts/check-dist.mjs` | pass |
| An author is a name only: an address, link or markup is never kept; absent and discarded are told apart; nothing is fabricated | `test/attribution-compliance.test.mjs`: ATT-2, ATT-3 | pass |
| The author credit never stands in for an organisation or the item-policy selector, and the reverse | `test/attribution-compliance.test.mjs`: ATT-7 | pass |
| Copies of one article that disagree about the author leave the item uncredited and out | `test/credit-rendering.test.mjs`: CR-9; `test/attribution-compliance.test.mjs`: ATT-5 | pass |
| Credit completeness fails closed; an item that cannot be credited is not displayed | `test/attribution-compliance.test.mjs`: ATT-4, ATT-6 | pass |
| A requirement added later hides stored items that lack it; one withdrawn shows them without credit | `test/credit-rendering.test.mjs`: CR-10 | pass |
| Names, notices and addresses are escaped on every surface; a non-https address is refused | `test/credit-rendering.test.mjs`: CR-5, CR-7 | pass |
| Credit is kept out of the search index, and an attributed headline is not repeated in a page title | `test/credit-rendering.test.mjs`: CR-6; `site/scripts/credit-checks.mjs` | pass |
| The production credit gate is closed unless it records a verification; an invalid file is refused; the snapshot default is that gate | `test/credit-rendering.test.mjs`: CR-3; `test/attribution-compliance.test.mjs`: ATT-8; `test/a6-integration.test.mjs`: A6-4 | pass |

### Permissions and boundaries

| Requirement | Test or artifact | Result |
|---|---|---|
| Holds only narrow; a malformed or missing holds file stops every boundary instead of running without it | `test/attribution-compliance.test.mjs`: HOLD-1, HOLD-2, HOLD-3; `test/credit-rendering.test.mjs`: CR-13 | pass |
| The live pipeline works from the effective register: a held source is not fetched, kept or shown | `test/attribution-compliance.test.mjs`: HOLD-5 | pass |
| The Global Voices hold and the excerpt hold stand; NASA text rights are pending with the history kept; no right is upgraded | `test/attribution-compliance.test.mjs`: HOLD-6, HOLD-7; `test/credit-rendering.test.mjs`: CR-12; `test/a6-integration.test.mjs`: A6-3 | pass |
| Readiness reports recorded and effective figures separately; the launch gate uses the effective ones | `test/attribution-compliance.test.mjs`: HOLD-4; `test/credit-rendering.test.mjs`: CR-11; `test/source-readiness.test.mjs`: R1 | pass |
| Item-level permission fails closed (GOV.UK is excluded whatever an item says), is applied before analysis, grouping, storage and counting, and follows the current permission for stored items | `test/item-policy.test.mjs`: A4-1, A4-2, A4-5, A4-9, A4-11, A4-12 | pass |
| A permission change is applied before any new grouping decision; a narrowed item leaves the index | `test/a4-corrective.test.mjs`: G3, G4, G5, C1, C2 | pass |
| The defaults are protective: collect and the snapshot use the production policy and gate when none is passed | `test/item-policy.test.mjs`: A4-16; `test/attribution-compliance.test.mjs`: ATT-8 | pass |
| The M0 renderer cannot bypass any of this | `test/credit-rendering.test.mjs`: CR-1, CR-2; `test/a4-corrective.test.mjs`: M1 | pass |
| The internal figure tool (A5) reads under the effective permissions and fails closed before reading any item | `test/figure-flags-isolation.test.mjs`: A5-FIX-1, A5-FIX-2, A5-FIX-3, A5-FIX-9 | pass |
| A5 data reaches no public path: no source, script, workflow, site file, snapshot, index, artifact or log names it, and it writes only under the ignored `internal-out/` as it is on disk | `test/figure-flags.test.mjs`: FIG-12, FIG-14, FIG-15; `test/figure-flags-isolation.test.mjs`: A5-FIX-4, A5-FIX-5, A5-FIX-6, A5-FIX-7, A5-FIX-8, A5-FIX-12; `test/a6-integration.test.mjs`: A6-7 | pass |
| A5 abstains on signed, bracketed, ambiguous-currency, invalid-time, revised and same-publisher figures, and writes open intervals explicitly | `test/figure-flags-isolation.test.mjs`: A5-FIX-10, A5-FIX-11 | pass |
| No real headline history and no real correction label is enabled | `test/a6-integration.test.mjs`: A6-2; `test/a3-headline-revisions.test.mjs`: A3-1 | pass |
| Nothing collects, schedules, deploys or contacts anyone | `test/demonstration.test.mjs`: D16; `test/a6-integration.test.mjs`: A6-1; `scripts/check-workflows.mjs` | pass |
| Experimental research cannot reach production | `test/research-isolation.test.mjs`: P1, P2, P4 | pass |
| Fictional material stays fictional: no registered publisher in a fixture, every sample link on the reserved `.example` domain | `test/site-snapshot.test.mjs`: M3; `test/demonstration.test.mjs`: D13; `test/a6-integration.test.mjs`: A6-6 | pass |

### Website and security (desktop, tablet and phone; light and dark)

Pages checked: homepage, Latest, every section, story pages (including one with attributed material), the briefing and an older edition, Explore, search, a library page, History & Impact and three subjects, About, Sources, Contact, Removal, Corrections, Credits, Accessibility, Privacy, Status.

| Requirement | Test or artifact | Result |
|---|---|---|
| Zero axe violations (WCAG 2.0, 2.1, 2.2 A and AA, which includes contrast and target size) on every page at three widths in both themes | `site/scripts/browser-checks.mjs` (CI `site` workflow, `build` job) | pass (CI run 46807930404) |
| Keyboard: the skip link is the first tab stop and works, every tab stop is visible and shows a focus indicator, nothing traps focus | `site/scripts/browser-checks.mjs` ("Keyboard" checks) | pass (CI run 46807930404) |
| Buttons, inputs and selects are at least 24 by 24 CSS pixels on a phone | `site/scripts/browser-checks.mjs` ("Target size") | pass (CI run 46807930404) |
| No sideways scrolling at any width | `site/scripts/browser-checks.mjs` | pass (CI run 46807930404) |
| Every internal link and asset resolves; external links carry `rel="noopener"`; every internal link is a clean trailing-slash path | `site/scripts/check-dist.mjs`; `site/scripts/browser-checks.mjs` ("Canonical URLs") | pass (CI run 46807930404) |
| Canonical URLs: none is declared on a demonstration build (there is no domain), every page is `noindex`, there is no sitemap | `test/demonstration.test.mjs`: D3; `site/scripts/browser-checks.mjs` ("Canonical URLs") | pass (CI run 46807930404) |
| Search controls: labelled input, submit button, status region, empty and no-result states | `site/scripts/browser-checks.mjs` ("Search controls") | pass (CI run 46807930404) |
| Content-Security-Policy: no inline script or style, no violation, no console error on any page | `site/scripts/check-dist.mjs`; `site/scripts/browser-checks.mjs` | pass (CI run 46807930404) |
| Escaping and input validation: a hostile or very long query is shown as text and runs nothing | `site/scripts/browser-checks.mjs` ("Escaping and input validation"); `test/credit-rendering.test.mjs`: CR-5, CR-7 | pass (CI run 46807930404) |
| Demonstration provenance: banner, status wording, footer links; no real publisher outside the methodology pages; the artifact records the exact source commit and tree | `test/demonstration.test.mjs`: D1, D2, D8, D9, D10, D19 | pass |
| Contact, removal and correction pages say what they do: no address and no deadline until approved; silence is not permission | `test/demonstration.test.mjs`: D4, D5, D6, D7, D15 | pass |
| Pages work without JavaScript | `site/scripts/browser-checks.mjs` | pass (CI run 46807930404) |

### Performance (no paid service, no new runtime dependency)

| Requirement | Test or artifact | Result |
|---|---|---|
| Collection compute p95 at most 1.5 s at full volume with attribution metadata | `scripts/bench-integration.mjs` (CI `benchmark` workflow, `integration` job) | pass: 399 ms (run 46807930354) |
| SimHash comparisons per new item p95 at most 200 | `scripts/bench-integration.mjs` | pass: p95 2 steady state, p95 5 (max 19) over 28,000 warm-up items (run 46807930354) |
| State at most 18 MiB target and 25 MiB hard ceiling | `scripts/bench-integration.mjs`; `scripts/bench-state-budget.mjs` | pass: 14.84 MiB with attribution; state-budget scenarios 14.17, 14.93, 17.28 MiB, and the hostile bound pruned back to the target (run 46807930354) |
| Compressed page at most 80 kB | `site/scripts/check-dist.mjs` | pass: largest page 23 kB (preview), 41 kB (full volume) |
| Build time within +10% of the base branch, warning above 7% | `site/scripts/bench-compare.mjs` (CI `site` workflow, `compare` job) | pass on the final head: total p50 +1.8%, p95 -6.1% (run 46807930404). One earlier run failed on runner noise, see below |
| Cumulative build time within +10% of the pinned M1 reference | `site/scripts/bench-compare.mjs` (CI `site` workflow run with `reference`) | pass with a warning: total p50 +9.2%, p95 +8.7% (run 46809281136) |
| Units are reconciled and no threshold is relaxed | `test/a6-integration.test.mjs`: A6-5 | pass |

## Units

The state limits are binary: **MiB** (1 MiB = 1,048,576 bytes), so the 18 MiB target is 18,874,368 bytes and the 25 MiB ceiling is 26,214,400 bytes, exactly as `STATE_TARGET_BYTES` and `STATE_BYTE_LIMIT` define them. Older text in `docs/BENCHMARKS.md` says "MB" for the same 25 limit; it meant MiB (the harness divides by 2^20). The page budget is **decimal kB**: 80 kB is 80,000 bytes (`MAX_HTML_GZ`), the smaller of the two possible readings (80 KiB is 81,920 bytes), so it is not relaxed. `scripts/bench-integration.mjs` checks the state against the MiB target and also against 18,000,000 bytes, the stricter decimal reading of "18 MB", and reports both. No byte threshold was changed.

## What the cumulative benchmark measures

Eighty synthetic sources, 2,000 items a day, 14-day retention, **an attribution block requiring the item's author on every source**, headline history on every source that shows headlines, and a byline on the feed items (80 per cent a name, 10 per cent none, 10 per cent an address only, which is discarded). It warms 14 days (28,000 retained items), then replays 20 steady-state collections of the newest items with half the feeds unchanged (304). Comparisons per new item are read from the grouper's own counter around every `add`, both during the steady-state runs and over the whole 14-day warm-up (28,000 items), so the sample is not only the few dozen items of a quiet 15-minute run.

## Results

Tested head `5a9ac4dca53e805fad141a725d74f34284d34041` (tree `dde410b310e06ad9a156b9bf4671e3c8ef7f9c35`), on top of main `077426ca7513b56b06525dc7bb1bbc8254a7c2d5`. All three workflows succeeded on it: `site` 46807930404, `benchmark` 46807930354, `ci` 46807930391 (`test`: 559 tests, 557 pass, 1 skipped, 1 todo, 0 fail; the same count locally). The pinned-reference run is `site` 46809281136 (manual dispatch with `reference`).

**Website.** 30 pages × 3 widths (1440, 1024, 390) × 2 themes, axe WCAG 2.0, 2.1 and 2.2 A and AA: **0 violations**. 35 of 35 behaviour checks passed, including 14 keyboard checks (7 pages × desktop and phone), target size, search controls, hostile and 5,000-character queries, canonical URLs, menu focus handling, no-JavaScript. No CSP violation and no console error on any page; no sideways scrolling at any width. `check-dist`: 258 files, 6.92 MB, 107 HTML pages, largest page 23 kB compressed (preview); at full volume (2,000 items a day for 14 days) 7,044 files, 185.79 MB, 3,446 HTML pages, largest page 41 kB compressed. Credit: 35 attributed items of 2 sources carry 60 credit blocks on 42 pages and 59 excerpt change labels, and none is in the search index.

**Findings the new checks made, and their fixes (in this change):** a very long search query widened the page (`overflow-wrap` added to the search status and results); the "All" feed-filter tab was 17 px wide on a phone (minimum width 32 px). Nothing else failed.

**Collection at full volume with attribution metadata** (`integration` job, 20 runs, Node 22, 4 cores):

| Measure | Limit | Measured |
|---|---|---|
| Collection compute p95 (steady state) | 1,500 ms | 399 ms (p50 361, max 402) |
| SimHash comparisons per new item p95, steady-state runs | 200 | 2 (max 2, mean 0.4) |
| SimHash comparisons per new item p95, 14-day warm-up (28,000 items) | 200 | 5 (max 19) |
| State, 28,000 retained items | 18 MiB (18,874,368 bytes) | 14.84 MiB (15.57 MB) |
| State | 25 MiB (26,214,400 bytes) | 14.84 MiB |
| Bylines kept on retained items that need them | | 20,068 of 28,000 |

The separate state-budget job (history right on every source, then 6 rounds of revisions, then a hostile bound) reports 14.17, 14.93 and 17.28 MiB for its scenarios and brings the maximal-history bound from 31.93 MiB back to the target by dropping history only.

**Build time against `main`** (`compare`, five interleaved pairs on one runner). Three runs on this branch: two passed; one **failed** on commit `670421a` with total p95 +11.0% (p50 +2.0%). A plausible explanation, not a proven cause, is one slow runner sample rather than the change: in that run's pair 2 the head's Astro step took 26.1 s against 21.3 to 23.4 s in its other four runs, so the "p95" (the slowest of five) moved while four pairs differed by 1 to 3 per cent, and the change between base and head was one CSS rule. That commit was not re-run on its own to test the explanation, so it stays an explanation; what is established is that the budget was not raised and that the later runs of the final head passed. The final head passed (total p50 +1.8%, p95 -6.1%; Astro p50 +2.7%). The budget was not raised. The comparison's p95 over five pairs is an empirical maximum (see `docs/BENCHMARKS.md`), so a single outlier can fail a run; a re-run is the usual remedy, and a fix to the method (more pairs, or deciding on the median) would be a reviewed change to the check, not a budget change.

**Cumulative build time against the pinned M1 reference** (`4ee872cf`, five pairs, full volume): total **p50 +9.2%, p95 +8.7%**, snapshot +13.8% p50, Astro +8.5%, Pagefind +6.3%; **passes the +10% budget, with the +7% warning**. Per pair, the reference's total was 29.1 to 30.3 s and the head's 32.1 to 33.0 s. The integrity check is timed separately and not in the budget (reference 4.4 s, now 16.2 to 17.4 s, because it now checks credit, history and exclusion on every page). The remaining margin is 0.8 to 1.3 points: see limitations.

**Artifacts.** `site-preview-46807930404` (artifact 15569357910: the built demonstration site, `browser-report.json`, screenshots, `dist-report.json` and the source-tree record), `site-compare-46807930404` (15570490763), `site-bench-46807930404` (15569268086), `integration-bench` (15569892213), `state-budget` (15569073077), `benchmark-fixtures` (15569337677), `site-reference-46809281136` (15569799219, kept 90 days). Credit close-up and History screenshots are in the build log of run 46807930404 (label `log-screenshots`).

## Readiness, recorded and effective

Computed by `node scripts/source-readiness.mjs --json` on the register at this commit, as of 2026-12-02. The **recorded** figures are the register's recorded rights and activity; the **effective** figures apply the documentary hold and require the attribution requirements to be renderable. The launch gate uses the effective ones.

| Measure | Recorded | Effective |
|---|---|---|
| Fetch, analyse, group and headline confirmed (pipeline) | 5 | 4 |
| Public display of headlines permitted | 4 | 3 |
| Automatic grouping permitted | 4 | 3 |
| Public excerpts permitted | 2 | 1 |
| Rights confirmed and recently verified active | 3 | 2 |
| Independent organisations, display-eligible | 3 | 2 |
| Independent organisations, display-eligible and active | 2 | 1 |
| Independent organisations, grouping-permitted | 3 | 2 |
| Launch gate, display-eligible (needs 5) | not met | not met |
| Launch gate, display-eligible and active (needs 5) | not met | not met |

Effective coverage by launch section (rights confirmed / and active / independent organisations): UK 2 / 1 / 1, World 1 / 1 / 1 (recorded 2 / 2 / 2), Science and space 1 / 1 / 1, Technology and AI 0 / 0 / 0, Business 1 / 1 / 0, Defence and aerospace 0 / 0 / 0. The difference between recorded and effective is the Global Voices hold. Effective evaluation eligibility is 0 (no source has the evaluation right). The launch gate therefore remains **not met**, and A6 does not change that.

## Skipped and todo tests

The suite reports 559 tests: 557 pass, **1 skipped**, **1 todo**, 0 fail. Neither is hidden.

* **Skipped: `desk export CLI -> public publish run -> acknowledgement; a substituted bundle is rejected`** (`test/e2e-desk.test.mjs`). It drives the real desk repository's export command and skips itself when that repository is not checked out next to this one, as it is not in this repository's CI. The desk repository's own workflow checks this repository out into a subfolder, not beside it, so that test is not run there either (read from its workflow; no other desk test was checked for equivalent coverage). **Implication:** the real desk-to-public path is not exercised by any automated check; it is covered in part by the synthetic cross-run and authenticity tests (`test/publish-crossrun.test.mjs`: X1, X5, X7; `test/bundle-authenticity.test.mjs`: C1, C2, C6, A12), and it is exercised when someone runs the suite with both repositories side by side. Nothing in the Public or Personal editions' collection depends on it today because no desk content is published.
* **Todo: `E5b a related but separate report that shares a distinctive name stays out of the group`** (`research/grouping/test/group2.test.mjs`, marked through `expectedFailure`). It asserts the correct behaviour of the experimental group-2 grouper, which fails today ("group-2 lets a shared distinctive name override event separation", recorded in `research/grouping/RECORD.md`). **Implication:** group-2 has a known limitation that is recorded, not fixed; it is frozen, lives under `research/` and cannot reach production (`test/research-isolation.test.mjs`: P1, P2, P4), and production grouping is SimHash only. The marker fails loudly if the behaviour is ever fixed so the record is updated. This is one reason A6 is not the experimental grouping acceptance.

## Remaining limitations and deferred work

* **The public launch gate is not met** (effective: 2 independent organisations display-eligible, 1 active, against 5 and 5). That needs permissions and active feeds, not engineering. A6 does not and cannot change it.
* **Global Voices stays on hold** (fetch and excerpt). Whether the author credit applies to a headline-and-link service, and whether an excerpt may be used at all, are Dream's decisions. Completing credit rendering enabled no live collection and released nothing.
* **NASA text rights are pending**; imagery is untouched. **GOV.UK** has no resolved organisation route, so the item policy excludes every item; the Search API route recorded in the alternative-routes document remains the preferred future candidate and has not been tried.
* **Canonical URLs.** A demonstration build declares none and is `noindex` everywhere, because there is no domain. The canonical, sitemap and indexing policy for a real deployment is undecided and is part of the deployment approval, which also needs a genuine monitored contact address (none is recorded).
* **Build-time budget headroom is thin.** The cumulative check against the pinned M1 reference reads +9.2% p50 and +8.7% p95 against a +10% budget, above the +7% warning line. It passes, and the budget was not raised. The next change touching `site/`, `src/` or `fixtures/site/` should be measured against the reference, and one that adds build time should be offset by a saving, or the budget reviewed by Dream before it is spent. Part of the growth is the credit markup and byline handling this work added to every story page.
* **The per-pull-request build comparison can fail on one slow runner sample** (five pairs, p95 is the maximum). One failure on this branch is plausibly that, but this was not proven. A sturdier decision rule (median, or more pairs) is a possible reviewed change to the check; it is not made here.
* **All measurements are synthetic.** Real feed shapes, real byline distributions, real network time and the live-layer build and deploy time are not measured. The live job exists in `benchmark.yml` but only runs from `main` on a manual dispatch, and it has not run.
* **Browser checks are automated and use Chrome only.** They test tab order, visible focus, target size, contrast (through axe), overflow and escaping on fictional content. They are not a screen-reader or switch-device test, they do not exercise right-to-left or non-Latin bylines, and a person has not reviewed the screenshots at every width.
* **A5 is internal and low-recall by design**; it is not run by anything, its figures are never shown, and its accuracy has not been evaluated on real data.
* **Experimental grouping** (group-2, group-3 and the evaluation work) is outside A6 and unchanged.

## Provenance

* Base: `main` at `077426ca7513b56b06525dc7bb1bbc8254a7c2d5` (the squash merge of A5, PR #40), after `809e66b5b87b3b88b06c5ed809d2ed8d15c5e8dc` (attribution, PR #39) and `90a1b10f4f7c396cb5270f0fc3912687efad1ef7` (GOV.UK inspection, PR #38).
* Audited head: `5a9ac4dca53e805fad141a725d74f34284d34041`, tree `dde410b310e06ad9a156b9bf4671e3c8ef7f9c35`, branch `m2/a6-integration-audit`, pull request #41 (draft, not merged). Every CI figure above is from that commit. The only later change on the branch is this document and the BENCHMARKS ledger entry; the final head and its green CI are stated in the pull request.
* The built site's own record of the exact source (commit, tree, pull request commits, manifest of every `dist` file) is `source-tree` in artifact `site-preview-46807930404`, written by `scripts/record-provenance.mjs` and checked by `test/demonstration.test.mjs` D19.
* **Confirmation.** No real collection, deployment or publisher contact occurred. No feed or API was fetched or probed; no inspection or verification was repeated; the Global Voices hold and the NASA text exclusion are unchanged; no permission was upgraded; no mailbox, account, domain, Cloudflare project or credential was created; nobody was contacted, including the Ministry of Defence; nothing paid or new was added to the runtime (`check:forbidden`: 0 findings); no history was rewritten. The only manual workflow run was the repository's own pinned-reference build on fictional data.
