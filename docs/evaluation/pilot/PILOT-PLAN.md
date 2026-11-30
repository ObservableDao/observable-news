# Workflow feasibility pilot (fictional material)

Prepared 30 November 2026. **Nothing here has been run.** It needs Dream's approval and a person to do the labelling; who that is, is undecided. It involves no real publisher content, so it needs no permission from any source.

## What it is for

To find out, cheaply and before anyone commits, how much work the labelling really is and whether the guide can be followed:

1. **Labelling time.** Minutes per report, and total for one sitting.
2. **Usability.** Whether the guide's three questions and tags are enough, which rules were unclear, and whether a spreadsheet is bearable or a purpose-built page is needed.
3. **Ambiguity.** How many reports the labeller marked low confidence, how many were tagged roundup, evergreen or unclear, and where two people differ.

## What it cannot show

- **Nothing about a grouper's accuracy.** No grouper output is involved.
- **Nothing about how hard real news is.** The reports were written by the designer to cover the guide's cases. They are cleaner than real feeds.
- **Nothing that counts toward the acceptance set.** It is a workflow test only, and its numbers are not evidence about any source.

## Material

All in `docs/evaluation/pilot/`. Every outlet, firm, place, person and figure is invented; real institutions appear only as stock phrases. It is not for publication on any site.

| File | What it is |
| --- | --- |
| `items.csv` | 52 reports in time order, interleaved across 8 invented outlets: id, time, outlet, headline, one-line summary |
| `labels-template.csv` | One blank row per report: `event`, `confidence` (`high` or `low`), `note` |
| `key.json` | The designer's intended answer. **Keep it from the labeller until they finish.** It records the intended event, family and case tags |

The set covers the guide's cases: same-event follow-ups; related-but-different pairs in six families (a fine and a protest, two warehouse fires, two scheduled data releases, a launch scrub and the second attempt, two interceptions, a death and a later charge); a syndicated copy; a developing story marked as a designed ambiguity; reports with conflicting figures; a match preview and its result; one roundup and one evergreen piece to be excluded; and three reports that match nothing.

## Method

1. The labeller reads the labelling guide, v1-draft (`../LABELLING-GUIDE.md`) once, then labels `items.csv` without any aid except sorting and keyword search. They write an event name for each report in `labels-template.csv`, set confidence, and write at most one line when unsure. They use no grouper, search ranking or similarity tool.
2. They time themselves: start and finish, and any breaks, written down. They also note each time they had to reread the guide.
3. A second person, if one exists, labels independently from a fresh copy and does not see the first labeller's file.
4. Each file is scored offline: `node scripts/eval-pilot-score.mjs docs/evaluation/pilot/key.json labels-A.csv [labels-B.csv] --minutes N`. It prints agreement with the key and, for two files, between the labellers, using the measures defined in `../READINESS-CRITERIA.md`, the share marked low confidence, any unlabelled reports and minutes per report. It reads local files only.
5. The labeller answers four questions in a few lines: which rule was unclear, which case had no rule, whether the spreadsheet was workable, and what they would change.

## What is recorded

| Measure | Why |
| --- | --- |
| Minutes per report; total minutes | Replaces the one-minute-per-report assumption and sizes every later stage |
| Share marked low confidence | The guide is too vague if this is above 15% of eligible events |
| Agreement with the key (adjusted Rand index, positive-pair agreement, event exact-match) | Shows whether the guide leads a careful person to the intended answer. The key is the designer's, so disagreement may be the key's fault; every disagreement is read, not just counted |
| Agreement between two labellers, if there are two | The only measure of how reproducible the labels are. With one labeller, no agreement claim is possible |
| Guide problems | The input to guide v2 |

## Decision after the pilot

Dream reviews the measured numbers and decides, **separately for each later stage**, whether to commit. The size totals in `READINESS-CRITERIA.md` are recomputed from the measured time first. If the pilot shows the workload is unmanageable, the sizes are revised or the evaluation stays small; nothing larger is assumed.

## Not part of this

- No real source content, and no collection from any feed.
- No grouper is run, tuned or scored.
- No labelling tool is built.
- No one is asked to commit to the full dataset.
