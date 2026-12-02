# A3 implementation notes (2 December 2026)

Implements the approved design in `A3-CORRECTIONS-PROPOSAL.md`. **Open for review; not merged.** Fictional fixtures and tests only. Real-source headline history and correction labels stay **disabled**: no source has the `headline-history` right and no source has a signal mapping.

## What changed

| Area | Change | Where |
|---|---|---|
| Current headline | A stored item listed again by the same source takes the feed's exact wording, under the headline right alone. Copies of one item that disagree change nothing, so copy order never decides. Grouping is untouched: `sh` and the group id stay. | `collect.mjs` (`refresh`), `revisions.mjs` (`applyTitle`) |
| History right | `headline-history`: optional in the register schema, **not** in `RIGHTS`, so readiness, coverage and the launch gate never count it. Effective only where headline and fetch are effective: the lesser of the source and every applicable profile, and a profile that does not name it grants none. | `item-policy.mjs` (`effectiveHistory`), `register.mjs` |
| Retained titles | At most five per item: current, first recorded, and up to three others (the most recent). The first is never repeated and the current title is never listed as earlier. `n` caps at 99. A change that vanishes under normalisation (case, spacing, Unicode form, punctuation spacing) updates the current headline silently and is not a revision. | `revisions.mjs` |
| Times | `stated` (publisher time) and `ts` / `seen` (Observable run times) are separate fields with separate labels, and every one of them is checked by ONE rule (see "Timestamps" below) in the collector, the sweep, the snapshot and the validator. | `revisions.mjs`, `normalise.mjs`, `feed.mjs`, `item-policy.mjs`, `snapshot.mjs`, `validate.mjs` |
| Correction signals | A reviewed mapping (`config/correction-signals.json`, **empty**) of exact category values to `correction` or `retraction`, for ONE purpose (`display-publisher-mark`), with evidence and an optional expiry. See "Correction-signal states" below. Wording, a changed headline, a missing item and an unavailable article never produce one. | `revisions.mjs`, `collect.mjs`, `item-policy.mjs` |
| Withdrawal | Previous titles need the history right; the stated time needs the headline right; the signal needs the headline AND analyse rights. Applied at sweep, at the snapshot (stored state is not trusted to have been swept), and never by the M0 renderer, which prints only the current headline. | `narrowRecord`, `snapshot.mjs`, `render.mjs` |
| Budget | History is dropped, never current data, to stay within the 18 MiB M2 acceptance target (the 25 MiB hard ceiling is unchanged and only reported). See "State budget and truncation" below. | `enforceHistoryBudget`, `collect.mjs`, `scripts/bench-state-budget.mjs` |
| Site | Story page comparison table: "Publisher time", "Seen by Observable", an "Earlier headline" disclosure (excluded from search), and the correction label with a link to the original. All wording is in `wording.mjs` and carried in the snapshot. | `HeadlineNotes.astro`, `[id].astro`, `site.css` |
| Checks | `check-dist` fails any Observable copy that says corrected, retracted or amended outside the two fixed templates, any label with other wording, a disclosure not excluded from search, and the history canary anywhere in the site or index. `validateSnapshot` rejects previous titles without the right, more than four, duplicates, the current title, and malformed times or signals. | `check-dist.mjs`, `validate.mjs` |

## Preview fixtures

`fixtures/site/world.mjs` records the fictional feeds at seven moments nine minutes apart (`feedItemsAt`); `scripts/build-site-data.mjs` runs the real collector over them. Example Wire and Demo Dispatch have the fictional history right; Trial Tribune and Specimen Times do not, so their earlier wording carries the canary `[NH-XQ]` (two-letter parts, so the grouping tokeniser ignores it and grouping is identical) and must appear nowhere. Group membership, ids and the first-run counts are identical to before. A fictional mapping marks one Trial Tribune item as the publisher's own correction.

## Existing tests changed, and why

* `KNOWN DEFECT D-ATTR-3` pin: it was written to fail when the defect was fixed; replaced by an ordinary test (`A3 (was D-ATTR-3, fixed)`), and `KNOWN-DEFECTS.md` marks it fixed.
* `G3`: `integrity.revisionsShown` is 2 where it was 0, because the current headline now follows the publisher. **`docs/grouping/baseline.json` is kept byte for byte as recorded (SHA-256 `e5a79a35…b980`, pinned by G3).** The one changed expectation is recorded in a separate, provenanced supplement, `docs/grouping/baseline-supplement-a3.json` (what changed, why, which PR, and what it does not change). This is a **display-integrity improvement, not a grouping-accuracy improvement**: the group a revised item belongs to is unchanged. Metrics, corpus, determinism, stability, thresholds, isolation rules, group-2 results and the research acceptance contract are untouched.
* Research `H1` is unchanged from `main` (the baseline it compares with is back to its recorded values).
* **No A4 test changed.**

## Review corrections (2 December 2026)

Dream accepted the implementation and presentation in principle and asked for six focused corrections (A to F). No other design change.

### A. Permission boundary for newly admitted items

* A new item's publisher time (`stated`) is built only where its **effective** headline right is confirmed; its observed time only with the history right (which needs the headline right); a correction signal only where the effective **fetch, headline and analyse** rights are all confirmed. Nothing is built, then discarded: `newRecordExtras` and the signal read take the item's effective rights. `compact()` still refuses the extras without a displayable headline, as a second gate.
* **A correction mapping is not an analysis permission.** The category field it reads is analysis input, so reading it needs the analyse right, and a mapping must declare `purpose: "display-publisher-mark"`. What is stored is the mapping id and version, the kind and the observation time, never a category value, and a mapping never makes `cats` retained. The effective right comes from the item (source narrowed by every applicable profile), so a profile without headline or analyse reads nothing.
* A grouping-only item carries none of these fields, on admission, on refresh, at the sweep, and in a snapshot built straight from retained state (tests `A3-R1` to `A3-R3`, covering new admission, narrowed profiles, withdrawal and retained state).

### B. Timestamps: one rule

`validPublisherTime` and `validObservedTime` in `revisions.mjs` are the only checks, used by the normaliser, the collector, the sweep (`cleanTimes`), the snapshot builder and the validator (`snapshotTimeProblems`):

| Time | Valid when |
|---|---|
| Publisher time: current `stated` and each earlier `stated` | parses, after 1 January 1990, **strictly after** the item's publication time, and **no later than the checking time + 5 minutes** |
| Observed time: `ts` / `seenAt`, each earlier `seen`, the correction's `seen` | parses, **no earlier than the publication time less 1 hour**, and no later than the checking time + 5 minutes |

The 5 minutes (`CLOCK_SKEW_MS`) is the one small allowance for disagreeing clocks, as approved in the proposal ("a few minutes' skew"); it applies only to "not in the future". The 1 hour (`PUBLICATION_LEAD_MS`) is **not a second skew**: it is the tolerance the collector already applies when admitting an item whose publication time is up to an hour ahead (`normalise.mjs` uses the same constant), so such an item can be seen before its stated publication time. "Checking time" is the run time in the collector and sweep and the **build time** in the snapshot and validator. A stored value is never trusted because an earlier run kept it: the sweep removes an invalid time (a correction whose observation time is invalid is removed whole), and the snapshot never shows one from unswept state. An earlier headline whose time is invalid keeps its text and loses only the time.

### C. Correction-signal states

For one item and one source, the feed's copies are in exactly one state (`collect.mjs`, `signalOf`): **barred** (rights not all confirmed: not read), **none**, **signal**, **ambiguous** (a copy matches more than one mapping, e.g. a correction value and a retraction value) or **conflict** (copies of the item disagree). An item **not in a later feed** is none of these: it is not looked at, and its retained mark is neither confirmed nor cleared.

| Case | Effect on a retained mark | Counted as |
|---|---|---|
| Item not in the later feed | unchanged | nothing |
| Listed again, no marker (all copies agree) | removed (the publisher's current listing no longer carries it) | `signalsCleared` |
| Copies disagree | removed; none set | `signalsConflicting`, `signalsSuppressed` |
| One copy matches several mappings | removed; none set | `signalsAmbiguous`, `signalsSuppressed` |
| Same mark again (same kind, mapping and version) | **kept, with its original observation time** | nothing |
| Different kind, mapping or version | replaced, with its **own** new observation time | `signalsSet` |

**Matching is exact.** A mapping value matches a category only if the strings are identical: no case folding, Unicode normalisation, trimming or punctuation rule (the feed parser has already decoded markup, trimmed whitespace, removed duplicates and limited a copy to 8 categories of at most 60 characters). Mapping values must be non-empty, have no leading or trailing space, be at most 60 characters, and belong to **one** mapping of a source. The mapping must also have: the `purpose`; a real evidence date (not a shape-only check, so `2026-13-45` is refused); an `expires` that is a real date not before the evidence; a source that exists in the register (a mapping for an unknown source stops the run). Evidence in the future, an expired mapping (the expiry day itself is valid) and a changed version stop supporting a stored mark, as before. No source has a mapping.

### D. State and performance budgets

* The hard ceiling stays **25 MiB** and is not raised: if the state exceeds it, `stats.stateOverCeiling` says so. The M2 acceptance target is **18 MiB** (`STATE_TARGET_BYTES`, in the same unit as the existing M0 figures, where 1 MB = 2^20 bytes). History is dropped to stay within the target, never current data: previous titles first, oldest published first, then, if that is not enough, observed times of current headlines. `enforceHistoryBudget` is now linear (it adjusts a running total by each record's change) where it was quadratic.
* **Truncation is stated accurately.** A record whose previous titles were dropped keeps `hp`, the number of revisions it had (a number, no text). A later revision then starts a **partial** history: `n` continues, the oldest retained title is **not** called "First recorded by Observable" (`first` is false for every entry, the validator rejects a partial history that claims one), and the page says "{n} headline changes seen. Some earlier headlines, including the first Observable recorded, were not kept." `hp` is dropped with the history right.
* **Measured** with `scripts/bench-state-budget.mjs` (also the `state-budget` job in the benchmark workflow): the M0 synthetic corpus at full volume (80 feeds, 2,000 items a day, 14-day retention, 28,000 retained items), history right on every displayable source. Local run, Node 22, MiB:

| Scenario | State | Result |
|---|---|---|
| A. Baseline (no history right; publisher times are kept under the headline right) | 14.17 | reference |
| B. History on; publisher and observed time on every retained item; no revisions | 14.93 | under 18 |
| C. Credible stress: 6 runs in which every item still listed in a feed (3,600 items) changes headline every run, so 3,624 items carry the maximum five titles | 17.28 | under 18, **no pruning needed** |
| D. Hostile upper bound: all 25,062 displayable retained items given a maximal history (99 revisions, five titles, all times) directly in state | 31.93 before, 18,874,309 bytes (18.00) after one run | under 18 after dropping previous titles from 18,513 items; no current headline, link, group or publisher time lost; over neither the target nor the ceiling afterwards |

  The script fails if B, C or D exceeds the target, if D did not exceed the hard ceiling first (so that it proves something), or if history pruning removes a current item (items that age past retention are counted separately). Collection compute, comparison counts, website build, page and accessibility budgets are unchanged and no budget was raised.

### E. Corrections wording

The story page said that a publisher's correction "appears at the next update", and the corrections page said the corrected version "appears here at the next update". Neither can be promised. Both are replaced. A story page now says Observable has made no correction of its own to the page, and that **Observable displays publisher-marked corrections where supported by the source's recorded information; a headline change alone does not establish that a correction has been made**. The corrections page separates **a publisher's correction** (a mark the publisher itself made, shown only from a reviewed mapping) from **an Observable correction** (a correction of our own work, listed on the page it affects). The site check refuses the old promise anywhere in Observable's own copy and requires the statement on every story page.

### F. Regression history

D-ATTR-3 stays fixed. The `revisionsShown` change is recorded as above. The historical grouping baseline file and its provenance are preserved unchanged; grouping metrics, thresholds, corpus and isolation rules are untouched.

## Limits

* If the history right is granted after an item was first stored, "first recorded" is the title held when recording began, not necessarily the first the publisher used. The label says "First recorded by Observable". If history was dropped for the budget, no title is called the first recorded (section D).
* A mapping that reads the category field needs the analyse right as well as the headline right (section A). A source with a headline right but no analyse right shows no publisher correction mark until that is reviewed.
* Absence from a feed implies nothing, and a later listing without the marker removes Observable's display of it; neither is evidence that a correction was or was not made.
* Titles are compared after normalisation only; a meaning-preserving rewrite is a revision, a punctuation-only one may be too.
* Observed times are run times: a publisher may have changed a headline earlier.
* Only a category value can be mapped. A publisher that marks corrections some other way needs a reviewed extension.
* Earlier headlines appear on story pages only, not in feeds, the briefing or search.
