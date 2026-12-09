# Personal: item-level provenance and narrowing (corrective)

Scope: the two item-level limitations recorded after P5A, nothing else. They had to be resolved before any policy-required source could be enabled for real retention. No source is enabled by this change, no collection or inspection is run, and fictional data only is used.

## The two limitations

**A. No provenance on a retained item.** The store kept an item's headline, link and excerpt but not what was needed to decide it again. A policy that changed after an item was kept (an organisation newly excluded, a profile narrowed or lapsed) could not be applied to what was already held, so the item waited for its retention period to end.

**B. The build decided at source level.** The snapshot builder rebuilt the site from the store with no item policy, so grouping, categorising, analysis, the excerpt and display were decided from the source's rights alone and could restore what an item's own permission withholds.

## What changed

1. **Minimum provenance.** A retained item (and a bookmark's held wording) of a source whose item restrictions are `policy-required` carries `org` (the organisation value or values the item named, as the policy matched them, normalised) and `orgFrom` (the policy's selector: `author` or `category:<prefix>`). Nothing else about the organisation is kept, and these are the policy's own match values rather than free publisher text. A source that needs no item policy keeps none, and any found there is removed.
2. **The Public A4 rules, reused.** `decideItem` and `mayGroup` (`src/ingest/item-policy.mjs`) decide a stored item from `org` and `orgFrom` exactly as they decide a fetched one: a value read by a different rule is not evidence (`organisation-provenance`), unknown or unmatched or excluded excludes, a profile can only narrow. The Personal mapping from the narrowed rights is in `src/personal/item-level.mjs` and only ever removes: no fetch right, no headline right (a story is its headline and link): the item goes; no excerpt right: no excerpt; not every grouping prerequisite: no fingerprint or group; no analyse right: no category or analysis.
3. **Decided again, at once.** `sweepItemLevel` runs with every permission sweep: a refresh, a build, and a change to the configuration or the item policy (the policy's digest is part of the decision digest, so the running application retires the site and sweeps immediately). An item no longer allowed is removed with everything derived from it (search-index entry, news-state and snapshot references, group membership); one allowed less than before loses exactly what it no longer allows. The wording a bookmark holds follows the same decision from the provenance the bookmark itself carries, so it is removed even when the item has long left the store. The 14-day retention limit is a ceiling for what is allowed, never a grace period for what has been withdrawn.
4. **Fails closed.** A record of a policy-required source with no usable provenance (an old record, a migration that did not carry it, a damaged file), with provenance read by another rule, or with no policy loaded, is removed (`item-provenance-missing`, `organisation-provenance`, `item-policy-missing`). The persistence guard refuses to write such a record at all (`recordProblems`).
5. **The build decides again.** `personalSnapshot` decides every stored item against the current policy before the shared pipeline sees it, and hands a policy-required source's item to the shared collector with its organisation in the field the policy reads, so the shared A4 rules and the snapshot builder's own second gate (already in `buildSiteSnapshot`) decide it independently. Building from a store that still holds more than an item may keep therefore restores nothing.
6. **In flight.** A refresh decided under one policy is not committed if the policy changed while it ran (`superseded`, nothing written); a build is not made current if it changed while it ran. What was already kept is removed by the next sweep.

## Tests (`test/personal-item-level.test.mjs`, fictional data)

| # | What it shows |
|---|---|
| P5B-1 | Only allowed organisations are kept, with provenance and nothing else about the organisation; a headline-only organisation keeps no excerpt |
| P5B-2 | An allowed organisation becoming excluded after retention is removed the same day, with index, news-state and bookmark wording; the build shows only what is still allowed |
| P5B-3 | An item that keeps headline permission and loses the rest keeps exactly the headline, in the store and in the build |
| P5B-4 | Source-level permission cannot override a narrower item-level restriction: a build from an unswept store restores no excerpt, tag or classification |
| P5B-5 | No provenance, provenance read by another rule, or no policy: removed; the guard refuses such a record |
| P5B-6 | A source that needs no policy keeps no provenance |
| P5B-7 | Bookmark wording needs provenance and follows the decision after the item has left the store |
| P5B-8 | Withdrawal during an in-flight refresh: nothing from the run is written; the earlier item goes at the next sweep |
| P5B-9 | Withdrawal during an in-flight build: the generation is not made current and nothing withdrawn is left |
| P5B-10 | The running application: the site is retired at once, kept items are narrowed or removed, Saved keeps the link and the note, the rebuilt site holds nothing withdrawn |

A mutation check (the item decision disabled) fails nine of the ten.

## Not changed

Public pipeline and gates; the Public organisation-based publisher cap (a separate future correction); P5C (reading-only hand-over and any analysis of reading-only items); which sources are enabled; the real home; any request.
