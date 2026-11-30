# Running the pilot on Windows with a spreadsheet

Prepared 30 November 2026. **Nothing here has been run, and nobody has committed to running it.** Dream has not decided to complete the pilot or the full dataset. This page only records a low-effort way to do it if and when that is decided. No labelling application is built.

## Two separate folders

| Folder | Who gets it | Contains |
| --- | --- | --- |
| `labeller-pack/` | The labeller | `README-FOR-LABELLER.md`, `LABELLING-GUIDE.md`, `labelling-sheet.csv`. Invented reports only. No answer, no event name, no tag |
| `answer-key/` | Only the person scoring | `key.json`, the designer's intended answer |

The key is never placed in the pack, never attached to the same message, and never shown until the labeller has finished and returned a file. A test checks that no file in the pack contains the key's event names or case tags, and that the pack copy of the guide matches the real guide.

## Steps

**Labeller (needs Excel only)**

1. Receive the `labeller-pack` folder (copy it to a USB stick, a shared folder or a zip made with right-click, Send to, Compressed folder).
2. Follow `README-FOR-LABELLER.md`: fill in three columns, save as `labels-AB.csv` (CSV UTF-8), note the minutes taken, send back that one file and four short answers.

**Scorer (needs Node, already used for the project)**

1. Put the returned file somewhere on your computer, for example `C:\pilot\labels-AB.csv`. Spaces in the path are fine if you use quotes.
2. In PowerShell, from the project folder:

```
node scripts/eval-pilot-score.mjs docs/evaluation/pilot/answer-key/key.json "C:\pilot\labels-AB.csv" --minutes 55
```

3. For two labellers, add the second file and a second `--minutes`:

```
node scripts/eval-pilot-score.mjs docs/evaluation/pilot/answer-key/key.json "C:\pilot\labels-AB.csv" "C:\pilot\labels-CD.csv" --minutes 55 --minutes 61
```

4. The tool reads local files only. It prints JSON. If the file is malformed, repeats an id, names an unknown id, uses a confidence other than high or low, or has a bad time, it stops with a plain message and exits with code 2. If the sheet is not complete it says so and prints no agreement figures. `--allow-partial` scores only the finished rows and marks every figure "partial". A partial result is not a result for the pilot.

## What the output means

| Field | Meaning |
| --- | --- |
| `status` | `complete`, or `incomplete` |
| `labellers[].againstKey.strict` | Agreement with the designer's key on every report both sides count as eligible |
| `labellers[].againstKey.tolerant` | The same with reports either side marks low confidence left out, so a close call counts as neither right nor wrong |
| `labellers[].exclusions` | Reports the labeller excluded and the key kept (`labellerOnly`), and the reverse (`keyOnly`). Excluded reports are counted, not hidden |
| `labellers[].lowConfidence` | Events with a low-confidence report, as a share of eligible events. The guide is too vague above 15% |
| `betweenLabellers` | Agreement between two labellers, strict and tolerant. With one labeller no agreement claim is possible |
| `minutesPerReport` | Minutes divided by the number of reports |

Every disagreement with the key is read by a person before it is counted against the guide: the key is the designer's answer, and the fault may be the key's.

## After the pilot

Dream reviews the measured time, ambiguity and guide problems and decides each later stage separately. The labellers, agreement thresholds and dataset sizes stay undecided until then (`../READINESS-CRITERIA.md`).
