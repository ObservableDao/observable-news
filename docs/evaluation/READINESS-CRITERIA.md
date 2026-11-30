# Size, diversity and readiness

Revised 30 November 2026 after review. **Every size here is provisional.** The figures are acceptable to carry forward, but nobody has yet established the practical workload, and nobody has committed to labelling a whole set. The sizes are confirmed only after the feasibility pilot (`pilot/PILOT-PLAN.md`) has measured how long labelling takes, and after the people who would label have been named.

These are **dataset** criteria: when a set is fit to judge a grouper. They do not change the grouper's own acceptance criteria (pairwise precision at least 98%, zero hard-negative merges, pairwise recall at least 70%, eligible story-page recall at least 85%), which stay as approved. Nothing below makes SimHash's production use evidence that it meets them.

## Three different things, not to be confused

| | What it is | Material | What it can show | What it cannot show |
| --- | --- | --- | --- | --- |
| **Workflow feasibility pilot** | About 24 events and 52 reports, one afternoon | Invented, fictional reports | How long labelling takes, whether the guide is usable, how much is ambiguous | Anything about grouper accuracy or real news |
| **Pilot-grade accuracy set** | Real reports from sources with a confirmed evaluation permission, development use | Real, rights-cleared | Early, rough accuracy and error types, for development | An acceptance claim |
| **Acceptance set** | Sealed, single-use, double-labelled | Real, rights-cleared | Whether a frozen grouper meets the approved criteria, within stated uncertainty | Anything beyond its own sources and period |

The earlier draft used "pilot" for both the first and the second, which let a small workflow test look like a small accuracy test. Only the first is possible today, because no source has an evaluation permission.

## Units and independence

The unit of evidence is **not** the report or the pair. Reports of one event are not independent, pairs built from the same reports are not independent, and look-alike events in one **family** (two warehouse fires, two scheduled releases) share causes of confusion. A grouper that merges one pair of a family is more likely to merge the others.

| Quantity | Natural unit | Interval method |
| --- | --- | --- |
| Hard-negative merge rate | **Family** (each family counts once unless shown otherwise) | Exact one-sided bound on families; see below |
| Eligible story-page recall | **Event** | Exact one-sided bound on events, with a window bootstrap as a check |
| Pairwise precision and recall | Pairs, but resampled by **window** (calendar day) | Percentile bootstrap that resamples whole windows, never pairs |
| Labeller agreement | **Window** | Pooled within-window agreement with a window bootstrap |

## Hard negatives: how many independent cases?

Exact one-sided 95% bounds on the true merge rate when **no merge** is observed in `n` independent trials (`scripts/lib/eval-stats.mjs`, checked by `test/evaluation-stats.test.mjs`):

| Independent trials with no merge | Upper bound on the merge rate |
| --- | --- |
| 25 | 11.3% |
| 30 | 9.5% |
| 40 | 7.2% |
| 60 | 4.9% |
| 100 | 3.0% |
| 150 | 2.0% |
| 300 | 1.0% |

The earlier draft applied this to **100 cases** and said the rate could then be called "under about 3%". That counted look-alike pairs as independent. If 100 cases come from 40 families (about 2.5 per family) and merging within a family is fully correlated, the independent trials are the 40 families and the supported statement is **under about 7%**. With weaker correlation the answer lies between:

| 100 cases from 40 families, within-family correlation | Effective independent trials | Bound with no merge |
| --- | --- | --- |
| 0.2 (weak) | 77 | 3.8% |
| 0.5 | 57 | 5.1% |
| 1.0 (cases in a family move together) | 40 | 7.2% |

The correlation is unknown, so the **default is to count families**. Choices for Dream:

- Keep 40 families and say "under about 7%".
- Raise to 60 families (4.9%) or 100 families (3.0%) and accept more labelling work.
- Report both the family-level bound and the case-level count, and never the case-level bound alone.

## Observed zero is not a true zero

The approved criterion is **zero hard-negative merges**. A sealed set can show **zero observed merges in the set**. It cannot show that the true merge rate is zero; the bound above is always greater than zero. So:

- A pass is written as: "No hard-negative merges were observed in N families; the true rate is below X% at 95% confidence."
- It is never written as "zero false merges" or "no false merges".
- A single observed merge fails the criterion as approved; it is not averaged away.
- The bound is part of the result, not a footnote.

## Event-level versus report-level uncertainty

- **Recall of eligible story pages** is judged per event: an event either yields a pure story page or it does not. The exact bound applies to events. A lower bound from 150 events is not narrower than the number of events, however many reports they hold.
- **Pairwise precision and recall** are computed over pairs, but an event with `m` reports contributes `m(m-1)/2` pairs, so big events dominate and the pairs are heavily dependent. The earlier note that 98% over 400 joined pairs "leaves a lower bound near 96%" treated those pairs as independent and is withdrawn. Report the point estimate with a bootstrap interval that resamples whole windows. The share limits below stop one event or one day dominating.
- Where an exact bound on events and a window bootstrap disagree, the **wider** interval is stated.

Eligible story-page recall, exact lower 95% bound on the true event-level rate (target 85%):

| Eligible events | Observed 85% | 90% | 93% | 95% |
| --- | --- | --- | --- | --- |
| 100 | 77.8% | 83.6% | 87.3% | 89.8% |
| 150 | 79.7% | 85.0% | 89.0% | 91.4% |
| 200 | 80.2% | 85.8% | 89.3% | 91.7% |
| 300 | 81.2% | 86.7% | 90.1% | 92.4% |

At 150 eligible events a grouper must find about 90% to show recall of at least 85%. At 200 there is some margin. Fewer than about 100 cannot demonstrate the target. Events on one day or in one family are not fully independent either, so treat these bounds as optimistic and check them against the window bootstrap.

## The agreement measure for event clustering

The earlier draft used Cohen's kappa over all report pairs with a floor of 0.80. That is replaced, because:

- A pair is not an independent observation; one labeller's single decision about one report changes many pairs.
- Most pairs in a day are trivially "different", which the measure rewards.
- It is not defined for the thing actually labelled, which is a **partition** of a day's reports into events.

**Primary measure: the adjusted Rand index (ARI) between the two labellers' partitions of each window**, chance-corrected, 1 for identical partitions. Pairs are counted **within a window only** and pooled by summing pair counts across windows. Counting every report from every day together would add many trivially-different cross-day pairs and inflate agreement. The interval comes from a bootstrap that resamples windows.

**Reported beside it:**

- *Positive-pair agreement:* of the pairs either labeller put in one event, the share both did (`2 both / (pairsA + pairsB)`). It ignores the large number of pairs both call different.
- *Event exact-match:* the share of events the first labeller formed (two or more reports) that the second reproduced exactly. It is the strictest and closest to what a story page needs.

**Worked example (invented).** A day of 40 reports in 14 events. The second labeller merges two 2-report events, splits one 6-report event 3 and 3, and moves one report to a neighbouring event. The measures are: ARI **0.77**, positive-pair agreement **0.78**, event exact-match **0.58**, pairwise kappa 0.77. So a handful of ordinary disagreements already falls below 0.80. The floor needs to be set from evidence, not from a convention.

**Thresholds.** No floor is approved. 0.80 on ARI and a floor on event exact-match are **proposed starting points only**, to be set after the feasibility pilot shows what two careful labellers achieve on fictional material and after Dream decides. A set whose agreement is below the floor is not scored.

## Provisional minimums

Numbers carried forward from the earlier draft, now provisional. "Cases" are not the evidence; families and events are (see above).

| Requirement | Pilot-grade accuracy set (development; no acceptance claim) | Acceptance set |
| --- | --- | --- |
| Eligible events (2 or more owners) | 100 | **200** |
| Hard-negative cases / independent families | 60 from 25 families (bound near 11%) | **100 from 40 families (bound near 7%)**; more families for a tighter claim |
| Independent owners with confirmed group and evaluation permission | 5 (the launch gate) | **8** |
| Distinct publication days | 7 | **14, over at least 3 weeks** |
| Sections | UK or general news and one other | UK or general, world affairs, **and at least two of** aerospace and defence, aviation, space, science and technology |
| Largest owner share of reports | 30% | **20%** |
| Largest single event share of reports | 8% | **5%** |
| Largest single day share of events | 25% | **15%** |
| Double-labelled share | 30% | **30%**, ARI floor to be set after the pilot |
| Reports (estimated, to be measured) | 500 | about 800 to 1,200 |

Section shares: no section below 15% or above 50% of eligible events. The set should reflect Observable's broader aims, not whichever sources happen to be permitted first.

## Workload gate

Before any size is fixed:

1. The feasibility pilot is run and its time per report, ambiguity share and guide problems are recorded.
2. The totals for each size are computed from the measured time per report, not from the earlier assumption (about one minute per report), and shown to Dream.
3. **The primary and secondary labellers are named.** Neither is assumed. If nobody is available for the second role, the single-labeller consequence in `REVIEW-WORKFLOW.md` applies and no acceptance claim is made.
4. Dream decides whether to commit to each stage separately. Committing to one does not commit to the next.

## Acceptance-readiness checklist

The set may score a grouper only when all are true, and the result is recorded in the dataset manifest:

1. Sizes, diversity and share limits above are met, counted in families and events as defined.
2. Every stored item has a rights snapshot and a confirmed **evaluate** permission; no item comes from a source without one. The `evaluate` right is a separate proposal (`EVALUATE-RIGHT-PROPOSAL.md`, its own pull request) and does not exist in the register yet.
3. Agreement meets the floors Dream has set, measured on the double-labelled sample; disagreements adjudicated by a third person; contested cases listed.
4. Low-confidence or contested pairs are 15% or fewer of eligible events (otherwise revise the guide).
5. Labellers saw no grouper output; none of the sealed items were seen by developers; the days were not used in development.
6. The commitment hash is in the public ledger **before** the first scoring.
7. The isolation claim matches `ACCESS-ISOLATION.md`: technically isolated, or stated as procedural, never overstated.
8. The grouper is frozen and public, identified by its **content tree hash**, not a version number, with its acceptance criteria stated before scoring.
9. The sealed set's **scoring budget** (`DATASET-POLICY.md`) has not been used, and Dream has approved the dataset version and the scoring run.

## What exists today

None of the following is possible yet. It is a source-readiness matter, not a code one:

- No source in the register has an evaluation permission (the `evaluate` right does not exist; the readiness report counts it as absent for every source).
- Three independent-news sources are rights-confirmed (Global Voices, Mongabay, Liberty Investigates), all world, science or investigative. Three government and institution sources are also confirmed (GOV.UK, ONS, NASA). None is UK general news, defence or aerospace news, and few report the same occurrences, so a set built from them would hold very few eligible events.
- Reaching 8 owners with overlapping coverage needs the source-readiness work: audits, publisher requests (not authorised) and permission.

So the realistic sequence is: the fictional feasibility pilot; the source-permission work in parallel; then, if Dream commits, a development set from permitted sources; then a sealed set.
