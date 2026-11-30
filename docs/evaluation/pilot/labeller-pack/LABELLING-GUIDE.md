# Labelling guide (version 1, draft for the pilot)

This extends the labelling rules in `docs/GROUPING-BENCHMARK.md`, which already
fix the principle: **one event is one underlying occurrence**. This guide turns
that into a procedure a person can follow without knowing how any grouper works.
Every example below is fictional.

## What you label

For each report: which **event** it belongs to, nothing else. Reports about the
same occurrence get the same event id. Do not judge quality, bias or importance.
Do not look at any grouper's output.

## The three questions

Take two reports, A (earlier) and B (later), and ask in order:

1. **Do A and B report the same occurrence?** The same storm, crash, announcement, ruling, launch attempt, data release. If yes, go to 2. If no, they are different events.
2. **Is B's main news a new occurrence?** A new incident, a new decision or announcement, a new attempt, or a new scheduled release or reporting period, even if it follows from A. If yes, different events. If no, same event.
3. **Otherwise** B is a follow-up on the same occurrence: same event.

A quick test: *would a reader of A feel that B is the same news, with more detail, or news that happened after?* "More detail" is the same event. "Happened after, as a new thing" is a different one.

## Same event (join)

| A | B | Why |
| --- | --- | --- |
| Storm Ilsa brings 90mph gusts to Scotland | Scotland: Storm Ilsa disrupts rail and ferries | Same storm, different angle |
| Large fire at Leeds warehouse sends smoke across city | Leeds warehouse fire: residents told to shut windows | Same incident, consequence |
| Man dies after stabbing in Coventry | Coventry stabbing victim named as 34-year-old | Victim named is a follow-up |
| Brightwell to cut 1,200 jobs | Unions condemn Brightwell's 1,200 job cuts | Reaction to the same announcement |
| UK inflation falls to 3.1% | Wage growth slows as inflation falls (same release) | Different angles on one data release |
| Coach crash on M6: more than 30 injured | M6 coach crash: 34 hurt | Figures differ, one occurrence (conflicting figures stay one event) |
| A headline later revised at the same URL | the same article | One report, labelled under its current headline; note the revision |

## Different events (split), even though related

| A | B | Why |
| --- | --- | --- |
| Man dies after stabbing in Coventry | Man charged with murder after Coventry stabbing | A charge is a new decision |
| Tern-2 lunar lander launch scrubbed after sensor fault | Tern-2 launches on second attempt | A new attempt |
| RAF Typhoons scrambled to intercept Russian bombers | RAF Typhoons scrambled again | A new interception |
| 5.8 earthquake strikes Chile | 5.1 aftershock hits Chile a day later | A new incident |
| UK inflation falls to 3.1% | UK economy grew 0.2% in third quarter | A different scheduled release |
| Large fire at Leeds warehouse | Large fire at Bristol warehouse | Same words, different incident |
| Avonmere Water fined over sewage spills | Campaigners plan protest march over the Avonmere spills | A new announcement, though related |

Mark related-but-different pairs with a shared **family** label (for example
`river-wye-sewage`). Their cross-pairs are the hard negatives the scoring depends
on, so be generous with families.

## Other cases

| Case | Rule |
| --- | --- |
| Syndicated copy (the same article under another title's name) | Same event; tag `syndicated` |
| Live blog or rolling coverage of one occurrence | Same event; tag `live` |
| Roundup or briefing covering several events | **Exclude** from the set; tag `roundup`. It does not belong to one event |
| Explainer, analysis or opinion about one occurrence | Same event if its subject is that occurrence; otherwise `evergreen`, excluded |
| Evergreen or feature with no single occurrence | **Exclude**; tag `evergreen` |
| Obituary, appointment, preview ("what to expect") of a scheduled event | The preview and the event it previews are **different** events; tag `preview` and relate by family |
| Correction or clarification of an earlier report | Same event |
| A scheduled event reported before, during and after (a match, an election) | Result and match report: same event. Preview: different (above). In-play updates: same event as the result |
| One report that covers two occurrences in its headline | Label by the **headline's** main occurrence; tag `multi` and record the second |

## Ambiguous cases

You will meet cases where reasonable people disagree. Do **not** force them.

1. Label your best answer.
2. Set **confidence** to `low`.
3. Write one line (at most 140 characters) saying why. Do not write more; it stops the note becoming a second dataset.

Typical ambiguities:

| Case | Example |
| --- | --- |
| A developing story whose nature changes | "Missing walker, 72, found" then "Walker found dead": same occurrence, new fact, or two events? Rule of thumb: a **finding** of fact about the same occurrence is the same event; a **decision, charge, ruling or new incident** is not |
| Scope of an occurrence | Whether a regional power cut and its national grid review are one occurrence |
| A scheduled release and its follow-up commentary days later | Same event while the reports are about the release itself; a new analysis of the trend is `evergreen` |
| Headline very general | "Prime Minister speaks on energy" on a day with two energy announcements: if you cannot tell which, tag `unclear` and exclude |

Low-confidence and `unclear` cases are handled in REVIEW-WORKFLOW.md and are
reported separately, never silently counted as certain.

## Things you must not do

- Do not use any grouper, search ranking or similarity tool to find matches.
- Do not label from memory of a previous labelling session; follow the guide.
- Do not discuss a case with the grouper's author before it is finalised.
- Do not copy article text anywhere except the labelling session's own tool.

## Guide versioning

This is guide **v1-draft**. The pilot will change it. Every label records the
guide version it followed. A change that alters any past label's meaning
creates a new major version, and the affected items are relabelled.
