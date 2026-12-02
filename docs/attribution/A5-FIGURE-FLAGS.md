# A5: internal flags for figures that appear to differ (2 December 2026)

**Status: implementation for review. Not merged.** Nothing here is public, shown to readers, written into a snapshot or `dist`, indexed, or printed to a CI log. It is an **editorial-assistance prompt, not a fact-check**: it never says which figure is right, never says any report is wrong, and never generates a summary or a "reports differ" statement.

## Where it lives

`internal/figures/` (`figures.mjs`, `permissions.mjs`, `output.mjs`, `cli.mjs`), outside `src/`, `scripts/`, `site/`, `.github/` and every other path the public build reads. It imports one production module, read-only (the item-permission decision). `test/figure-flags.test.mjs` fails if any production path, workflow, fixture or npm script names it or its vocabulary (`FIG-12`), if it imports anything else (`FIG-13`), and shows that a snapshot is byte-identical before and after running it and carries no flag (`FIG-14`).

The command line is for local use, is opt-in, and is run by no workflow. Standard output and error carry **counts and reason codes only**.

### Fail-closed permissions

It reads under the **effective** permissions the live pipeline applies: the register with the documentary holds applied (`applyHolds(…, productionHolds())`) and the item-level policy. If any of them is missing, invalid, or cannot be applied (a hold naming a source the register lacks, an item policy naming an unknown source, an unreadable or invalid register) it **stops with a reason code before the state file is opened**. There is no fallback to the recorded register and no "no holds in this checkout" path (the earlier version swallowed any error there; that is removed). `A5-FIX-1` and `A5-FIX-2` test each case.

### Output isolation

The report holds **numerical metadata derived from source text** (item ids, normalised numbers, unit kinds, reason codes), so it is internal working material:

* It is written **only** under the repository's git-ignored `internal-out/`: not elsewhere in the repository, not outside it. The destination is checked as it is on disk, not as a string: the resolved path must be inside the real `internal-out/`; a symbolic link or junction anywhere on the path, a `..` that leaves it, a name that is not a plain `.json` file, a destination that is a directory or has other hard links, and a path git does not report as ignored (or where git cannot be asked) are all refused (`A5-FIX-4` to `A5-FIX-6`). Nothing is created by a refused run.
* It is never written to the public build, a snapshot, the search index, a public CI artifact or a log; no workflow names it (`A5-FIX-12`, `FIG-12`).
* **Retention.** An earlier report at the destination is removed *before* anything is read, so a run that stops leaves no stale report; a report is written to a temporary file and renamed, so a partial one is never left. Each report carries `generatedAt` and `staleAfter` (24 hours): permissions, holds and groups change, so a stale report is not used, and it should be **withdrawn** (`--withdraw` removes it) once the editorial review it was made for is done. If a right is narrowed or a hold added, regenerate or withdraw; do not reuse an old report (`A5-FIX-7`).

## What it compares

Reports are compared only if **all** of these hold, and otherwise it abstains and counts why:

| Test | Abstention reason |
|---|---|
| Both items are in the same stored group, from different sources | `same-source` (two reports from one publisher are revision history, A3's concern), `same-publisher` (two feeds of one ownership group are one voice) |
| Published within three hours of each other, and neither record marks a later revision or correction | `reports-far-apart-update-possible`, `revised-after-publication` (a later report may be an update) |
| Each gives exactly one figure of the kind | `more-than-one-figure-of-the-kind` |
| Neither figure is unreliable: not signed (`-3%`, `+0.4`, `£-5m`), not in brackets (`(£5m)`, an accounting loss), not a bare `$` or "dollars" (US, Australian, Canadian and other dollars share the sign) | `unreliable-figure:signed`, `unreliable-figure:bracketed`, `unreliable-figure:ambiguous-currency` |
| Same unit kind: percent, percentage points, one currency, one counted noun | `different-unit` |
| Same role: a level ("rose to 3.2%") or a change ("rose by 0.3%") | `different-role` |
| Neither is a claim, forecast, target, estimate or allegation | `claim-or-forecast` (different claims, not conflicts) |
| Same period markers (month, year, quarter, "today", ...) on both sides | `different-period`, `period-unstated-on-one-side` |
| The sentences share at least two content words and half their vocabulary | `different-description` |
| No contrasting qualifier on one side only (men/women, England/Wales, gross/net, ...) | `contrasting-qualifier` |
| The two figures' **intervals do not overlap** | `consistent-or-overlapping` |

Different numbers alone prove nothing. Each figure becomes an interval: an exact figure is its written value (a rounded one covers its rounding, half-open, so 3.2 and 3.3 are different published values); "about" widens by 10%; "more than" and "less than" are open-ended; a range is its two ends. Dates, times, years, ordinals, identifiers, bare numbers and durations are never figures. An unreliable figure (signed, bracketed, ambiguous currency) is **kept as a candidate** so it still counts, which means it cannot leave a second figure standing alone as "the" figure of its kind; it is never compared. "US$", "USD" and "US dollars" are the US dollar; "A$", "C$", "NZ$" and "HK$" are theirs.

In the report an open-ended interval is written with `null` and an explicit flag (`"high": null, "highUnbounded": true`), never `Infinity`, which JSON would turn into `null` silently; a non-finite number anywhere in a report stops the write (`A5-FIX-11`).

## What it reads, and what it keeps

* Only items whose **effective** fetch, analyse, group and headline rights are all confirmed (the same decision the snapshot makes: source rights narrowed by any item profile). Comparing one report's text with another's is analysis *and* grouping of it, so an item whose grouping has been withdrawn is not read even if the stored state still names a group (the snapshot likewise stands it alone). Only the text Observable already retains for them is read: the headline and, where the excerpt right holds, the excerpt. An item whose publication time is not a real instant after 1990, or is ahead of the clock beyond the collector's five-minute skew, is not read (`invalid-timestamp`, `future-timestamp`). Reasons an item was not read are counted by code in `notReadBy`. The register passed in is the effective one (a documentary hold already applied), so a right the pipeline does not act on is not read here either. Nothing new is retained and no summary is processed.
* The output holds **no publisher text**: item ids, source ids, normalised interval bounds, a unit kind, a role and reason codes. A fixed note says it does not say which figure is right. `FIG-10` checks that none of the words of the compared headlines appear in it.
* Grouping, thresholds and the state are never touched (`FIG-11`, `FIG-13`).

## Limitations (stated, not hidden)

* It is rule-based and **recall is low by design**: it will miss real differences (a different wording, a period expressed in words it does not know, a figure in words such as "three hundred", a figure only in the excerpt of a source without the excerpt right). A miss is not evidence that figures agree.
* Overlapping descriptions are judged by shared words; a flag can still concern two measures that merely read alike. That is why it is a prompt to look.
* Contrast words and period markers are a short fixed list in English. Currencies other than pounds, dollars (when stated) and euros, non-decimal formats and non-English text are not read.
* "Earlier" and "later" are judged by publication time of the two reports (three hours), not by what each report says about timing.
* The three-hour gap, the 0.5 vocabulary overlap and the 10% approximation are conservative defaults chosen by judgement, not tuned on any real data. No real evaluation data was collected.

## Not done

No change to grouping or thresholds; no public output; no external model, paid API, new repository, service or credential; no A6.
