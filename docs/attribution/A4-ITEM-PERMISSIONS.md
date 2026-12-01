# A4: item-level permission enforcement

Status, 1 December 2026: **merged** into `main` (pull request #23, merge commit `22da108d`). A corrective follow-up (pull request
#32: "Second corrective pass" and "Third corrective pass" below) is the last planned A4 change; see the pull request for its merge
status. Nothing is deployed, no real feed has been fetched for
A4, and no real GOV.UK item metadata has been inspected. All test content is fictional.

## Why

A source-level right says what Observable may do with a **feed**. Some feeds mix publishing organisations whose terms differ. GOV.UK's
Atom feed carries many departments, and Dream decided on 30 November that items whose applicable permissions are unresolved are excluded
(`docs/sources/GOVUK-MOD-DECISION.md`). Obtaining a feed response is one thing; permission to use an individual item inside it is another.
`gov-uk` still records fetch, analysis, grouping and headline for the whole feed; until now nothing could narrow that per item.

## What was built

| Piece | Where | What it does |
| --- | --- | --- |
| Policy file | `config/item-policy.json` | Lists the sources whose items each need an applicable **profile**. Today: `gov-uk`, with its organisation field **unresolved** and no profile |
| Decision | `src/ingest/item-policy.mjs` `decideItem` | Pure. For one item: allow with its effective rights, or exclude with a reason |
| Ingest | `src/ingest/collect.mjs` | Decides **before** rights are applied, grouping, storage or counting. An excluded item leaves only a count by reason |
| Retained state | `sweepState` (run at the start of every collection) | Re-decides every stored item against the current register and policy: strips what a narrowed right no longer allows, removes what is withdrawn or undecidable |
| Last gate | `src/site/snapshot.mjs` | Re-decides each item of a policy source from its recorded organisation. Nothing in state is trusted to have been filtered |
| Readiness and the launch gate | `src/sources/item-eligibility.mjs`, `coverage()`, `readiness()` | A mixed feed counts only through profiles that can currently let items through. One shared rule, so the gate and the report cannot disagree |
| Built-site check | `site/scripts/check-dist.mjs` | A second canary: text of excluded items must be nowhere in the site or its search index |

## The rules (each has a test, `test/item-policy.test.mjs`)

1. **Narrow only.** Effective right = the lesser of the source's recorded right and the profile's. A profile can never grant what the
   source does not confirm. A right a profile does not mention is not granted (it reads as `absent`). Tested over every combination of
   source and profile status for every right.
2. **Fail closed.** Excluded: organisation field unresolved, item has no organisation, organisation matches no profile, profile
   expired, no usable right left (neither headline nor group), source fetch not confirmed. A policy that is invalid is never half-applied
   (it throws); an allowing profile without evidence (`ref` and a real `reviewedAt` date) is rejected when the file is loaded.
3. **Exclude first.** An excluded item is not analysed, grouped, stored, ranked or counted. It adds no publisher and cannot give a story a
   page. Its text is never written anywhere: only `excluded:<reason>` counters survive.
4. **Every organisation must be resolved (corrected after review).** A joint publication names more than one organisation. Each needs an
   applicable, evidenced, unexpired profile. An explicit exclusion on any one excludes the item; one unknown, missing or unsupported
   organisation excludes it, even beside an approved one; only when all are approved does the narrowest of their rights apply. Two
   profiles may not match the same organisation (the policy is refused), so conflicts cannot be merged by accident.
5. **Nothing inferred.** The organisation comes from one declared feed field and is matched exactly, after trimming, space collapsing,
   Unicode compatibility folding and lower-casing. No substring, domain, or similarity matching. A feed's generic categories are
   **not** organisation names: a category field needs a declared `categoryPrefix`, and only categories carrying it are read
   (a prefixed category with nothing after it is an unresolved organisation, never silently dropped).
6. **Retained items follow the current permission.** The sweep removes items of a source that has left the register or lost its fetch
   right, and items of a policy source with no recorded organisation; it strips title, fingerprint, excerpt or categories that a narrowed
   right no longer allows. Excluded content cannot return through old state: it is deleted, and the snapshot independently refuses it.
7. **Dates are explicit.** Profile expiry and evidence dates use whole UTC days against an explicit as-of day: a profile is valid
   through its expiry day, expired the day after; evidence reviewed after the as-of day does not support it; an expiry before the review
   is refused when the policy loads. An unexpired profile with an expiry date is not excluded merely for having one.
8. **Defaults protect.** `collect()` and `buildSiteSnapshot()` default to the **production** policy. Only an explicit `NO_ITEM_POLICY`
   (tests) applies source-level rights alone.

## Corrections after review (1 December 2026)

| Finding | Correction | Test |
| --- | --- | --- |
| A joint item with one approved and one unknown organisation could be allowed | Every organisation must resolve; exclusion, unknown and unsupported each exclude | R1, R2 |
| Purpose eligibility took the widest right across all profiles, so rights of different organisations could combine into a purpose none permits | One complete usable profile must hold every prerequisite; the figure is labelled **potential** eligibility, not availability | R3 |
| Profiles with an `expires` date were never counted | Expiry is inclusive whole UTC days against an explicit as-of day; future-dated or invalid evidence is unsupported | R4 |
| A URL already stored was skipped before its permission was decided | For the same source the incoming copy is decided again: removed if excluded or unresolved, otherwise recorded and narrowed. A copy from another feed never replaces the stored source, owner or organisation | R5 |
| A stored organisation had no record of how it was read | Each stored organisation carries `orgFrom` (`author`, or `category:<prefix>`); a different rule, or no record, excludes it | R6 |
| A snapshot built straight from state trusted the sweep | The snapshot re-decides every item for ordinary and policy sources: fetch, headline, organisation, expiry and group right; an item whose group right is gone but still has a stored fingerprint stands alone | R7 |
| Narrowing a group right left the item in its group | The sweep removes the fingerprint and gives the item a group of its own | R8 |
| Excluded items must leave nothing | Excluded items leave only reason counters; their organisation is not retained either | R9 |
| Source-level evidence not applied on production paths | It is a register invariant: every confirmed right in the real register is evidenced (checked in CI). The pipeline reads recorded statuses; the launch gate also checks evidence | R10 |

### Rights boundary audit (every place stored or fetched content could be used)

| Path | Applies | Note |
| --- | --- | --- |
| Collection (`collect`) | Source fetch status, then the item decision before rights, grouping, storage, counting | Duplicates re-decided for the same source |
| Retained-state sweep | Fetch, item decision, narrowed fields, group right (run at the start of every collection) | Counts only in logs |
| Grouping index reconstruction | Seeds only from swept state, so a stripped fingerprint cannot seed grouping | Same run, after the sweep. Corrected: see "Second corrective pass" |
| Snapshot | Re-decides each item itself: no reliance on a sweep | Ordinary and policy sources |
| Snapshot validator | Every item's source must be in the snapshot's source list, which now needs fetch **and** headline | |
| M0 renderer | Applies the item decision and effective rights (headline, excerpt) from stored state | Default production policy |
| Search index / dist | Built only from the snapshot; `check-dist` fails on any text of an excluded item | Canary |
| Logs and artifacts | Counts by reason only: no title, link, summary or organisation of an excluded item | R9 |

**Limits, stated plainly.** Group ids stay stable: when one report leaves a group, the other members are not regrouped, so a group
formed partly through a withdrawn item's title can persist for the remaining items. Their display is governed by their own permissions.
A source with a policy entry and no organisation field resolved contributes nothing. Potential eligibility is not availability:
availability is a property of each feed item.

## Second corrective pass (1 December 2026, review of the merged code)

The first pass was merged as `22da108d`; review then found two remaining boundary failures. Both are fixed in a separate pull request
that is open for review. No threshold, no group id rule and no source right changes.

| Finding | Correction | Tests |
| --- | --- | --- |
| The collector seeded its in-memory grouping index from swept state, but re-decided retained items **while reading feeds**. An item removed or narrowed at that point stayed in the index (its fingerprint, URL association, group membership and owner), so a later item in the same run could still join its group | The collector now works in two passes. Pass 1 reads every feed and re-decides every retained item that a feed lists again; each item removed or no longer groupable is detached from the index at once. Only then does pass 2 admit new items. Results no longer depend on feed order | G1, G4 |
| An excluded item's URL association stayed in the index | `Grouper.detach` removes the fingerprint from every bucket, the URL association (unless another indexed item carries the same URL), the item from its group and its owner from the group's owner set. A group left empty is dropped | G2, G5, G6 |
| A narrowed item (group right lost in-run) took its new group id from the stored counter while the grouper kept its own, so the grouper could hand out the same id again and the stored counter could go backwards | One counter hands out every id in a run: the grouper's. The record narrowing takes its id from `Grouper.allocateId`; ids of groups that are dropped are never reused; the stored counter is the maximum of both and never regresses | G3 |
| Section and topic classification (`sectionFor`) read stored publisher categories and the headline using the **source-level** analyse right, although the snapshot had already re-decided the item's effective rights | `sectionFor` takes the item's effective rights. Where analysis is not confirmed neither categories nor the headline are read: only the register's own section default for a one-section source applies, or the item stays unclassified. The attachment step (definitions matched against the lead headline and excerpt) is likewise limited to analysable items | C1 to C4 |
| The M0 renderer grouped items by stored group id even if their group right had gone but the state had not been swept | It now treats such an item as standing alone, as the snapshot does | M1 |

### Boundary audit of the grouping index

| Part of the index | How an excluded or newly restricted item is removed | Test |
| --- | --- | --- |
| Fingerprint buckets (four bands) | Entry removed from each band; empty bands deleted | G6 |
| URL index | Removed unless another indexed item has the same URL | G2, G6 |
| Group membership and owner sets | Member removed; owners recomputed from remaining members; empty group dropped | G5, G6 |
| Group id allocation | One counter; ids never reused, even after a group is dropped | G3, G6 |
| `state.nextGroupId` and the active grouper | Never regresses: the stored counter is the maximum of both at the end of the run | G3 |
| Several conflicting copies in one run | Superseded by the third pass below: the copies are gathered and decided together before any pass | S1 to S6 |
| Cross-feed duplicates | A copy never replaces the stored record's source, owner or provenance (unchanged from the first pass) | R5, G2 |
| An item seen before and after a permission change in one run | All changes precede all new grouping decisions | G1, G4 |

### Boundary audit of classification

| Path | Uses | Corrected |
| --- | --- | --- |
| `sectionFor` | Effective item rights | Yes |
| Topic tags | Effective analyse right (already) | No change |
| Attachments (definitions from the lead headline and excerpt) | Only analysable items' text | Yes |
| Backgrounds and history context | Tags only | No text read |
| Daily Briefing editions | The same attachments logic | Yes |
| M0 renderer | Effective headline and excerpt rights; the grouping purpose (fetch, analyse and group) applied to unswept state. Its item-level rights logic changed in A4; it is not "unchanged" | Yes |
| Snapshot validator, search index | Built only from the snapshot | No change |

### Remaining limitations, stated plainly

- Group ids stay stable. When a report leaves a group because of a permission change, the **other** members are not regrouped: a group
  formed partly through a withdrawn item's headline can persist for the remaining items. What matters is that the withdrawn item
  no longer influences any later decision.
- Grouping decisions made in an earlier run, before this correction, are not revisited. Because no real feed has been collected, no
  real group is affected.
- The `u-` standing-alone key in the snapshot and renderer is a display treatment for unswept state, not a group.
- A re-decision runs only for items a feed lists again. An item that no feed lists is re-decided by the sweep at the start of the next run and by the snapshot at build time.

## Third corrective pass (1 December 2026, review of the two-pass collector)

Review of the corrected collector found one remaining boundary failure and one inconsistency. No threshold, no group id rule, no
source right and no hash parameter changes.

| Finding | Correction | Tests |
| --- | --- | --- |
| Pass 1 decided a retained item **copy by copy** and pass 2 skipped a URL as soon as it was stored, so copies of the same URL from the same source were decided in the order they arrived. If one copy was allowed and one excluded, the allowed copy could be admitted and the excluded copy ignored; and an item removed in pass 1 by one copy could be admitted again later in the run by another allowed copy of the same source | The collector first **gathers every copy** of every item, by item and by source. Same-source copies are decided **together** (`decideCopies`): an explicit exclusion, or any unresolved or unusable permission, on any copy excludes the item; where all copies are permitted the **narrowest right of each kind** applies, the record names the union of the organisations the copies named, and the combined rights must still leave a usable right. Reasons are ordered alphabetically, so counts by reason cannot depend on order either. Stale copies (older than retention) are never admitted but still count in the decision. A source group settled in pass 1 is skipped by pass 2, so a removed item cannot be reintroduced by a same-source copy | S1 to S6 |
| Grouping used one set of prerequisites in the pipeline and another in readiness. The pipeline derived grouping text from the **group** right alone. Readiness (`PURPOSES.grouping`, `src/sources/eligibility.mjs`) requires **fetch, analyse and group**. A source or profile with the group right but no analyse right would therefore be grouped although readiness said it could not be | One definition, `mayGroup` / `GROUPING_REQUIRES` (`src/ingest/item-policy.mjs`), used by the grouping text (`applyRights`), the usable-right test, record narrowing, the in-run detach, the snapshot and the M0 renderer. A test asserts it equals the readiness purpose. No real source differs today (no register source has group and analyse unequal), so the change is a boundary correction with no effect on current grouping | S7, S7b |

### Same-source and cross-source copies

| Situation | Result | Test |
| --- | --- | --- |
| New URL, allowed copy then excluded copy | Excluded; nothing admitted, grouped or stored; both copies counted as excluded by reason | S1 |
| New URL, excluded copy then allowed copy | The same | S2 |
| Retained URL, excluded and allowed copies in either order | Removed and detached; not admitted again in the run | S3 |
| Several allowed copies with different rights | The narrowest right of each kind; the same record in either order | S4, S4b |
| The same URL from another source with its own permission | Admitted on that source's own rights and carrying only its own text, whatever the first source decided or the feed order; a stored record of one source is never replaced, narrowed or removed by another source's copies | S5, S5b |
| An excluded same-source copy and later grouping | No fingerprint, URL association or group exists for it, so nothing can join it; group ids are not reused | S6 |
| Every ordering of up to four copies | One answer | exhaustive test |

### Remaining limitations

- Where copies of one URL carry different titles, the first fresh copy's text is stored (the exact-URL behaviour already approved).
  Updating a headline is A3.
- A stored item is re-decided only from its own source's copies in the current response. The sweep and the snapshot still re-decide
  every item against the current register and policy.
- When one source's conflicting copies remove an item that another source independently lists, the other source's record is admitted
  in the same run under its own permission. It is a separate record and carries nothing from the removed one.

## Stored-state compatibility

The smallest change: an **optional** `org` list (with the `orgFrom` rule that read it) on stored items of policy sources only. State version stays 1, no field is required, old
records load unchanged, and a source with no policy entry never gains `org`. Nothing is migrated. Old records of a policy source have no
`org`, so the sweep removes them (their permission cannot be established).

## What the production profile does today

The real GOV.UK feed's organisation field is **not established** (see the separate inspection proposal). So the production profile is
unresolved: every GOV.UK item is excluded, MOD items are not assumed cleared, and GOV.UK contributes nothing. This is by design and is the
approved fail-closed outcome. GOV.UK excerpts and images stay held; no profile can unlock a held right.

### Practical impact on source and section coverage (from `config/sources.json`, as of 1 December 2026)

| Section | Display-eligible sources before item policy | After | Sources that remain |
| --- | --- | --- | --- |
| UK | 3 | **2** | Liberty Investigates, ONS |
| World | 3 | **2** | Global Voices, Mongabay |
| Science & Space | 3 | **2** | Mongabay, NASA |
| Technology & AI | 1 | **0** | none |
| Business | 2 | **1** | ONS |
| Defence & Aerospace | 0 | **0** | none: **no defence coverage is claimed or evidenced** |

- Display- and grouping-eligible sources fall from 6 to 5 (GOV.UK leaves both).
- Independent news organisations are unchanged at 3 (GOV.UK is government, not independent news), and the launch gate stays **not met**.
- Before the item policy, three sections (UK, World, Science & Space) reached the three-source threshold, **only because GOV.UK counted**. After it, none does.
  GOV.UK's contribution to section coverage is therefore provisional and is currently zero until real profiles exist.
- `node scripts/source-coverage.mjs` and `scripts/source-readiness.mjs` now apply the production policy and print the source-level figure beside it.

## What A4 does not do

- It does not inspect, fetch or hash any real GOV.UK data, and does not decide which GOV.UK field names an organisation
  (`A4-GOVUK-ATOM-INSPECTION-PROPOSAL.md` proposes how, separately, with its own approval).
- It does not edit the source register or upgrade any right. No grouping threshold changes. The grouper, ranking principles, group ids,
  and story URLs are untouched. The M0 renderer was changed twice in this work: it applies the item decision (first pass) and, in the
  corrective pass, it no longer groups an item whose group right has gone (see below).
- It does not ask any publisher for anything, and it adds no profile for any real organisation.

## Synthetic test content

`sample-gov-portal` is a fictional portal added to the preview world (`.example` links, "Sample:" headlines) with a fictional policy
(`fixtures/site/item-policy.json`): one organisation allowed in full, one headline-only, one excluded, one unknown and one item with no
organisation. Three of its items carry `CANARY-ITEM-EXCLUDED` and must appear nowhere. The full-volume benchmark world is unchanged: the
portal is left out of it, so build timings remain comparable with earlier runs.
