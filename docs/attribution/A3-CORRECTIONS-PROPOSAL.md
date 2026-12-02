# A3 proposal: headline revisions, corrections and retractions (1 December 2026)

**Status, 2 December 2026: decisions approved (section 10). Implemented in an open pull request, not merged; see `A3-IMPLEMENTATION.md`. Real-source history and correction labels stay disabled: no source has the right or a mapping.** (Status on 1 December: documentation only.) A4 (item-level permissions) is merged (`22da108d`), which this proposal builds on. The A4 corrective pull request (#32) is merged. A5 and A6 are untouched.

**Principle.** Observable shows a publisher's own words, with the publisher's permission. It never decides that a publisher corrected or retracted something. A revision is a *fact about what the feed said and when*; a correction or retraction is a *statement the publisher made*. Observable records the first and shows the second only when the publisher has said it in a machine-readable way a person has reviewed.

## 1. The problem (D-ATTR-3)

An item is keyed by its URL hash. When a feed later lists the same URL with a different title, `collect()` counts a duplicate and the stored title stays. So the current headline can be out of date, and no change is recorded. The fix has to do two different things, with different permissions: keep the **current** headline current, and (separately, only where allowed) keep **previous** wording.

## 2. Two permissions, kept apart

| Behaviour | Permission it needs | Default today |
|---|---|---|
| Show the **current** headline as the feed now gives it | the existing `headline` right (source and, under A4, profile) | already required |
| **Retain and show previous headlines** | a **new** right, proposed name `headline-history`, confirmed with evidence, source and profile level (the lesser applies, as in A4) | **absent for every source**: no register entry records permission to keep previous wording |

Updating the current headline alone changes nothing about what is retained beyond the current title. Previous wording is retained only when `headline-history` is confirmed and evidenced. Where it is not, only the current title is stored and shown, and no "earlier headline" is shown.

**The current headline always follows the publisher's actual wording.** When the feed's title for a stored item differs from `rec.title` in any way, including a difference that disappears under normalisation (case, spacing, Unicode form, punctuation spacing), `rec.title` is updated to what the feed now says, so the displayed headline is exactly the publisher's. Such a normalisation-only difference does **not** earn a revision-history entry (section 3); the update is silent and nothing earlier is kept.

**`headline-history` does not broaden any right A4 grants.** The effective rights of an item stay exactly as A4 computes them. Specifically:
* The new right is absent for every existing source and every existing profile. No existing permission is upgraded, and no source or profile gains it by implication from `headline`, `group` or any other right.
* It is never counted in the "usable right" test (an item still needs `headline` or `group`), in purpose eligibility, in readiness or coverage figures, or in the launch gate. An item excluded under A4 stays excluded whatever its history right says.
* It is only *effective* where `headline` is effective: effective history = the lesser of source and profile, and absent whenever effective `headline` is not confirmed. A profile that lists a right the register does not know is refused as today.
* Adding the right to the right list changes no outcome of any existing A4 test; the implementation must show that by keeping those tests unchanged and green.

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
* **At most five titles are ever retained for an item: the current title, the first title Observable observed, and up to three other previous titles (the most recent ones).** The current title is `rec.title` and is not part of `rev`. `rev.first` is never repeated in `rev.recent`, and a title is never kept twice (if the first title is also the most recent previous one, it counts once). Older middle revisions are dropped; `n` keeps the count. Without the history right, the maximum is one: the current title.
* **Publisher-stated and observed times are kept apart and labelled differently.** `seen` is the time of the Observable run that first saw the title, never earlier than that run and never described as when the publisher changed it. `stated` is accepted only if the feed gives a parseable time that is not before the item's publication time and not in the future (a few minutes' skew allowed); otherwise it is dropped and not shown. The interface says "publisher time" or "seen by Observable at", never a bare "updated at".
* **Ordinary edits.** Titles are compared after NFKC normalisation, whitespace collapse and case folding; a change that vanishes under that is not a revision (the current headline is still updated to the publisher's wording, section 2). At most one revision is recorded per item per run, and a change that returns to the current title within a run is ignored, so a publisher's headline testing cannot fill the record. Every other change is recorded, labelled only as a change.
* **No inference.** Wording is never read for meaning: a title that adds "Correction:", drops "not", or contains "retracted" is just a different title.

## 4. Missing, unavailable and moved articles

* An item that leaves a feed is **not** treated as removed, withdrawn or retracted: feeds roll over, and a feed outage or a pruned feed looks the same. No label is shown.
* A3 fetches no article pages (no right to), so it cannot see a 404. No "no longer available" label is proposed.
* A changed URL is a new item (item id is the URL hash). A3 does **not** link the two as "the same article revised". Duplicate stories are handled by grouping, as today.

## 5. Permission withdrawal, pruning and size

**Withdrawing history permission is not the same as withdrawing headline or grouping permission.**

| What is withdrawn (source or profile; expiry, exclusion and an unresolved organisation count too) | Current headline | Previous titles (`rev`) | Correction-signal metadata (`corr`) | Grouping |
|---|---|---|---|---|
| `headline-history` only | stays, still updated to the publisher's wording | **dropped at the next sweep**, and not shown from a snapshot built straight from retained state | unaffected (separate permission, section 6) | unaffected |
| `headline` | not shown; stored only if `group` still needs it, never displayed | dropped (history is effective only where `headline` is) | not displayed; dropped with the title unless the mapping is independently evidenced and the item is still displayable | unaffected unless `group` is also withdrawn |
| `group` only (A4) | unaffected | unaffected | unaffected | the stored fingerprint is dropped and the item takes a group of its own (A4); previous titles are never used for grouping, so nothing in `rev` can bring it back |
| fetch, exclusion, unresolved organisation | item removed | removed with it | removed with it | removed with it |

* Retention follows the item: revisions are pruned with the item (14 days by default) and are never kept longer.
* Sweep, snapshot, the Astro build, search indexing and `dist` all take the decision from the same rule; a canary test covers each (as in A4 R9). Nothing from a withdrawn revision may remain in logs, artifacts or the search index.
* Previous titles are display-only: they are never read for grouping, ranking, section or topic classification or search ranking, and A4's analysis rule applies to current titles only.

**Retention and state-size budgets stay enforced.** The history adds at most four stored titles per changed item (first plus three), each at most 300 characters (the normaliser's title limit) with a time, so about 1.5 kB worst case per changed item. The implementation must (a) cap `n` at 99 and the titles at four, (b) include a state-size test at the benchmark volume with a deliberately hostile feed (every item changing every run) that stays under the existing state limit, and (c) if a budget would be exceeded, drop previous titles first (oldest of `recent`, then `first`), never current data and never by raising the limit. The 14-day retention is not extended for any reason.

## 6. Corrections and retractions: explicit evidence only

Observable shows a "publisher marks this as corrected/retracted" label **only** when all of these hold:

1. The source has a reviewed **signal mapping** in the register (a new, per-source, evidenced field): the exact feed field and exact values that the publisher uses to say "correction" or "retraction" (for example a specific category term, or a dedicated corrections feed whose URL is registered). A person records the mapping and the evidence; nothing is guessed.
2. The item's feed entry carries exactly that field and value.
3. The source's and profile's `headline` right is confirmed (the label links to the original, which is the publisher's own notice).

No mapping, no label. **No source has a mapping today, and none is defined for any real source in this proposal, so no correction or retraction label would appear at launch.** A free-text cue ("Correction:" in a title or summary), a headline change, or a disappearing article never produces a label. The label never says Observable found or checked anything.

### 6a. Two separate permissions

`headline-history` (keep and show previous titles, section 2) and **correction-signal metadata** (keep and show that the publisher itself marked an item as corrected or retracted) are different permissions with different evidence and are never inferred from each other:

* A source may have a reviewed signal mapping and no history right (labels appear; no earlier headlines). It may have the history right and no mapping (earlier headlines; no labels). Having one adds nothing to the other.
* The signal metadata is the stored mapped field and value plus the time it was seen (`rec.corr`), nothing else from the entry. It is retained and displayed only while the source's reviewed mapping is evidenced and current, and `headline` is effective.
* A retained previous title is not treated as a correction notice, and a correction signal is not treated as a revision.

### 6b. When a signal is current, and when it stops being supported

A signal is never inferred from missing data, and never cleared by missing data either. Each stored signal has one of these states, computed from what the feed and the register say now:

| State | Condition | Effect |
|---|---|---|
| **current** | the item's most recent feed listing carries exactly the mapped field and value | label shown, "seen by Observable {t}" with the time of that listing |
| **no longer present** | a later listing of the same item no longer carries the mapped field and value | `rec.corr` is dropped; no label; nothing is said about why |
| **unconfirmed** | the item is no longer listed (feeds roll over; outages look the same) | the record is kept unchanged until the item is pruned, labelled with the last time it was seen; it is not described as current |
| **unsupported** | the mapping is withdrawn, expired, unevidenced or changed so that the stored value no longer matches it; or `headline` is no longer effective; or the item is excluded | `rec.corr` is dropped at the next sweep and is not displayed from a snapshot built straight from retained state |

The mapping carries an id and a version; a stored signal is re-checked against the current mapping at each sweep.

## 7. Group membership

A title change does **not** regroup an item. The stored `sh` (the grouping hash) and group id stay, so group ids and pages are stable (the same principle as A4's "preserve legitimate group IDs"). The limit is documented: a group can reflect an item's first headline. A4's existing rule still applies if the group right is withdrawn (the item is ungrouped).

## 8. Website labels, and the fields and permissions each one needs

| Label (draft wording) | Shown when | Fields read | Rights required | Never shown when |
|---|---|---|---|---|
| "Headline as of {time}" (on the item, only if a time is shown) | the current title is from a later run than first seen, or `stated` exists | `rec.title`, `rec.stated` or `seen` | `headline` | the time is unvalidated or in the future |
| "Publisher time {t}" or "Seen by Observable {t}" | whenever a time of change is shown; observed times are displayed and always labelled as observed by Observable | `stated` (publisher) or `seen` (observed) | `headline` | the two are mixed in one phrase |
| "Earlier headline" (disclosure: first, then up to three recent previous titles, each with its time and its kind) | `rev` exists | `rev.first`, `rev.recent` | `headline` **and** `headline-history` | history right absent, expired, excluded or withdrawn |
| "The publisher marks this report as corrected" / "…as retracted", with a link to the original | an explicit signal matches a reviewed mapping and its state is **current** or **unconfirmed** (6b) | `rec.corr`, the mapping | `headline`, a mapping with evidence (not `headline-history`) | anything not from the mapping; any other state |

The wording comes from `src/site/wording.mjs` templates only; `check-dist` fails any Observable-owned copy that says "corrected", "retracted" or "amended" outside those templates, so a page cannot assert a correction by accident. Earlier headlines are shown whole, in the publisher's words; Observable draws no diff and writes no description of what changed.

## 9. Tests (for the implementation step)

Title change: current updated, old kept only with the right. First plus three most recent after five changes (`n` 5). Normalisation-only change: no revision. Flip-flop within one run. Stated vs seen: future, before-publication and unparseable stated times dropped. Wording that looks like a correction creates no label. Missing from feed: nothing changes. Cross-feed duplicate (A4 rule): another feed's different title changes nothing. Right withdrawn at source and at profile: `rev` gone from state, snapshot-from-retained-state, render, search index and `dist` (fictional canary titles). Group id unchanged after a title change. State size bound (hostile feed at benchmark volume). Retention prune. No raw previous title in logs. Normalisation-only change updates the displayed headline and records no revision. Five-title maximum, first never repeated. Withdrawing only the history right leaves the headline, grouping and signal metadata; withdrawing `headline` or `group` has the effects in section 5. Signal states (6b), including no inference from a missing item. A newly added right changes no existing A4 outcome (the A4 tests unchanged and green).

## 10. Decisions (Dream, 1 December 2026)

1. **Approved:** the right `headline-history`, **absent by default for every existing source**. No existing permission is upgraded.
2. **Approved:** previous headlines are **not displayed at launch** unless expressly supported by recorded evidence for that source (the right is absent everywhere today).
3. **Approved:** no signal mappings are defined for any real source yet.
4. **Approved:** observed revision times may be displayed, clearly labelled as observed by Observable; publisher-stated times stay separate.
5. **Approved:** the conservative wording in section 8, with the clarifications in this document (current headline follows the publisher; five-title maximum; history and correction-signal permissions kept apart; when signals cease to be current; how withdrawals differ; no broadening of A4; budgets enforced).

## 11. What this does not do

No implementation, no register change, no new right added, no collection change, no publisher contacted. It does not decide any permission.
