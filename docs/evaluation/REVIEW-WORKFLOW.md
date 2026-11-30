# Human review workflow

Aim: produce trustworthy labels without turning the project into a labelling
job. Dream has not committed to labelling a whole set, so the workflow is staged
and each stage stops to ask whether to continue.

## Stages and gates

| Stage | Size | Purpose | Who sees it | Gate to continue |
| --- | --- | --- | --- | --- |
| 0. Pilot | about 50 events (roughly 150 fictional reports, written fresh and never shown on the site) | Test the guide and the tool, measure minutes per report and agreement. Fictional because no real source has an evaluation permission; it shows usability, not real-world difficulty | Developers may see the pilot labels; it is **not** a sealed set | Agreement and time acceptable; guide revised |
| 1. Development-labelled set | at least 100 eligible events | Real-data tuning and error analysis | Developers | Pilot agreement met on a fresh sample |
| 2. Sealed acceptance set | at least 200 eligible events | The single-use score of a frozen grouper | **Not developers** (see ACCESS-ISOLATION.md) | READINESS-CRITERIA.md met |

Effort estimates are assumptions until the pilot replaces them: about one minute
per report for a single labeller, so roughly 15 to 20 hours of single labelling
for a 1,000-report sealed set, plus 5 hours for double-labelling and 2 for
adjudication. The pilot measures the real figure; if it is much higher, the
sealed target is revised before anyone commits.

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

A single offline HTML page, run from Dream's computer, with no server and no
network: it loads a local JSON of the day's items, lets the labeller drag reports
into event groups, tag cases and set confidence, and saves a local labels JSON.
Nothing leaves the machine until the items and labels are placed in the
evaluation store (DATASET-POLICY.md). Not built yet; it needs approval and a
pilot to find out what the labeller actually needs.

## Double-labelling

- **Sealed set:** at least 30% of events are labelled independently by a second person, who has not seen the first labeller's work. The sample is every event with a low-confidence label, every family (hard-negative) event, and a random draw of the rest.
- **Development set:** at least 20% by a second person.
- **Agreement measure:** Cohen's kappa over pairwise same-event decisions between the two labellers, plus raw agreement. A pair of reports is the unit.
- **Floor:** kappa of at least 0.80 on the sample. Below it, the guide is revised and the sample relabelled before scoring anything.
- **If no second person exists:** the first labeller relabels a random 20% of events at least 7 days later without looking at their earlier labels. This measures consistency, not independence. The evaluation is then described as "single-labeller, intra-rater agreement only", and no acceptance claim is made on it.

## Disagreements

1. Compare labellers. Auto-accept agreements.
2. For each disagreement, a **third person** (not either labeller and not the grouper's author) decides using the guide, and writes one line of reason. If the adjudicator is Dream and Dream was a labeller, a different person adjudicates; if none exists, the case goes to step 3.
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
