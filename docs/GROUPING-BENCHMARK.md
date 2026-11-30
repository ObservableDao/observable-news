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
- **Owner counts:** the state's per-group publisher count matched the reports for all 343 groups here. Reading the code, the stored counts could also go stale after retention pruning: they were only refreshed for groups that received a new report. The site recounts owners from the reports, so pages are unaffected. Fixed by recounting every group from its retained reports after pruning (test/group-summaries.test.mjs).
- **Cost:** 241 collections replaying five days, 12 SimHash comparisons, about 1 second.

## Limits

- The corpus is written by Claude, not taken from real feeds. Headline styles imitate real conventions, but real wording varies more. Real permitted items will be measured privately as sources are approved.
- At 140 held-out reports, one false-merge pair moves pairwise precision by up to a few points. The held-out result is a check, not a fine-grained estimate.
- The heavily reworded band includes headlines that share almost no words, such as "BLOWN AWAY: Ilsa rips roofs off". Where a publisher's evidence does not permit summaries, a headline-only grouper has little to go on. PR 2's recall on this band is expected to stay low for those publishers.

## group-2 outcome (M2 PR 2, 30 November 2026)

group-2 was evaluated against the targets above and **did not meet them**: on
the held-out half, pairwise precision was 86.4% (87.2% with summaries read
where evidenced), 6 hard-negative pairs were merged (5 evidenced), pairwise
recall was 17.9% (16.0%) and 18 of 35 story pages were found (17). It was not
adopted; production keeps SimHash. The experiment, its exact commit,
configuration, recorded results, failure analysis and a corrected reading of the
summary comparison are preserved in `research/grouping/`, with no production
import. See `research/grouping/RECORD.md`.

Two consequences for this protocol:

- The `grouping-corpus-1` held-out half is **spent** for tuning: its failures
  have been seen. A new grouper needs a new, independently labelled evaluation
  set first.
- The benchmark does not show that summary-based grouping is better or worse. In
  this implementation, reading summaries moved held-out precision up slightly and
  recall down slightly, within noise for a single pair or page.

