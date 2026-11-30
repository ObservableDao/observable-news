# group-2 evaluation record

Reproducible record of the M2 PR 2 story-grouping experiment. Nothing in this
file changes a recorded result. Where an earlier statement was wrong, it is
corrected under **Corrections**, not silently rewritten.

## Outcome

group-2 **failed its held-out acceptance criteria** and was not adopted.
Production remains on SimHash (`simhash-1`).

## Reproducibility record

| Item | Value |
| --- | --- |
| Pull request | #12 `M2 PR 2: group-2 story grouping`, **closed unmerged** |
| Branch | `m2/group-2`, preserved unchanged |
| Exact commit | `65462c06fa243265a9b985ae107eef16540455a0` |
| Base | `main` at `71f22b2` (merge of PR #11, the grouping benchmark) |
| Dataset | `grouping-corpus-1`, synthetic: 353 reports, 144 events, 29 look-alike families, 16 publishers owned by 13 organisations. Split by event or family (never by article) |
| Development half | 213 reports in 86 events |
| Held-out half | 140 reports in 58 events (35 events with 2+ owners eligible for a story page) |
| Parameters | `windowHours` 72, `seedExtraHours` 24, `queryTerms` 8, `maxPosting` 400, `summaryWeight` 0.5, `strong` 0.4, `support` 0.2, `supportShare` 0.5, `centroid` 0.2, `anchorBonus` 0.2, `numberBonus` 0.1, `decayPerDay` 0.05, `longGapHours` 36, `minShared` 2, `placeWeight` 0.5 (frozen on 30 Nov 2026 before the held-out half was scored) |
| Scopes | `headline-only` (every source reads headlines only, as every real source does today) and `evidenced` (summaries read where the synthetic register evidence permits) |
| Scenarios | incremental with a JSON restart every run (scored), in-memory, one-shot, three shuffled orders, replay |
| Runtime | Node 22 |
| Recorded results | `results/group-2.json`, SHA-256 `dabe1bab8270f962387de1b944b887ab6980b7a2c114b8b9aebdae108fd577a5` |
| Reproduce | `npm run test:research` (R2 reproduces both scopes exactly), or `node research/grouping/scripts/bench.mjs` |

**Protocol followed.** Tuning used the development half only (four grid rounds
and three rule changes; the tuning tool never prints held-out numbers). The
parameters were frozen, then the held-out half was scored once. The failures
below were analysed after scoring and were not used to change anything.

**Differences between commit 65462c0 and this package.** The algorithm,
parameters and results are the same. What moved: the engine and vocabulary into
`src/`; the collection integration from production `collect()` into the
separate `src/harness.mjs`; the summary-permission schema into
`src/summary-scope.mjs` as a proposal; the corpus's text-availability label and
the synthetic summary evidence into `src/fixtures.mjs`; `recallHeavyByText`
into `scripts/bench.mjs`. The harness recounts group summaries from retained
reports, as production now does (PR #13); results are unaffected because the
six-day benchmark never prunes.

## Acceptance criteria and results (held-out half)

The targets were set before the run. Development results are in parentheses.

| Measure | Target | headline-only | evidenced |
| --- | --- | --- | --- |
| Pairwise precision | 98% or more | **86.4%** (100%) | **87.2%** (100%) |
| B-cubed precision | 97% or more | 97.3% (100%) | 98.0% (100%) |
| Hard-negative pairs merged | 0 | **6 of 135** (0 of 305) | **5 of 135** (0 of 305) |
| Pairwise recall | 70% or more | **17.9%** (25.1%) | **16.0%** (19.5%) |
| Eligible story pages found (pure) | 85% or more | **18 of 35, 51.4%** (57.8%) | **17 of 35, 48.6%** (55.6%) |
| Heavily reworded recall, headline-only publishers | 50% (diagnostic) | 0 of 7 (dev 2 of 14) | 0 of 7 (dev 2 of 14) |
| Heavily reworded recall, summary-permitted publishers | 50% (diagnostic) | 0 of 8 (dev 3 of 17) | 0 of 8 (dev 4 of 17) |

SimHash on the same half: precision 100%, zero hard-negative merges, pairwise
recall 1.4%, 2 of 35 story pages. **Every target was missed in both scopes**
except B-cubed precision, which both scopes met (97.3% and 98.0%) while pairwise
precision and the zero hard-negative rule failed.

## Why it failed (analysed after scoring)

Every held-out false merge is one failure: a shared distinctive name overrode
the separation of occurrences.

- **Corvane:** an engine order and an inspection report. "Inspection Order" was read as a contract.
- **Vantor:** a scrubbed launch and the later launch. "puts Tern-2 on course" names no launch.
- **SaxaVord:** a satellite launch and the spaceport's second-pad licence. "launch pad" was read as a launch.

The word-based event-type vetoes fitted the development families' wording and
did not generalise. Unit test E5b records the same weakness on a case outside
the benchmark (see **Known limitation**). Recall is limited by headlines that
share few words: most two-report events never reach the 0.4 pair threshold, and
lowering it on development cost precision quickly.

**Author knowledge.** The corpus, including its held-out half, was written by
the same author as group-2. Generic rules were written to avoid held-out
specifics and the gazetteer was cut back for that reason, but the risk cannot
be removed. It is why an independent validation set is required before any
real-world claim about any grouper.

## What the summary-matching result does and does not show

Held-out half, evidenced (summaries read where permitted) against headline-only:

| | headline-only | evidenced | Difference |
| --- | --- | --- | --- |
| Pairwise precision | 86.4% | 87.2% | +0.8 points |
| B-cubed precision | 97.3% | 98.0% | +0.7 points |
| Hard-negative pairs merged | 6 | 5 | one fewer |
| Pairwise recall | 17.9% | 16.0% | -1.9 points |
| Story pages found | 18 | 17 | one fewer |
| Heavily reworded, summary-permitted publishers | 0 of 8 | 0 of 8 | none |

The development half points the same way on recall (25.1% against 19.5%).

- **Not shown:** that summary matching improves grouping in this implementation. Precision is a little higher (one fewer wrong pair) and recall is a little lower. Both runs fail every target.
- **Not shown either:** that summaries are inherently unhelpful. The comparison is one implementation, with one set of thresholds shared by both modes, where summary words were simply added to the same vectors at weight 0.5. That may well dilute the headline signal; no summary-specific design or thresholds were tried.
- **Why it cannot settle the question:** the summaries are synthetic and were written by the grouper's author; the differences are a single pair or a single story page; the summary-permitted heavily reworded sample is 8 held-out reports; there are no confidence intervals; and the held-out half is now spent.
- **What would settle it:** an independently labelled set containing real summaries from permitted sources, with the summary design and its thresholds fixed in advance and the headline-only and summary comparison stated as a pre-registered test.

## Corrections

- The PR #12 description, the benchmark document and the M2 plan said that "the larger recall gains depend on summary permission from real publishers". That was not supported by these results and is withdrawn. Summary permission is a source-readiness matter (rights and evidence), not a demonstrated accuracy lever.
- PR #12 integrated group-2 into the production `collect()` as an opt-in setting and recorded production-state fields (`gr`, `gs`, `groupRules`). Those are not carried into production; they remain proposals here.
- The PR #12 test E5b asserted that a known false merge **must** occur. It now asserts the correct outcome (the protest report stays separate) as an expected failure that reports as TODO and **fails if it starts to pass**, so a future fix is noticed and no incorrect grouping is required behaviour.

## Other technical findings

- **Determinism:** groups and ids were identical across shuffled source and feed order, in-memory runs and JSON restarts; replay changed nothing. SimHash's ids depend on order.
- **Stability:** no stored group id ever changed.
- **Incremental against rebuild:** a one-shot rebuild differs on two reports (Chile death-toll reports, one headline later revised). Assignments are never revisited, so live story URLs do not move.
- **Migration from SimHash state** kept every existing assignment and continued ids (E8).
- **Performance at full design volume** (M0 collection benchmark, 80 feeds, 2,000 items a day, 5 runs, 2 CPU cores, 14-day retention), measured at PR #12 on 30 Nov 2026; hardware-dependent, so not re-checked by a test:

| | SimHash | group-2 | Limit |
| --- | --- | --- | --- |
| Steady-state collection, p95 | 0.43 s | 0.71 s | 3 minutes |
| Cold start (2,150 new reports), p95 | 0.45 s | 9.0 s | 3 minutes |
| State at 14 days | 14.13 MB | 14.33 MB | 25 MB (18 MB target) |
| Comparisons building 30 days of state | 156,000 | 3.67 million (about 61 per report) | 200 per report |
| Peak memory | 696 MB | 999 MB | |

- **Unlabelled scale fixture:** group-2 joined 1,272 of 59,980 reports where SimHash joined 12,230, and produced no two-owner story pages where SimHash produced 1,359. Without labels this says only that group-2 joined far less; it does not say which was right.

## Known limitation (diagnostic case E5b)

"Avonmere Water fined over sewage spills into River Wye" and "River Wye sewage:
Avonmere Water fined, campaigners call for clean-up" are one event. "River Wye
clean-up campaigners plan protest march" is a separate event under the
labelling rules, but group-2 joins it through the shared name "Wye". The case is
kept in `test/group2.test.mjs` as the expected failure E5b.

## Not carried into production

`textScope` / `textScopeClause` on the group right, the summary-permission gate,
the `groupRules` state migration and the `gr` / `gs` stored fields. Their
design is in `src/summary-scope.mjs` and `src/harness.mjs`. A production change
would need its own PR, an independently evaluated grouper that meets the
acceptance criteria, and register evidence for real sources, of which none
currently exists.

## Next steps (for review; none started)

1. Keep SimHash in production.
2. Build the independently labelled evaluation set (`docs/evaluation/`) before any group-3.
3. If group-3 is ever authorised: make names corroborating rather than overriding evidence (a name match should need agreement on the event's action), and design summary use with its own thresholds.
