# Grouping benchmark (M2 PR 1)

A labelled, synthetic set of news reports and a scorer that measures how well
story grouping recognises the same event across publishers without merging
different events. The benchmark changes nothing in grouping; it measures the
current SimHash grouper as the baseline that PR 2 (`group-2`) must beat.

```
node scripts/bench-grouping.mjs            # print the report
node scripts/bench-grouping.mjs --write    # also update docs/grouping/baseline.json
node --test test/grouping-benchmark.test.mjs
```

## The corpus (`fixtures/grouping/`, version `grouping-corpus-1`)

| | |
| --- | --- |
| Reports | 353, from 16 to 21 November 2026 (UTC) |
| Events | 144: 64 with one report, 31 with two, 40 with three to five, 5 with six to nine, 4 with ten or more |
| Publishers | 16 fictional titles owned by 13 organisations (3 owners publish two titles each) |
| Look-alike families | 29 families, 60 events: related but separate events, the hard negatives |
| Heavily reworded reports | 46 (headline word overlap below 0.1 with every other report of the event) |
| Syndicated copy | 10 reports carry another title's headline word for word, as regional and sister titles do |
| Headline revisions | 2 reports whose headline changes later at the same URL |
| Split | 86 events (213 reports) for development, 58 events (140 reports) held out for testing |

Everything is fictional: publishers, companies, missions and incidents. Real
public bodies and places appear only as settings, offices are named by role,
and no real person is named. Links use `.example`. Nothing here is shown on the
site, and the register is marked `synthetic`.

Each publisher has a headline style (wire, Title Case, tabloid, questions,
press release, trade press). Two never carry summaries. The register records
whether each publisher's fictional permission evidence allows grouping to read
its summary (`rights.group.textScope`). The baseline reads headlines only.

## Labelling rules

One **event** is one underlying occurrence (decision 2, 30 November 2026).

- **Same event:** reports of the occurrence and its follow-ups, such as casualty updates, the victim being named, reactions, explainers, service restored, and talks continuing into a second day. Different angles on one release are one event: "unemployment rises" and "wage growth slows" from the same labour-market release.
- **Separate events, even when related:** a new incident (an aftershock, a second interception), a new announcement or decision (a charge after an arrest, a fine after a launch, a price rise after an outage), a new attempt (a launch after a scrubbed attempt), and a different scheduled reporting period or release (inflation, then GDP two days later).
- **Look-alikes:** related but separate events are labelled with a shared **family**, so their cross-pairs count as hard negatives: the same entity, the same kind of event in another place, the same number, the same day.
- **Conflicting figures:** reports of one event that disagree on figures stay one event (the Chile death toll: 9, 12, 14; the M6 coach crash: "more than 30" and "34").

The **split** is by family where an event has one, otherwise by event, and
never by article. Split keys are ordered by a fixed hash, and the first 60% go
to development. Thresholds for PR 2 may be tuned on development only. The
held-out half is scored once, at the end.

## Evaluation protocol

The held-out half is fixed, and separated from development by event and by
family. But every case in it is public in this repository, so anyone tuning a
grouper can read it. These rules keep it honest:

1. **Tune on development only.** Thresholds, weights, stop lists, aliases and veto rules are chosen using development results alone.
2. **Score the held-out half once per grouper version.** The score is recorded with the rules version (for example `group-2`). If the grouper is then changed, the new version is scored once and both results are kept. The held-out half is never used to choose between variants, and its results are not iteratively improved.
3. **Never edit the held-out half to suit a grouper.** A labelling error in it may be corrected only as a separate, explained commit, with every affected result re-reported.
4. **Report, don't hide.** A held-out score below target is reported as it is. It is not fixed by adjusting the test cases.
5. **Not a claim of real-world accuracy.** This corpus was written by the same party that builds the grouper, in a public repository. Before Observable claims real-world grouping accuracy, an additional, independently labelled validation set is needed. It must be drawn from real items that the source register permits for grouping, labelled by someone other than the grouper's author using these rules, and kept out of this repository.

## PR 2 targets (provisional, decided 30 November 2026)

| Measure, held-out half | Target |
| --- | --- |
| Pairwise precision | 98% or higher (minimum) |
| Hard-negative pairs merged | 0 |
| Pairwise recall | 70% or higher |
| Eligible story pages found | 85% or higher (no unrelated reports in the page) |
| Recall, heavily reworded reports | 50%, an initial diagnostic, reported separately for headline-only and summary-permitted sources; never bought with precision |

The difficult-case sample is to be expanded where practical. Summary-based
grouping is not implemented until the **production** source register's schema
and its archived permission evidence explicitly support reading summary text for
grouping. The synthetic `rights.group.textScope` field in this corpus is not
sufficient.

## Measures (`src/eval/grouping-metrics.mjs`)

| Measure | Meaning |
| --- | --- |
| B-cubed precision and recall | Per report: what share of its predicted group is the same event, and what share of its event is in its group. Single-report events always score full recall, so B-cubed recall flatters a grouper that joins nothing. |
| Pairwise precision and recall | Over every pair of reports: same event and same group, versus different events joined, versus same event kept apart. |
| False-merge story pages | Predicted groups with two or more owners (story pages) that contain reports of more than one event. |
| Hard-negative pairs merged | Joined pairs from different events in the same family. |
| Inflated owner counts | Story pages showing more organisations than their largest event contributed. |
| Events split | Events with two or more reports spread over more than one group. |
| Eligible story pages found | The success measure. Events reported by two or more independent owners (eligible for a story page) where one predicted group holds reports from at least two of those owners **and nothing from any other event**, so the page would be correct as published. |
| Eligible story pages discovered | A broader diagnostic: as above, but the group may also contain unrelated reports. The gap between the two is pages that would appear but be wrong. |
| Recall by wording and by size | Per report: is it grouped with at least one other report of its event, by headline overlap band and by event size. |

A subset is scored against the whole prediction. A test report merged with a
development report is a false merge.

## Scenarios

Every scenario runs the corpus through the real `collect()` with recorded RSS:
parsing, validation, rights, grouping and pruning.

- **incremental** (scored): a collection every 30 minutes, 241 runs. Each feed shows its last 48 hours. State is saved to JSON and reloaded between runs, so every run is a restart.
- **in-memory:** the same runs without the round trip.
- **one-shot:** a single collection with the full history.
- **shuffled-1 to 3:** incremental, with source order and feed item order shuffled.
- **replay:** the final feeds are collected three more times.

## Baseline: SimHash on main (`docs/grouping/baseline.json`)

64-bit SimHash of headline words and word pairs, Hamming distance 3 or less, a
48-hour window, first match wins, headlines only.

| Measure | Test | Development | All |
| --- | --- | --- | --- |
| B-cubed precision | 100% | 100% | 100% |
| B-cubed recall | 42.2% | 41.3% | 41.6% |
| Pairwise precision | 100% | 100% | 100% |
| Pairwise recall | 1.4% | 1.9% | 1.8% |
| False-merge story pages | 0 of 2 | 0 of 6 | 0 of 8 |
| Hard-negative pairs merged | 0 of 135 | 0 of 305 | 0 of 440 |
| Events split (2 or more reports) | 35 of 35 | 45 of 45 | 80 of 80 |
| Eligible story pages found (no unrelated reports) | 2 of 35 (5.7%) | 6 of 45 (13.3%) | 8 of 80 (10%) |
| Eligible story pages discovered (any group) | 2 of 35 | 6 of 45 | 8 of 80 |
| Recall, heavy rewording (overlap below 0.1) | 0% | 0% | 0% (46 reports) |
| Recall, strong rewording (0.1 to 0.2) | 0% | 0% | 0% (97) |
| Recall, moderate rewording (0.2 to 0.4) | 0% | 0% | 0% (114) |
| Recall, light rewording (0.4 or more) | 60.0% | 59.1% | 59.4% (32) |

What this shows:

- **Precise because it almost never joins.** No false merges and no hard negative merged, but only word-for-word syndicated copy joins. Every one of the 80 multi-report events is split, and only 8 of 80 events that deserve a story page get one. With no false merges, every page it does produce is correct, so found and discovered are equal.
- **Groups are reproducible, group ids are not.** Every scenario forms exactly the same groups, replay changes nothing, and no stored id ever changed. But ids are handed out in processing order, so one-shot and shuffled runs give the same groups different ids, and therefore different story URLs. PR 2 should process new items in publication-time then URL order.
- **Headline revisions are dropped** (0 of 2 shown): a stored URL is skipped as a duplicate.
- **Owner counts:** the state's per-group publisher count matched the reports for all 343 groups here. Reading the code, it can undercount a group that stays active for more than 48 hours, because only the last 48 hours are reloaded. The site recounts owners from the reports, so pages are unaffected. PR 2 adds a test.
- **Cost:** 241 collections replaying five days, 12 SimHash comparisons, about 1 second.

## group-2 evaluation (M2 PR 2, 30 November 2026)

`src/ingest/group2.mjs` with the vocabulary in `src/ingest/group-lexicon.mjs`.
Results are in `docs/grouping/group-2.json`, which test G4 reproduces.

**Method:**

- **Features:** headline words, stemmed, with standard news synonyms; distinctive numbers with units; months and quarters; places from a generic gazetteer; an event type; repeat markers.
- **Weights and candidates:** TF-IDF over a 72-hour sliding window. Candidates come from the eight rarest words.
- **Vetoes, checked against every group member:**
  - more than 72 hours apart;
  - incompatible event types;
  - a decision type (charge, fine, ban, recall, scrub, price, takeover, contract) joins only a group with the same type;
  - different reporting periods;
  - places that share nothing, unless a distinctive name is shared;
  - beyond 36 hours, a pair needs a shared name and no repeat marker;
  - at least two shared non-place words, or a shared name.
- **Joining:** the best member match is at least 0.4, at least half of the group's **organisations** support the join, and the match to the organisation-weighted group centre is at least 0.2.
- **Order:** new reports are taken in time order, then id order.

**Summaries** are read only where `summaryGroupingAllowed` holds. That needs a confirmed group right, `textScope: "headline-and-summary"`, the clause that permits it and an archived terms record. The register validator enforces the same rule. **No real source qualifies**, so production would be headline-only. "Evidenced" below uses the synthetic evidence in the benchmark register.

**Tuning followed the protocol:**

- Four grid rounds and three rule changes, all on development results only (`scripts/tune-grouping.mjs` never prints held-out numbers).
- Parameters were frozen before the held-out half was scored, once.
- The setting chosen was the one with the highest development story-page recall that kept development pairwise precision at 99% or more, with no hard-negative merges, in both scopes.

| Held-out (development) | Target | Headline-only | Evidenced | SimHash baseline |
| --- | --- | --- | --- | --- |
| Pairwise precision | 98% or more | **86.4%** (100%) | **87.2%** (100%) | 100% |
| B-cubed precision | 97% or more | 97.3% (100%) | 98.0% (100%) | 100% |
| Hard-negative pairs merged | 0 | **6 of 135** (0 of 305) | **5 of 135** (0 of 305) | 0 |
| Pairwise recall | 70% or more | **17.9%** (25.1%) | **16.0%** (19.5%) | 1.4% |
| Eligible story pages found | 85% or more | **18 of 35, 51.4%** (57.8%) | **17 of 35, 48.6%** (55.6%) | 2 of 35 |
| Heavily reworded recall, headline-only publishers | 50% (diagnostic) | 0 of 7 (14.3%) | 0 of 7 (14.3%) | 0% |
| Heavily reworded recall, summary-permitted publishers | 50% (diagnostic) | 0 of 8 (17.6%) | 0 of 8 (23.5%) | 0% |

**Result: group-2 does not meet the acceptance criteria.** It fails the
precision minimum and the zero-hard-negative rule on the held-out half, and
every recall target. It is **not** the production grouper. `collect()` keeps
SimHash (`DEFAULT_GROUPING = 'simhash-1'`), and group-2 stays opt-in for
evaluation.

**Why it failed (analysed after scoring, not used for tuning):** every held-out
false merge is the same failure. A shared distinctive name overrides the
separation of occurrences:

- **Corvane:** an engine order and an inspection report. "Inspection Order" read as a contract.
- **Vantor:** a scrubbed launch and the later launch. "puts Tern-2 on course" names no launch.
- **SaxaVord:** a satellite launch and the spaceport's second-pad licence. "launch pad" read as a launch.

The word-based type vetoes fitted the development families' wording and did
not generalise to new wording. Unit test E5b records the same weakness on a
non-benchmark case. Recall is limited by headlines that share few words: most
two-report events never reach the 0.4 pair threshold. Lowering it on
development cost precision quickly.

**Author knowledge.** The corpus, including its held-out half, was written by
the same author as group-2. Generic rules (the gazetteer, synonyms, event
types) were written to avoid held-out specifics, and the gazetteer was cut back
to general places for that reason. But this risk cannot be removed, which is
why an independent validation set is required before any real-world claim.

**Determinism and stability (both scopes):**

- Groups and ids are identical across shuffled source and feed order, in-memory runs and JSON restarts, and replay changes nothing. SimHash's ids depended on order.
- No stored group id ever changed.
- **Incremental against rebuild:** the one-shot rebuild differs on 2 reports. These are the Chile death-toll reports, one of them a headline revised later: the rebuild reads the revised headline, while incremental runs grouped the report under its original one. Assignments are never revisited, so live story URLs do not move.
- Migration from SimHash state keeps every existing assignment and records `groupRules` and `groupRulesPrevious` (test E8).
- Owner counts in state are now counted from the stored reports, so they no longer undercount groups active for more than 48 hours (test E9).

**Performance at full design volume** (M0 collection benchmark, 80 feeds, 2,000 items a day, 5 runs, 2 CPU cores; 14-day retention):

| | SimHash | group-2 | Limit |
| --- | --- | --- | --- |
| Steady-state collection, p95 | 0.43 s | 0.71 s | 3 minutes |
| Cold start (2,150 new reports), p95 | 0.45 s | 9.0 s | 3 minutes |
| State at 14 days | 14.13 MB | 14.33 MB | 25 MB (18 MB target) |
| Comparisons building 30 days of state | 156,000 | 3.67 million (about 61 per report) | 200 per report |
| Peak memory | 696 MB | 999 MB | |
| Benchmark corpus, 241 collections | 1.1 s | 2.4 s | |

The site is unchanged, because the production grouper is unchanged. On the
unlabelled M0 scale fixture, group-2 joined 1,272 of 59,980 reports, where
SimHash joined 12,230. It produced no two-owner story pages, where SimHash
produced 1,359.

**Next steps (decisions for review):**

1. Keep SimHash in production.
2. Before any group-3, write a new, independently labelled held-out set. This half is now spent for tuning purposes: its failures have been seen.
3. Make names corroborating evidence rather than overriding evidence: a name match should need agreement on the event's action, not just the absence of a veto.
4. Expect headline-only recall to stay limited. The larger recall gains depend on summary permission from real publishers, which is a source-readiness matter.

## Limits

- The corpus is written by Claude, not taken from real feeds. Headline styles imitate real conventions, but real wording varies more. Real permitted items will be measured privately as sources are approved.
- At 140 held-out reports, one false-merge pair moves pairwise precision by up to a few points. The held-out result is a check, not a fine-grained estimate.
- The heavily reworded band includes headlines that share almost no words, such as "BLOWN AWAY: Ilsa rips roofs off". Where a publisher's evidence does not permit summaries, a headline-only grouper has little to go on. PR 2's recall on this band is expected to stay low for those publishers.
