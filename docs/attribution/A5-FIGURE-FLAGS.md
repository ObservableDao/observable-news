# A5: internal flags for figures that appear to differ (2 December 2026)

**Status: implementation for review. Not merged.** Nothing here is public, shown to readers, written into a snapshot or `dist`, indexed, or printed to a CI log. It is an **editorial-assistance prompt, not a fact-check**: it never says which figure is right, never says any report is wrong, and never generates a summary or a "reports differ" statement.

## Where it lives

`internal/figures/` (`figures.mjs`, `cli.mjs`), outside `src/`, `scripts/`, `site/`, `.github/` and every other path the public build reads. It imports one production module, read-only (the item-permission decision). `test/figure-flags.test.mjs` fails if any production path, workflow, fixture or npm script names it or its vocabulary (`FIG-12`), if it imports anything else (`FIG-13`), and shows that a snapshot is byte-identical before and after running it and carries no flag (`FIG-14`).

The command line is for local use and is run by no workflow. Standard output carries **counts only**. It writes only under the git-ignored `internal-out/` (or outside the repository) and refuses `site/`, `src/`, `docs/`, `dist/` and `config/` (`FIG-15`).

## What it compares

Reports are compared only if **all** of these hold, and otherwise it abstains and counts why:

| Test | Abstention reason |
|---|---|
| Both items are in the same stored group, from different sources | `same-source` (two reports from one publisher are revision history, A3's concern) |
| Published within three hours of each other | `reports-far-apart-update-possible` (a later report may be an update) |
| Each gives exactly one figure of the kind | `more-than-one-figure-of-the-kind` |
| Same unit kind: percent, percentage points, one currency, one counted noun | `different-unit` |
| Same role: a level ("rose to 3.2%") or a change ("rose by 0.3%") | `different-role` |
| Neither is a claim, forecast, target, estimate or allegation | `claim-or-forecast` (different claims, not conflicts) |
| Same period markers (month, year, quarter, "today", ...) on both sides | `different-period`, `period-unstated-on-one-side` |
| The sentences share at least two content words and half their vocabulary | `different-description` |
| No contrasting qualifier on one side only (men/women, England/Wales, gross/net, ...) | `contrasting-qualifier` |
| The two figures' **intervals do not overlap** | `consistent-or-overlapping` |

Different numbers alone prove nothing. Each figure becomes an interval: an exact figure is its written value (a rounded one covers its rounding, half-open, so 3.2 and 3.3 are different published values); "about" widens by 10%; "more than" and "less than" are open-ended; a range is its two ends. Dates, times, years, ordinals, identifiers, bare numbers and durations are never figures.

## What it reads, and what it keeps

* Only items whose **effective** analyse and fetch rights are confirmed (the same decision the snapshot makes: source rights narrowed by any item profile), and only the text Observable already retains for them: the headline and, where the excerpt right holds, the excerpt. The register passed in is the effective one (a documentary hold already applied), so a right the pipeline does not act on is not read here either. Nothing new is retained and no summary is processed.
* The output holds **no publisher text**: item ids, source ids, normalised interval bounds, a unit kind, a role and reason codes. A fixed note says it does not say which figure is right. `FIG-10` checks that none of the words of the compared headlines appear in it.
* Grouping, thresholds and the state are never touched (`FIG-11`, `FIG-13`).

## Limitations (stated, not hidden)

* It is rule-based and **recall is low by design**: it will miss real differences (a different wording, a period expressed in words it does not know, a figure in words such as "three hundred", a figure only in the excerpt of a source without the excerpt right). A miss is not evidence that figures agree.
* Overlapping descriptions are judged by shared words; a flag can still concern two measures that merely read alike. That is why it is a prompt to look.
* Contrast words and period markers are a short fixed list in English. Currencies other than pounds, dollars and euros, non-decimal formats and non-English text are not read.
* "Earlier" and "later" are judged by publication time of the two reports (three hours), not by what each report says about timing.
* The three-hour gap, the 0.5 vocabulary overlap and the 10% approximation are conservative defaults chosen by judgement, not tuned on any real data. No real evaluation data was collected.

## Not done

No change to grouping or thresholds; no public output; no external model, paid API, new repository, service or credential; no A6.
