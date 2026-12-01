# Restoring defence, RAF and aerospace coverage: an evidence-based route

Prepared 1 December 2026 after the GOV.UK and MOD decision (`GOVUK-MOD-DECISION.md`). Desk research only: nothing was fetched, contacted, archived or hashed for this document, no register right changes, and nothing here is legal advice. Evidence is from `SOURCE-RESEARCH-2026-11-30.md` and `MOD-LICENCE-ANALYSIS.md`.

## Policy and enforcement are different things (clarified 1 December 2026)

| | Status today |
| --- | --- |
| **Approved policy** | Items whose applicable permissions are unresolved are excluded (`GOVUK-MOD-DECISION.md`). Approved by Dream on 30 November. |
| **Enforced in code** | **No.** Item-level enforcement is step A4, which is implemented only when its PR is reviewed and merged. Until then the register's `gov-uk` entry still records fetch, analysis, grouping and headline for the whole feed, which is broader than the policy. |
| **Enforced in production** | **No.** Nothing is deployed, no collection runs and nothing is published, so no MOD item has been stored or shown. |

So "excluded" describes what must happen, not something that currently happens. No document, count or public page may say MOD items
are being excluded by the system until A4 has merged and its tests show it. Likewise GOV.UK's contribution to section coverage stays
**provisional** until A4 can tell an item's publishing organisation; if the feed does not carry it, the production profile fails
closed and the contribution is recomputed from the items that remain.

## Where coverage stands today, plainly

No registered source gives **confirmed** rights for defence, RAF or aerospace coverage apart from MOD items inside the GOV.UK feed, and those are now excluded while their permissions are unresolved. So the section has **no confirmed coverage**. It must not be described as coverage of the sector, and the readiness report must not count it. Defence news that is both useful and UK-specific comes mainly from commercial outlets with no published reuse terms; open-licence material is institutional and covers announcements, not independent reporting.

## The routes, in the order of evidence, with what each can and cannot give

| # | Route | Evidence today | What it could give | What it cannot give | Needs |
| --- | --- | --- | --- | --- | --- |
| 1 | **Non-MOD items in the GOV.UK feed** (for example AAIB air-accident reports, Dstl) | OGL page-level statement; AAIB has a Crown copyright notice and no AAIB-specific line read; Dstl adopted the OGL for cleared material (needs archiving) | UK aviation safety and defence science announcements, as government material | MOD news; independent reporting; a second organisation (same owner, `hm-government`) | A4 per-item organisation; Dstl page archived with hash; AAIB clarified |
| 2 | **EASA** | Reproduction authorised with acknowledgement "except where otherwise stated"; RSS feeds exist | European aviation-safety regulation news | UK focus; independent reporting | Terms page archived and hashed; feed verified; review of third-party exclusions |
| 3 | **NATO, US DoD** | NATO invites site use with attribution on one page, "Fair Use" on another; DoD evidence is from sibling sites and domains are changing | Alliance and US defence announcements | UK focus; independent reporting | Clarification; archive; for DoD, confirm the current domain's terms |
| 4 | **Written permission from MOD's Crown copyright administrator** | MOD's licensing page says its text "may be available" under the OGL and sends requests to the administrator | If granted, a statement that news-story text on GOV.UK is under the OGL for named uses, which lifts exclusion for those uses | Anything not named in the reply | Dream's decision to send; an unsent generic request is held privately |
| 5 | **Commercial outlets: UK Defence Journal, Forces News** (and Declassified UK for independent policy reporting) | No reuse terms found | If they agree, headline and link under their conditions: the only route to UK independent defence reporting | Anything without written permission. None may be treated as available | Individual outreach, reviewed first; low expectation |
| 6 | **Not pursued** | Defence Blog bars republication without written consent | | | |

## Order of work (each step needs its own approval; none is taken)

1. **Evidence pages (already proposed).** The first verification run's MOD and GOV.UK pages (OGL v3, MOD licensing information, MOD News / Editorial Licence, GOV.UK terms) give hashes a person can compare. A hash-only check is not licence evidence.
2. **Add Dstl, EASA and NATO pages** to a *later* tier-2 list, as their own reviewed plan and hash. Not added now: the first run's list is fixed.
3. **Check whether the GOV.UK Atom feed carries the publishing organisation per item.** The current tool deliberately keeps no titles, links or categories. This needs a small, separately scoped and separately approved check that records only which metadata field names are present, never values. It is **not** part of the approved 23-request plan. Its scope is proposed in the A4 pull request (`docs/attribution/A4-GOVUK-ATOM-INSPECTION-PROPOSAL.md`); nothing is built or run.
4. **A4** (item-level profile) only after 3, and only on Dream's go-ahead.
5. **Outreach for routes 4 and 5** is prepared as unsent dossiers in the private desk repository, reviewed individually.

## What may be said publicly, and when

Only what is recorded and reviewed: a defence item appears only if its source and item have a confirmed use on archived evidence with a current review. Until then the section says nothing about defence beyond what the register supports, and the project does not claim to cover RAF, aerospace or defence news.
