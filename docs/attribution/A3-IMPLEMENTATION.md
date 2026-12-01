# A3 implementation notes (2 December 2026)

Implements the approved design in `A3-CORRECTIONS-PROPOSAL.md`. **Open for review; not merged.** Fictional fixtures and tests only. Real-source headline history and correction labels stay **disabled**: no source has the `headline-history` right and no source has a signal mapping.

## What changed

| Area | Change | Where |
|---|---|---|
| Current headline | A stored item listed again by the same source takes the feed's exact wording, under the headline right alone. Copies of one item that disagree change nothing, so copy order never decides. Grouping is untouched: `sh` and the group id stay. | `collect.mjs` (`refresh`), `revisions.mjs` (`applyTitle`) |
| History right | `headline-history`: optional in the register schema, **not** in `RIGHTS`, so readiness, coverage and the launch gate never count it. Effective only where headline and fetch are effective: the lesser of the source and every applicable profile, and a profile that does not name it grants none. | `item-policy.mjs` (`effectiveHistory`), `register.mjs` |
| Retained titles | At most five per item: current, first recorded, and up to three others (the most recent). The first is never repeated and the current title is never listed as earlier. `n` caps at 99. A change that vanishes under normalisation (case, spacing, Unicode form, punctuation spacing) updates the current headline silently and is not a revision. | `revisions.mjs` |
| Times | `stated` (publisher time) is kept only if after publication and not in the future; `ts` / `seen` are Observable run times. They are separate fields, separate labels. | `normalise.mjs`, `feed.mjs`, `revisions.mjs` |
| Correction signals | A reviewed mapping (`config/correction-signals.json`, **empty**) of an exact category value to `correction` or `retraction`, with evidence and an optional expiry. A signal follows the latest listing; an unlisted item keeps its last record; a withdrawn, expired, re-versioned or unevidenced mapping drops it at the next sweep. Wording, a changed headline, a missing item and an unavailable article never produce one. | `revisions.mjs`, `item-policy.mjs` |
| Withdrawal | Previous titles need the history right; the stated time and the signal need the headline right. Applied at sweep, at the snapshot (stored state is not trusted to have been swept), and never by the M0 renderer, which prints only the current headline. | `narrowRecord`, `snapshot.mjs`, `render.mjs` |
| Budget | Previous titles go first, oldest published first, if the 25 MB state limit would be exceeded; current data never goes and the limit is not raised. | `enforceHistoryBudget` |
| Site | Story page comparison table: "Publisher time", "Seen by Observable", an "Earlier headline" disclosure (excluded from search), and the correction label with a link to the original. All wording is in `wording.mjs` and carried in the snapshot. | `HeadlineNotes.astro`, `[id].astro`, `site.css` |
| Checks | `check-dist` fails any Observable copy that says corrected, retracted or amended outside the two fixed templates, any label with other wording, a disclosure not excluded from search, and the history canary anywhere in the site or index. `validateSnapshot` rejects previous titles without the right, more than four, duplicates, the current title, and malformed times or signals. | `check-dist.mjs`, `validate.mjs` |

## Preview fixtures

`fixtures/site/world.mjs` records the fictional feeds at seven moments nine minutes apart (`feedItemsAt`); `scripts/build-site-data.mjs` runs the real collector over them. Example Wire and Demo Dispatch have the fictional history right; Trial Tribune and Specimen Times do not, so their earlier wording carries the canary `[NH-XQ]` (two-letter parts, so the grouping tokeniser ignores it and grouping is identical) and must appear nowhere. Group membership, ids and the first-run counts are identical to before. A fictional mapping marks one Trial Tribune item as the publisher's own correction.

## Existing tests changed, and why

* `KNOWN DEFECT D-ATTR-3` pin: it was written to fail when the defect was fixed; replaced by an ordinary test (`A3 (was D-ATTR-3, fixed)`), and `KNOWN-DEFECTS.md` marks it fixed.
* `G3`: `integrity.revisionsShown` is 2 where it was 0, because the current headline now follows the publisher. Only that recorded field changed in `docs/grouping/baseline.json`; metrics, corpus, determinism, stability, thresholds and group-2 are untouched.
* Research `H1`: compares everything except `revisionsShown` (the research loop does not model display).
* **No A4 test changed.**

## Limits

* If the history right is granted after an item was first stored, "first recorded" is the title held when recording began, not necessarily the first the publisher used. The label says "First recorded by Observable".
* Titles are compared after normalisation only; a meaning-preserving rewrite is a revision, a punctuation-only one may be too.
* Observed times are run times: a publisher may have changed a headline earlier.
* Only a category value can be mapped. A publisher that marks corrections some other way needs a reviewed extension.
* Earlier headlines appear on story pages only, not in feeds, the briefing or search.
