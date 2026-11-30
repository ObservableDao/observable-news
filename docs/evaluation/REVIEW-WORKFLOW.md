# Human review workflow

Aim: produce trustworthy labels without turning the project into a labelling
job. **Nobody has committed to labelling a whole set**, and the primary and
secondary labellers are undecided. The workflow is staged, each stage stops to
ask whether to continue, and committing to one stage commits to none of the next.

## Stages and gates

| Stage | Size | Purpose | Who sees it | Gate to continue |
| --- | --- | --- | --- | --- |
| 0. Workflow feasibility pilot | 24 events, 52 invented reports (`pilot/`), about 1 hour | Measure minutes per report, usability of the guide and tool, and how much is ambiguous. **Fictional**, because no real source has an evaluation permission. It shows usability, not real-world difficulty, and supports no accuracy claim | Developers may see the material and the key; it is **not** a sealed set | Dream reviews the measured time, ambiguity and guide problems |
| 1. Development-labelled set | at least 100 eligible events (provisional) | Real-data tuning and error analysis | Developers | Pilot results reviewed, labellers named, evaluate permission in place |
| 2. Sealed acceptance set | at least 200 eligible events (provisional) | The scoring of a frozen grouper, within its budget | **Not developers** (ACCESS-ISOLATION.md) | READINESS-CRITERIA.md met |

**Effort is an assumption until the pilot replaces it.** The earlier estimate was about one
minute per report for a single labeller. The pilot measures the real figure, and the totals for
each stage are then recomputed from it and shown to Dream before anyone commits. If the figure is
much higher, the sizes are revised, not the commitment assumed.

## Sourcing items without a grouper

A grouper must not choose what is labelled, or its blind spots become the set's.
Items are presented as **complete days**, not as candidate clusters:

1. Take every report from permitted sources in a 24-hour window, in time order, interleaved across publishers.
2. The labeller scans the list and clusters by event. A neutral aid is allowed: sort by time and filter by keyword or by publisher. No similarity ranking and no grouping suggestions.
3. Windows are drawn so that each calendar day appears at most once in the sealed set, on days not previously seen by developers.

Whole days make recall measurable: a missed same-event pair is a labelling
error, not an artefact of what a candidate generator showed. The cost is
volume; the pilot sizes it. If volume is unmanageable, a published fallback is
**pooled sampling**: label every report that shares at least one rare word with
another report in the day, accepting that pairs with no shared word (the heavily
reworded ones the benchmark worries about) can be missed. That bias is stated in
any result that uses it.

## Tooling

The pilot needs no tool: a spreadsheet or the supplied CSV is enough (`pilot/labeller-pack/labelling-sheet.csv`
has one row per report to fill in). Whether a purpose-built page is worth building is a question
for the pilot to answer. If one is built, it should be a single offline page run from the
labeller's computer, with no server and no network, that loads a local file of the day's items,
lets the labeller group reports into events and set confidence, and saves a local labels file.
Nothing leaves the machine until the items and labels are placed in the evaluation store
(DATASET-POLICY.md). Not built; it needs approval.

## Double-labelling

- **Who.** The primary and secondary labellers are **undecided**. Nothing in this workflow assumes Dream is one of them.
- **Sealed set:** at least 30% of events are labelled independently by a second person, who has not seen the first labeller's work. The sample is every event with a low-confidence label, every family (hard-negative) event, and a random draw of the rest. Provisional until the pilot.
- **Development set:** at least 20% by a second person.
- **Agreement measure:** the **adjusted Rand index between the two labellers' partitions of each day**, pooled from within-day pairs and bootstrapped by day, reported beside positive-pair agreement and event exact-match. The definition, the worked example and the reasons for dropping pairwise kappa are in READINESS-CRITERIA.md.
- **Floor:** none is approved. 0.80 on the adjusted Rand index is a starting proposal, to be set after the pilot. Below the approved floor the guide is revised and the sample relabelled before scoring anything.
- **If no second person exists:** the first labeller relabels a random 20% of events at least 7 days later without looking at their earlier labels. This measures consistency, not independence. The evaluation is then described as "single-labeller, intra-rater agreement only", and no acceptance claim is made on it.

## Disagreements

1. Compare labellers. Auto-accept agreements.
2. For each disagreement, a **third person** (not either labeller and not the grouper's author) decides using the guide, and writes one line of reason. If no third person exists, the case goes to step 3.
3. A case that cannot be settled is marked **contested**. It stays in the set and is reported separately.
4. Every adjudication is logged with the guide version. The grouper's author never adjudicates.

## Developing, ambiguous and related-but-distinct stories

- **Developing stories.** Follow the three questions. A new fact about the same occurrence joins; a new decision, charge, ruling, attempt or incident splits. Label each report in time order and revisit nothing already adjudicated.
- **Related but distinct stories** get a shared family tag. They are the hard negatives. At least 100 hard-negative cases from at least 40 families are required in the sealed set (READINESS-CRITERIA.md).
- **Ambiguous** (low confidence) and **contested** pairs are scored two ways, with the rule fixed before any score exists:
  - *Strict:* the labelled answer is treated as certain.
  - *Tolerant:* either join or split is acceptable for the pair; it counts as neither a correct nor an incorrect decision.
  The headline acceptance figures use the **tolerant** form so a grouper is not punished for a call people disagree on, and the strict figures are shown beside them. If more than 15% of eligible events contain a low-confidence or contested pair, the guide is too vague and is revised.
- **Roundups, evergreen pieces and `unclear` headlines** are excluded and counted, not hidden.

## Contamination rules

- Labellers see no grouper output, ever, and are not told which items a grouper found hard.
- Machine-assisted labels (a model proposing groups) are allowed **for the development set only**, marked as such, with every label confirmed by a person. They never enter the sealed set, whose labellers must not have been primed by the system under test.
- The grouper's author does not label, adjudicate or view the sealed set.
- Case-level results from the sealed set are not relayed to the grouper's author (ACCESS-ISOLATION.md).
