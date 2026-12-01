# A3 proposal: headline revisions, corrections and retractions (1 December 2026)

**Status: a proposal for review. Nothing is implemented, no register field is added, no test pins new behaviour.** A4 (item-level permissions) is merged (`22da108d`), which this proposal builds on. A5 and A6 are untouched.

**Principle.** Observable shows a publisher's own words, with the publisher's permission. It never decides that a publisher corrected or retracted something. A revision is a *fact about what the feed said and when*; a correction or retraction is a *statement the publisher made*. Observable records the first and shows the second only when the publisher has said it in a machine-readable way a person has reviewed.

## 1. The problem (D-ATTR-3)

An item is keyed by its URL hash. When a feed later lists the same URL with a different title, `collect()` counts a duplicate and the stored title stays. So the current headline can be out of date, and no change is recorded. The fix has to do two different things, with different permissions: keep the **current** headline current, and (separately, only where allowed) keep **previous** wording.

## 2. Two permissions, kept apart

| Behaviour | Permission it needs | Default today |
|---|---|---|
| Show the **current** headline as the feed now gives it | the existing `headline` right (source and, under A4, profile) | already required |
| **Retain and show previous headlines** | a **new** right, proposed name `headline-history`, confirmed with evidence, source and profile level (the lesser applies, as in A4) | **absent for every source**: no register entry records permission to keep previous wording |

Updating the current headline alone changes nothing about what is retained beyond the current title. Previous wording is retained only when `headline-history` is confirmed and evidenced. Where it is not, only the current title is stored and shown, and no "earlier headline" is shown.

## 3. What is stored (proposed, only where `headline-history` is confirmed)

```
rec.title        current title (unchanged field; updated in place when the feed's title changes)
rec.rev = {
  n:      number of distinct changes seen (capped at 99)
  first:  { t, seen }                    the first title Observable saw, and the run time it was seen
  recent: [ { t, seen, stated? } x 0..3 ]  the three most recent PREVIOUS titles, oldest first
}
rec.stated  publisher-stated time of the current version, when the feed gives one and it validates
rec.corr    { kind: 'correction' | 'retraction', signal, seen }   ONLY from an explicit signal (section 6)
```

Rules:
* **First title plus the three most recent previous titles.** The first is not repeated in `recent`. The current title is `rec.title`, not part of `rev`. Older middle revisions are dropped; `n` keeps the count.
* **Publisher-stated and observed times are kept apart and labelled differently.** `seen` is the time of the Observable run that first saw the title, never earlier than that run and never described as when the publisher changed it. `stated` is accepted only if the feed gives a parseable time that is not before the item's publication time and not in the future (a few minutes' skew allowed); otherwise it is dropped and not shown. The interface says "publisher time" or "seen by Observable at", never a bare "updated at".
* **Ordinary edits.** Titles are compared after NFKC normalisation, whitespace collapse and case folding; a change that vanishes under that is not a revision. At most one revision is recorded per item per run, and a change that returns to the current title within a run is ignored, so a publisher's headline testing cannot fill the record. Every other change is recorded, labelled only as a change.
* **No inference.** Wording is never read for meaning: a title that adds "Correction:", drops "not", or contains "retracted" is just a different title.

## 4. Missing, unavailable and moved articles

* An item that leaves a feed is **not** treated as removed, withdrawn or retracted: feeds roll over, and a feed outage or a pruned feed looks the same. No label is shown.
* A3 fetches no article pages (no right to), so it cannot see a 404. No "no longer available" label is proposed.
* A changed URL is a new item (item id is the URL hash). A3 does **not** link the two as "the same article revised". Duplicate stories are handled by grouping, as today.

## 5. Permission withdrawal and pruning (builds on the A4 audit)

* If `headline-history` stops being confirmed (source or profile, expired evidence, an exclusion, an unresolved organisation), `rev` and `corr` text are dropped from state on the next sweep and are not displayed from a snapshot built directly from retained state (the snapshot re-decides every item, as A4 does). The current title stays only if `headline` is still confirmed.
* If `headline` is withdrawn, the title, `rev` and any stored titles go together.
* Retention follows the item: revisions are pruned with the item (14 days by default) and are never kept longer. The state file's size is bounded by 4 titles per changed item.
* Sweep, snapshot, the Astro build, search indexing and `dist` all take the decision from the same rule; a canary test covers each (as in A4 R9). Nothing from a withdrawn revision may remain in logs, artifacts or the search index.

## 6. Corrections and retractions: explicit evidence only

Observable shows a "publisher marks this as corrected/retracted" label **only** when all of these hold:

1. The source has a reviewed **signal mapping** in the register (a new, per-source, evidenced field): the exact feed field and exact values that the publisher uses to say "correction" or "retraction" (for example a specific category term, or a dedicated corrections feed whose URL is registered). A person records the mapping and the evidence; nothing is guessed.
2. The item's feed entry carries exactly that field and value.
3. The source's and profile's `headline` right is confirmed (the label links to the original, which is the publisher's own notice).

No mapping, no label. **No source has a mapping today, so no correction or retraction label would appear at launch.** A free-text cue ("Correction:" in a title or summary), a headline change, or a disappearing article never produces a label. The label never says Observable found or checked anything.

## 7. Group membership

A title change does **not** regroup an item. The stored `sh` (the grouping hash) and group id stay, so group ids and pages are stable (the same principle as A4's "preserve legitimate group IDs"). The limit is documented: a group can reflect an item's first headline. A4's existing rule still applies if the group right is withdrawn (the item is ungrouped).

## 8. Website labels, and the fields and permissions each one needs

| Label (draft wording) | Shown when | Fields read | Rights required | Never shown when |
|---|---|---|---|---|
| "Headline as of {time}" (on the item, only if a time is shown) | the current title is from a later run than first seen, or `stated` exists | `rec.title`, `rec.stated` or `seen` | `headline` | the time is unvalidated or in the future |
| "Publisher time {t}" or "Seen by Observable {t}" | whenever a time of change is shown | `stated` (publisher) or `seen` (observed) | `headline` | the two are mixed in one phrase |
| "Earlier headline" (disclosure: first, then up to three recent previous titles, each with its time and its kind) | `rev` exists | `rev.first`, `rev.recent` | `headline` **and** `headline-history` | history right absent, expired, excluded or withdrawn |
| "The publisher marks this report as corrected" / "…as retracted", with a link to the original | an explicit signal matches a reviewed mapping | `rec.corr`, the mapping | `headline`, a mapping with evidence | anything not from the mapping |

The wording comes from `src/site/wording.mjs` templates only; `check-dist` fails any Observable-owned copy that says "corrected", "retracted" or "amended" outside those templates, so a page cannot assert a correction by accident. Earlier headlines are shown whole, in the publisher's words; Observable draws no diff and writes no description of what changed.

## 9. Tests (for the implementation step)

Title change: current updated, old kept only with the right. First plus three most recent after five changes (`n` 5). Normalisation-only change: no revision. Flip-flop within one run. Stated vs seen: future, before-publication and unparseable stated times dropped. Wording that looks like a correction creates no label. Missing from feed: nothing changes. Cross-feed duplicate (A4 rule): another feed's different title changes nothing. Right withdrawn at source and at profile: `rev` gone from state, snapshot-from-retained-state, render, search index and `dist` (fictional canary titles). Group id unchanged after a title change. State size bound. Retention prune. No raw previous title in logs.

## 10. Decisions for Dream

1. The right's name and whether to add it now, with `absent` for every source, so the code exists but shows nothing until evidence is recorded.
2. Whether previous headlines are shown at all at launch (the safest answer is no: the right is absent everywhere).
3. Whether to define signal mappings now for any source, or ship with none (no correction labels).
4. Whether to show observed times ("Seen by Observable") to readers or keep them internal.
5. The label wording in section 8.

## 11. What this does not do

No implementation, no register change, no new right added, no collection change, no publisher contacted. It does not decide any permission.
