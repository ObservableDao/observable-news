# Permission boundaries: every consumer of recorded rights (2 December 2026)

Rights live in the register (`config/sources.json`); documentary holds (`config/holds.json`) suspend a recorded right in the live pipeline; the credit gate (`config/credit-rendering.json`) says whether attributed sources' credit can be rendered. Holds only narrow, and none of these grants anything. Each consumer below works from the **effective** state, applies the permission again at its own boundary (stored state is never trusted to have been swept), and **fails closed** on a missing or malformed configuration at run time, not only in CI.

| Consumer | Where | Holds applied | Credit enforced | Fail closed on invalid config | Test |
|---|---|---|---|---|---|
| Collection and duplicate updates | `collect()` | `applyHolds` first; a held source is not contacted | author kept only where the source asks and only under the headline right; copies that disagree leave none | `applyHolds` throws on a malformed object; `productionHolds()` throws on a missing or invalid file | HOLD-5, ATT-5, CR-9, CR-13 |
| Retained-state sweep | `collect()` | items of a held source are removed by the same sweep | stored author dropped if no longer needed | as above | HOLD-5 |
| Direct snapshot from unswept state | `buildSiteSnapshot()` | applied again at the last gate | an item that cannot be credited is left out; an attributed source is hidden unless the gate is open | holds as above; the gate file throws if invalid (default parameter) | HOLD-5, ATT-6, CR-8, CR-10, CR-13 |
| M0 renderer (home, latest, briefing, topics, group pages) | `renderLive()` | applied; throws on a malformed object | renders the credit or excludes the item; group page title neutral | as above | CR-1, CR-2, CR-13 |
| Archive and briefing paths | `renderArchive()` | applied, memoised per source | the same | as above | CR-1, CR-2 |
| Astro site | `site/src/**` from the snapshot | the snapshot has already excluded held material | `Credit.astro` on every surface; the build stops if an attributed item lacks its credit (`creditParts` throws) | the snapshot validator refuses a snapshot without it | CR-4, CR-5, CR-8; check-dist, browser-checks |
| Feed output | `site/src/pages/briefing/[feed].xml.ts` | via the snapshot | `creditHtml` escapes every value | n/a (no feed in a synthetic build) | CR-7 |
| Search index and `dist` | Pagefind, `check-dist.mjs` | via the snapshot | attributed text excluded from the index; checks assert it | build fails | CR-6; check-dist |
| Readiness and the launch gate | `readiness()`, `source-readiness.mjs`, `source-coverage.mjs` | effective register | a source with confirmed rights but unrenderable credit is not usable; `launch` = effective figures | holds as above | HOLD-4, CR-11 |
| Verification tool | `scripts/verify-feeds.mjs` | a held source is not planned, so never contacted (`--holds none` reads the historical record in tests) | n/a | invalid holds file refuses | V29 |
| Live benchmark probe | `scripts/bench-live.mjs` | register read through `applyHolds` | n/a | throws | (manual tool; not run) |
| A5 analysis tool | PR #40 | **not yet on main**: moves to the shared effective-permission mechanism after this change merges | n/a | to be fail-closed (PR #40) | PR #40 |

## Distinctions kept in every report

1. **Recorded** evidence and rights (the register).
2. **Effective** rights after holds.
3. **Attribution implementation readiness** (can the required credit be rendered: the gate and the block's validity).
4. **Actual item eligibility** (this item has its author, its link, its headline right).
5. **Feed activity and verification freshness** (operational; `verificationMaxAgeDays`).

A source with confirmed rights whose credit cannot be rendered is not usable. The launch gate reads the effective figures.

## Not changed

No right is upgraded. Global Voices stays held. NASA's text rights are pending in the register itself. No collection, deployment or publisher contact is enabled by any of this.
