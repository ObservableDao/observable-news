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
| [DATASET-POLICY.md](DATASET-POLICY.md) | Versioning, what may be stored, rights, retention and deletion |
| [READINESS-CRITERIA.md](READINESS-CRITERIA.md) | Minimum size, source diversity and when the set is ready to score a grouper |
| [ACCESS-ISOLATION.md](ACCESS-ISOLATION.md) | Whether the sealed set can be technically isolated, what was found, and what can honestly be claimed |

## The short version

1. **Start small.** A one-afternoon pilot (about 50 events) on **freshly written fictional reports** tests the guide and measures how long labelling takes, before anyone commits to the full set. It cannot show how hard real news is, only whether the guide and the workflow are usable, because no real source has an evaluation permission yet.
2. **People label, engines do not.** No engine output is shown to labellers. Machine-assisted labels may help the development set only, never the sealed set.
3. **Two sets.** A development-labelled set that developers may see, and a sealed set that they may not.
4. **Only permitted content.** Real text enters the set only for sources whose register confirms the group right **and** an explicit evaluation permission. Neither exists for any source today.
5. **Isolation is not what this session can provide.** The credential used in this session has admin rights on the repositories it can reach, so nothing stored there can be technically sealed from it. A separate private repository outside Claude's access, or Dream's own computer, can be. See ACCESS-ISOLATION.md; where isolation is not feasible, the evaluation will be described as procedural, never as sealed.
6. **A sealed set is single-use.** Once case-level results from it are discussed, it becomes development data.

## Decisions needed from Dream

1. Approve the fictional-material pilot (about 3 hours of labelling; no real content is involved) before any larger commitment.
2. Name who will label, and a second person for the double-labelled sample. If nobody else is available, the weaker fallback in REVIEW-WORKFLOW.md applies and the evaluation is described as having no independent agreement measure.
3. Choose the isolation option (ACCESS-ISOLATION.md): a separate private repository that Claude's GitHub app cannot reach (recommended), or scoring on Dream's own machine.
4. Approve the proposed `evaluate` permission field in the source register (design only here) so outreach drafts and audits can ask for it.
5. Confirm or change the minimum sizes in READINESS-CRITERIA.md.
