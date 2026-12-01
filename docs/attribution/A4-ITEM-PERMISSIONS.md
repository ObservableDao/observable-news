# A4: item-level permission enforcement

Status, 1 December 2026: implemented in this pull request for review. **Not merged.** Nothing is deployed, no real feed has been
fetched for it, and no real GOV.UK item metadata has been inspected. All test content is fictional.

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
4. **Exclude wins.** An item matching several profiles (a joint publication) is excluded if any says so, otherwise the narrowest applies.
5. **Nothing inferred.** The organisation comes from one declared feed field (`author` or `category`) and is matched exactly, after
   trimming, space collapsing, Unicode compatibility folding and lower-casing. No substring, domain, or similarity matching.
6. **Retained items follow the current permission.** The sweep removes items of a source that has left the register or lost its fetch
   right, and items of a policy source with no recorded organisation; it strips title, fingerprint, excerpt or categories that a narrowed
   right no longer allows. Excluded content cannot return through old state: it is deleted, and the snapshot independently refuses it.
7. **Defaults protect.** `collect()` and `buildSiteSnapshot()` default to the **production** policy. Only an explicit `NO_ITEM_POLICY`
   (tests) applies source-level rights alone.

## Stored-state compatibility

The smallest change: an **optional** `org` list on stored items of policy sources only. State version stays 1, no field is required, old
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
  story URLs and the M0 renderer are untouched.
- It does not ask any publisher for anything, and it adds no profile for any real organisation.

## Synthetic test content

`sample-gov-portal` is a fictional portal added to the preview world (`.example` links, "Sample:" headlines) with a fictional policy
(`fixtures/site/item-policy.json`): one organisation allowed in full, one headline-only, one excluded, one unknown and one item with no
organisation. Three of its items carry `CANARY-ITEM-EXCLUDED` and must appear nowhere. The full-volume benchmark world is unchanged: the
portal is left out of it, so build timings remain comparable with earlier runs.
