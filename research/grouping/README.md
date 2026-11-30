# Research: story grouping (group-2)

**Status: research record. Not used by production, and not a candidate for it.**
Production grouping is SimHash (`src/ingest/group.mjs`). group-2 failed its
held-out acceptance criteria on 30 November 2026 and was never merged
(PR #12, closed unmerged; its branch `m2/group-2` is kept as it was).

This folder keeps the work available for future research without putting any of
it on the production path:

| Path | What it is |
| --- | --- |
| `RECORD.md` | The reproducible record: exact commit, configuration, dataset version, acceptance criteria and results, failure analysis, and the corrected reading of the summary-matching result. **Start here.** |
| `results/group-2.json` | The recorded results, byte-identical to PR #12's `docs/grouping/group-2.json` (SHA-256 pinned by test R1). Never edit. |
| `src/group2.mjs`, `src/lexicon.mjs` | The group-2 engine and its vocabulary, unchanged apart from a status header and one import path. |
| `src/harness.mjs` | An experimental copy of the collection loop that runs either grouper. It reuses production's parser, normaliser, rights and SimHash; production reuses nothing from here. |
| `src/summary-scope.mjs` | **Proposal**: letting grouping read feed summaries where the register explicitly says so (`textScope`, the summary gate). Not implemented in production; production's register schema rejects the fields. |
| `src/fixtures.mjs` | Overlay on the merged synthetic corpus (`grouping-corpus-1`): per-report text availability and synthetic summary evidence. Changes no merged file. |
| `scripts/bench.mjs` | The benchmark that produced the recorded results. |
| `scripts/tune.mjs` | The development-only tuning tool. **The held-out half is spent: do not tune with it again.** |
| `test/` | `group2` unit tests (E1-E10), result reproduction (R1-R4), harness conformance (H1-H2), and the expected-failure helper (X1-X3). |

## How production stays clean

- No file outside `research/` imports anything from it. The only mention outside
  is the test command in `package.json` and `.github/workflows/ci.yml`.
- `collect()` has no grouping option, no injected grouper and no environment
  switch. Passing `grouping: 'group-2'` or setting `OBS_GROUPING` does nothing.
  `test/research-isolation.test.mjs` (P1-P5) checks all of this in the
  production test suite.
- The experimental loop in `src/harness.mjs` is proved faithful to production by
  test H1: run with SimHash it reproduces production's recorded baseline,
  including the number of comparisons.

## Running it

```
npm run test:research                       # the research suite (also part of npm test and CI)
node research/grouping/scripts/bench.mjs    # print both scopes; add --write only to regenerate a NEW version's results
node research/grouping/scripts/tune.mjs     # development-half numbers only (see warning above)
```

## Rules for anyone building on this

1. Do not edit `results/group-2.json`, the corpus, or the recorded parameters to
   improve a number. A changed grouper is a new version, scored once on a new
   held-out set.
2. Do not use the `grouping-corpus-1` held-out half to tune: its failures have
   been seen. A new, independently labelled evaluation set comes first
   (`docs/evaluation/`).
3. Nothing here reaches production without a separate, approved PR that meets
   the acceptance criteria on an independent set.
