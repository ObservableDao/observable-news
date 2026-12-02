# A6: cumulative integration audit (2 December 2026)

**Status: for review. Not merged.** One scoped change: it adds an audit, a cumulative benchmark and tests; it changes no right, no hold, no source, no grouping rule and no threshold. Fictional material only throughout.

**Not the public launch gate.** Passing A6 says the pieces built so far fit together and stay inside their limits. It does not satisfy the public launch gate (five independent organisations with confirmed rights and active feeds) and it is not the acceptance of the experimental grouping work. **No real collection, deployment or publisher contact occurred** in producing it: no feed was fetched, no API probed, no mailbox, account, domain or Cloudflare project created, and the only network use was GitHub Actions running this repository's own workflows on fictional data.

Source tree: see "Provenance" at the end. Results below are from the commit named there.

## Acceptance matrix

Each row names the requirement, the test or artifact that checks it, and the result. Test ids are checked against the test files by `A6-8`, so this table cannot cite a test that does not exist. "Result" is pass unless a row says otherwise; figures are in the sections that follow.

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
| Zero axe violations (WCAG 2.0, 2.1, 2.2 A and AA, which includes contrast and target size) on every page at three widths in both themes | `site/scripts/browser-checks.mjs` (CI `site` workflow, `build` job) | see results |
| Keyboard: the skip link is the first tab stop and works, every tab stop is visible and shows a focus indicator, nothing traps focus | `site/scripts/browser-checks.mjs` ("Keyboard" checks) | see results |
| Buttons, inputs and selects are at least 24 by 24 CSS pixels on a phone | `site/scripts/browser-checks.mjs` ("Target size") | see results |
| No sideways scrolling at any width | `site/scripts/browser-checks.mjs` | see results |
| Every internal link and asset resolves; external links carry `rel="noopener"`; every internal link is a clean trailing-slash path | `site/scripts/check-dist.mjs`; `site/scripts/browser-checks.mjs` ("Canonical URLs") | see results |
| Canonical URLs: none is declared on a demonstration build (there is no domain), every page is `noindex`, there is no sitemap | `test/demonstration.test.mjs`: D3; `site/scripts/browser-checks.mjs` ("Canonical URLs") | see results |
| Search controls: labelled input, submit button, status region, empty and no-result states | `site/scripts/browser-checks.mjs` ("Search controls") | see results |
| Content-Security-Policy: no inline script or style, no violation, no console error on any page | `site/scripts/check-dist.mjs`; `site/scripts/browser-checks.mjs` | see results |
| Escaping and input validation: a hostile or very long query is shown as text and runs nothing | `site/scripts/browser-checks.mjs` ("Escaping and input validation"); `test/credit-rendering.test.mjs`: CR-5, CR-7 | see results |
| Demonstration provenance: banner, status wording, footer links; no real publisher outside the methodology pages; the artifact records the exact source commit and tree | `test/demonstration.test.mjs`: D1, D2, D8, D9, D10, D19 | pass |
| Contact, removal and correction pages say what they do: no address and no deadline until approved; silence is not permission | `test/demonstration.test.mjs`: D4, D5, D6, D7, D15 | pass |
| Pages work without JavaScript | `site/scripts/browser-checks.mjs` | see results |

### Performance (no paid service, no new runtime dependency)

| Requirement | Test or artifact | Result |
|---|---|---|
| Collection compute p95 at most 1.5 s at full volume with attribution metadata | `scripts/bench-integration.mjs` (CI `benchmark` workflow, `integration` job) | see results |
| SimHash comparisons per new item p95 at most 200 | `scripts/bench-integration.mjs` | see results |
| State at most 18 MiB target and 25 MiB hard ceiling | `scripts/bench-integration.mjs`; `scripts/bench-state-budget.mjs` | see results |
| Compressed page at most 80 kB | `site/scripts/check-dist.mjs` | see results |
| Build time within +10% of the base branch, warning above 7% | `site/scripts/bench-compare.mjs` (CI `site` workflow, `compare` job) | see results |
| Cumulative build time within +10% of the pinned M1 reference | `site/scripts/bench-compare.mjs` (CI `site` workflow run with `reference`) | see results |
| Units are reconciled and no threshold is relaxed | `test/a6-integration.test.mjs`: A6-5 | pass |

## Units

The state limits are binary: **MiB** (1 MiB = 1,048,576 bytes), so the 18 MiB target is 18,874,368 bytes and the 25 MiB ceiling is 26,214,400 bytes, exactly as `STATE_TARGET_BYTES` and `STATE_BYTE_LIMIT` define them. Older text in `docs/BENCHMARKS.md` says "MB" for the same 25 limit; it meant MiB (the harness divides by 2^20). The page budget is **decimal kB**: 80 kB is 80,000 bytes (`MAX_HTML_GZ`), the smaller of the two possible readings (80 KiB is 81,920 bytes), so it is not relaxed. `scripts/bench-integration.mjs` checks the state against the MiB target and also against 18,000,000 bytes, the stricter decimal reading of "18 MB", and reports both. No byte threshold was changed.

## What the cumulative benchmark measures

Eighty synthetic sources, 2,000 items a day, 14-day retention, **an attribution block requiring the item's author on every source**, headline history on every source that shows headlines, and a byline on the feed items (80 per cent a name, 10 per cent none, 10 per cent an address only, which is discarded). It warms 14 days (28,000 retained items), then replays 20 steady-state collections of the newest items with half the feeds unchanged (304). Comparisons per new item are read from the grouper's own counter around every `add`, both during the steady-state runs and over the whole 14-day warm-up (28,000 items), so the sample is not only the few dozen items of a quiet 15-minute run.

## Results

RESULTS-PLACEHOLDER

## Readiness, recorded and effective

READINESS-PLACEHOLDER

## Remaining limitations and deferred work

LIMITS-PLACEHOLDER

## Provenance

PROVENANCE-PLACEHOLDER
