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

## Measures (`src/eval/grouping-metrics.mjs`)

| Measure | Meaning |
| --- | --- |
| B-cubed precision and recall | Per report: what share of its predicted group is the same event, and what share of its event is in its group. Single-report events always score full recall, so B-cubed recall flatters a grouper that joins nothing. |
| Pairwise precision and recall | Over every pair of reports: same event and same group, versus different events joined, versus same event kept apart. |
| False-merge story pages | Predicted groups with two or more owners (story pages) that contain reports of more than one event. |
| Hard-negative pairs merged | Joined pairs from different events in the same family. |
| Inflated owner counts | Story pages showing more organisations than their largest event contributed. |
| Events split | Events with two or more reports spread over more than one group. |
| Page-worthy events found | Events reported by two or more owners where one predicted group holds at least two of those owners. This is the measure of whether a story page appears. |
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
| Page-worthy events found | 2 of 35 (5.7%) | 6 of 45 (13.3%) | 8 of 80 (10%) |
| Recall, heavy rewording (overlap below 0.1) | 0% | 0% | 0% (46 reports) |
| Recall, strong rewording (0.1 to 0.2) | 0% | 0% | 0% (97) |
| Recall, moderate rewording (0.2 to 0.4) | 0% | 0% | 0% (114) |
| Recall, light rewording (0.4 or more) | 60.0% | 59.1% | 59.4% (32) |

What this shows:

- **Precise because it almost never joins.** No false merges and no hard negative merged, but only word-for-word syndicated copy joins. Every one of the 80 multi-report events is split, and only 8 of 80 events that deserve a story page get one.
- **Groups are reproducible, group ids are not.** Every scenario forms exactly the same groups, replay changes nothing, and no stored id ever changed. But ids are handed out in processing order, so one-shot and shuffled runs give the same groups different ids, and therefore different story URLs. PR 2 should process new items in publication-time then URL order.
- **Headline revisions are dropped** (0 of 2 shown): a stored URL is skipped as a duplicate.
- **Owner counts:** the state's per-group publisher count matched the reports for all 343 groups here. Reading the code, it can undercount a group that stays active for more than 48 hours, because only the last 48 hours are reloaded. The site recounts owners from the reports, so pages are unaffected. PR 2 adds a test.
- **Cost:** 241 collections replaying five days, 12 SimHash comparisons, about 1 second.

## Limits

- The corpus is written by Claude, not taken from real feeds. Headline styles imitate real conventions, but real wording varies more. Real permitted items will be measured privately as sources are approved.
- At 140 held-out reports, one false-merge pair moves pairwise precision by up to a few points. The held-out result is a check, not a fine-grained estimate.
- The heavily reworded band includes headlines that share almost no words, such as "BLOWN AWAY: Ilsa rips roofs off". Where a publisher's evidence does not permit summaries, a headline-only grouper has little to go on. PR 2's recall on this band is expected to stay low for those publishers.
