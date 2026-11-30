# Independent evaluation set (design, for approval)

Status: **design only. Nothing is collected, labelled or built.** No group-3 work
starts until the set is ready and Dream explicitly authorises it.

The synthetic corpus (`grouping-corpus-1`) cannot support a real-world accuracy
claim: its author is the grouper's author, its held-out half is public and is now
spent for group-2 (`research/grouping/RECORD.md`). Any claim that a grouper works
on real news needs a set that is **real, rights-cleared, independently labelled
and sealed from the people tuning the grouper**.

| Document | Answers |
| --- | --- |
| [LABELLING-GUIDE.md](LABELLING-GUIDE.md) | What counts as the same story? Positive, negative and ambiguous examples |
| [REVIEW-WORKFLOW.md](REVIEW-WORKFLOW.md) | How a person labels without it becoming a second job; double-labelling and disagreements; developing and related-but-distinct stories |
| [DATASET-POLICY.md](DATASET-POLICY.md) | Versioning, what may be stored, rights, retention, deletion and the scoring budget |
| [READINESS-CRITERIA.md](READINESS-CRITERIA.md) | Provisional sizes, the statistical review, the agreement measure, the workload gate and when a set is ready to score a grouper |
| [ACCESS-ISOLATION.md](ACCESS-ISOLATION.md) | How the sealed set can be isolated (preferred: offline scoring on Dream's computer), what can honestly be claimed, and how adaptive tuning is prevented |
| [pilot/PILOT-PLAN.md](pilot/PILOT-PLAN.md) | The small fictional-material workflow pilot: material, method, what is measured and what it can and cannot show |

A separate pull request carries `EVALUATE-RIGHT-PROPOSAL.md`, the schema proposal for an `evaluate` permission. It is not implemented here.

## The short version

1. **Establish the workload first.** A one-hour pilot (24 events, 52 invented reports) tests the guide and measures time, usability and ambiguity. It cannot show how hard real news is or how accurate a grouper is. **Nobody has committed to labelling a whole set**, and the primary and secondary labellers are undecided.
2. **People label, engines do not.** No engine output is shown to labellers. Machine-assisted labels may help the development set only, never the sealed set.
3. **Two sets.** A development-labelled set that developers may see, and a sealed set that they may not.
4. **Only permitted content.** Real text enters a set only for sources whose register confirms the group right **and** an explicit `evaluate` permission. Neither exists for any source today, and `evaluate` is a separate right, not implied by anything else.
5. **Isolation.** The credential used in this session has admin rights on the repositories it can reach, so nothing stored there can be technically sealed from it. The preferred design scores offline on Dream's computer in a sandbox with no labels and no network, with no extra repository. Where isolation is not achieved, the evaluation is described as procedural, never as sealed.
6. **No tuning on the sealed set.** The scoring budget belongs to the sealed set, not to a grouper version, so renaming or renumbering a grouper buys no extra scoring.
7. **Honest statistics.** The unit is the event or family, not the report or pair; an observed zero is not a true zero; the stated sizes are provisional until the workload is known.

## Decisions needed from Dream

1. Approve running the fictional feasibility pilot, and say who will do it. No real content is involved.
2. Name the primary and secondary labellers, or say there is no second. Neither is assumed.
3. Confirm the isolation option: offline scoring on your own computer (preferred), or the separate-repository option with its stated limits.
4. Decide whether to approve the `evaluate` right proposal (its own pull request).
5. Decide the scoring budget per sealed set (proposed: one), and the agreement floors after the pilot.
6. Confirm or change the provisional sizes in READINESS-CRITERIA.md once the pilot has measured the workload, including whether to count 40, 60 or 100 families for the hard-negative claim.
