# Size, diversity and readiness

Proposed minimums for the sealed acceptance set, with the reasoning, so Dream can
change them knowingly. These are **dataset** criteria: when the set is fit to
judge a grouper. They do not change the grouper's own acceptance criteria
(pairwise precision at least 98%, zero hard-negative merges, pairwise recall at
least 70%, eligible story-page recall at least 85%), which stay as approved.

## Why these sizes

The unit of evidence is an **event**, not a report: reports of one event are not
independent. Exact (Clopper-Pearson) one-sided 95% bounds:

**Hard negatives (zero merges observed).** The bound is on the true merge rate.

| Independent hard-negative cases with no merge | Upper bound on the merge rate |
| --- | --- |
| 30 | 9.5% |
| 60 | 4.9% |
| 100 | 3.0% |
| 150 | 2.0% |
| 300 | 1.0% |

"Zero merges" in a set is evidence of a low rate, not of zero. 100 cases lets
that rate be said to be under about 3%.

**Eligible story-page recall (target 85%).** Lower bound on true recall for an observed result:

| Eligible events | Observed 85% | 90% | 93% | 95% |
| --- | --- | --- | --- | --- |
| 100 | 77.8% | 83.6% | 87.3% | 89.8% |
| 150 | 79.7% | 85.0% | 89.0% | 91.4% |
| 200 | 80.2% | 85.8% | 89.3% | 91.7% |
| 300 | 81.2% | 86.7% | 90.1% | 92.4% |

At 150 eligible events a grouper must find about 90% of pages for the evidence to
show recall of at least 85%. At 200 there is some margin. Fewer than about 100
cannot demonstrate the target at all.

**Pairwise precision (target 98%).** Pairs are not independent, so the set reports a bootstrap interval resampled by event or family. As a guide, 98% observed over 400 joined pairs leaves a lower bound near 96%. Precision is judged on the approved point target plus the hard-negative rule; the interval is always shown.

## Proposed minimums, sealed set

| Requirement | Pilot-grade (not for acceptance) | Acceptance-grade |
| --- | --- | --- |
| Eligible events (2 or more owners) | 100 | **200** |
| Hard-negative cases from distinct look-alike families | 60 from 25 families | **100 from 40 families** |
| Independent owners with confirmed group and evaluation permission | 5 (the launch gate) | **8** |
| Distinct publication days | 7 | **14, over at least 3 weeks** |
| Sections | UK or general news and one other | UK or general, world affairs, **and at least two of** aerospace and defence, aviation, space, science and technology |
| Largest owner share of reports | 30% | **20%** |
| Largest single event share of reports | 8% | **5%** |
| Largest single day share of events | 25% | **15%** |
| Double-labelled share | 30% | **30%**, kappa **0.80 or more** |
| Reports (estimated, to be measured) | 500 | about 800 to 1,200 |

Section shares: no section below 15% or above 50% of eligible events. The set
should reflect Observable's broader aims (general and world affairs, RAF,
aerospace, defence, aviation, space, science and technology), not whichever
sources happen to be permitted first.

Pilot-grade results may guide development but make **no acceptance claim**.

## Acceptance-readiness checklist

The set may score a grouper only when all are true, and the result is
recorded in the dataset manifest:

1. Sizes, diversity and share limits above are met.
2. Every stored item has a rights snapshot and a confirmed evaluation permission; no item comes from a source without one.
3. Kappa is 0.80 or more on the double-labelled sample; disagreements adjudicated by a third person; contested cases listed.
4. Low-confidence or contested pairs are 15% or fewer of eligible events (otherwise revise the guide).
5. Labellers saw no grouper output; none of the sealed items were seen by developers; the days were not used in development.
6. The commitment hash is in the public ledger **before** the first scoring.
7. The isolation claim matches ACCESS-ISOLATION.md: technically isolated, or stated as procedural, never overstated.
8. The grouper version is frozen and public, with its acceptance criteria stated before scoring.
9. Dream has approved the dataset version and the scoring run.

## What exists today

None of the following is possible yet, and it is a source-readiness matter, not a
code one:

- No source in the register has an evaluation permission (the field does not exist).
- Three independent-news sources are rights-confirmed (Global Voices, Mongabay, Liberty Investigates), all world, science or investigative. Three government and institution sources are also confirmed (GOV.UK, ONS, NASA). None is UK general news, defence, or aerospace news, and few report the same occurrences, so a set built from them would hold very few eligible events.
- Reaching 8 owners with overlapping coverage needs the source-readiness work: audits, outreach (not authorised yet) and permission.

So the realistic sequence is: a fictional-material pilot of the guide and
workflow; build source permissions in parallel; then collect and label the
development set from permitted sources; then the sealed set.
