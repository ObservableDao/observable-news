# Source readiness research, 30 November 2026

Desk research only. **No publisher was contacted and nothing was sent.** This is a research record, not legal advice.
Machine-readable companions: `config/source-candidates.json` (candidates) and `npm run sources:readiness` (the report).

## Method and limits

- Evidence comes from web searches and from fetching pages those searches surfaced. The fetch tool refuses any URL a search has not
  surfaced, so **no RSS or Atom feed could be fetched**. Feed liveness is therefore *unverified*, never *disproved*. The scheduled audit
  workflow (which has the network access this desk does not) is the right place to verify feeds and archive terms pages with hashes.
- A page being public, having an RSS feed, or lacking a prohibition is never treated as permission. A candidate has no rights field;
  it becomes a register entry only through the existing audit workflow (archive the terms with a hash, review, add with pending rights).
- The six states are kept apart, as Dream asked: **candidate**, **technically accessible**, **rights-confirmed**, **active**,
  **grouping/evaluation-permitted**, **display/summarisation-permitted**. The readiness report counts each on its own.

## Readiness today (register v1, after this PR)

| Stage | Count |
| --- | --- |
| Candidates (registered) | 23 |
| Technically accessible (verified feed, not found down) | 7 |
| Headline right confirmed (all with archived terms) | 6 |
| Active at last live check | 6 (rights-confirmed and active: 5) |
| Grouping permitted | 6 |
| **Evaluation permitted** | **0** (no `evaluate` right exists in the register yet) |
| Public excerpts permitted | 4 |
| **Summarisation** | **not recorded** (not a register right, so reported as not recorded, not as zero) |

Independent organisations: 3 of the 5 needed have the headline right confirmed, and 2 of those are active (2 needed). The launch gate is
**not met**. Neither of those figures changed in this PR, because no right was changed. The `defence-aerospace` launch section has **no registered source**.

## Re-audits

### Liberty Investigates (operational status corrected to `unverifiable`; rights unchanged)

- The site is active. Its articles page lists ten stories from 19 March to 29 September 2026, about one a month, none since. That matches
  the register's note that it adds little daily volume.
- The registered feed (`/feed/`) was last seen with an item from 21 January 2020. It could not be re-fetched from here, so whether the feed is
  dead or the articles are simply not in it is **unknown**. The register previously recorded `stale`, which means a check that worked found the feed inactive. That overstated the evidence, so it is now `unverifiable`: the check failed, and a failed check is not evidence of inactivity. The old evidence (feed item of 21 January 2020; site articles up to 29 September 2026) is kept in the note. The readiness report shows the source as `unreachable`, not `verified-inactive`.
- Licence page unchanged: CC BY-NC-ND 3.0, credit the journalist and Liberty Investigates, non-commercial, no alterations, images and video
  excluded. It does not address automated or machine use.
- **New point for the summary decision:** the no-derivatives term means an Observable-written summary or rewrite needs Liberty's consent. Headline display
  and grouping stay as recorded; excerpts stay pending. Recorded in `conditions`.
- A feed change or a materially different terms page would reopen this entry; the existing text hash monitoring covers the terms.

### Climate Feedback / Science Feedback (stays `pending`; the earlier note was wrong)

- The earlier note said the licence page "returns 404". **That was wrong.** `climatefeedback.org/?p=7217` still loads and says CC BY 4.0
  (credit and link back; no selling the material separately; ads allowed; no framing the whole site).
- The current site, `science.feedback.org`, states **CC BY-NC-SA 4.0** in its footer, on both the editorial-standards page and the
  Climate Feedback page. The two statements conflict. The more restrictive reading applies until the publisher clarifies, and the register's
  `conditions` now says so. For an Observable that carries no advertising, NC-SA would still permit headline sharing with credit, but share-alike
  and the missing statement on automated use are open questions, so rights stay pending.
- The site is publishing: its Climate Feedback page lists items dated up to 20 November 2026. No RSS link was visible, so there may be no usable feed.
- The operational status stays `moved` because the registered feed domain no longer matches the content, but the note no longer says the content is gone.
- Neither page addresses automated or systematic use. Both are plausible reasons for a written question rather than an inference.

## Candidates found

Full evidence is in `config/source-candidates.json`. Summary by section:

| Section | Candidate | Finding | Status |
| --- | --- | --- | --- |
| Defence and aerospace | EASA | Reproduction authorised with source acknowledgement, "except where otherwise stated"; RSS feeds exist | terms found, needs archive |
| | NATO | RSS page invites site use with attribution; a second NATO page speaks of "Fair Use"; Disclaimer unread | needs clarification |
| | US DoD news | US-government works generally not copyrightable, but evidence is from sibling sites and domains are changing | needs clarification |
| | MOD news (GOV.UK) | MOD has a separate, editorial-only News / Editorial Licence; its text is only said "may be" under the OGL | needs clarification (**affects the registered gov-uk entry**; see `MOD-LICENCE-ANALYSIS.md`) |
| | Dstl | OGL v3.0 for cleared material, via GOV.UK | terms found, needs archive |
| | CAA | CAA owns copyright; other use needs its approval | restrictive, permission needed |
| | UK Defence Journal | No reuse terms found; appears to publish regularly | no terms found, permission needed |
| | Forces News | No reuse terms found | no terms found, permission needed |
| | Defence Blog | Explicit bar on republishing without written consent | restrictive, not pursued |
| UK | Scottish Parliament | Own licence aligned with OGL v3.0, states that feed content is covered | terms found, needs archive |
| | Scottish Government | OGL, reproduced accurately and not misleadingly | terms found, needs archive |
| | Public Health Scotland | OGL v3.0 for public-task information | terms found, needs archive |
| | EachOther | Invites sharing "under Creative Commons"; licence variant unseen | terms found, needs archive |
| | The Ferret, Bristol Cable | No licence page surfaced | no terms found |
| Science / space | ESO | CC BY 4.0 for press-release text, images and captions; other text excluded | terms found, needs archive |
| Aviation | AAIB (GOV.UK) | Crown copyright notice and the general GOV.UK OGL statement; no AAIB-specific line read; same owner as `gov-uk` | needs clarification |
| UK / defence | Declassified UK | Independent UK foreign and military policy reporting; no licence page surfaced | no terms found, permission needed |
| UK | CREST (security research) | CC BY-NC-SA 4.0, but systematic republication needs a request | needs clarification |
| World | Meduza (English) | 2022 announcement of CC licensing for war-in-Ukraine coverage; variant and currency unseen | needs clarification |
| World / UK | Wikinews | CC BY (English edition moved to 4.0 in December 2024 per its RfC) | terms found, needs archive |
| | Creative Commons Open Newswire | Consolidated feed of republishable articles; each keeps its own licence | needs clarification |
| | BBC News RSS | Only old or secondary sources found | terms unverified |

Searched with nothing usable surfaced (no candidate added, no inference drawn): Bellingcat's reuse terms (results were another organisation's), and Byline Times' republishing policy. That is a gap in the search, not evidence that either has no terms.

### Two things to act on

1. **The registered `gov-uk` entry may over-claim for MOD items, beyond headline and link.** The evidence for the OGL on MOD news text is general (the
   GOV.UK footer and terms), and MOD's own licensing page says only that its text "may be available" under the OGL. MOD's separate News / Editorial Licence
   is editorial-only, forbids alteration and is silent on automated use, so it supports none of Observable's uses. Full analysis and a fail-closed
   recommendation (headline and link only for MOD items, with unknown organisation failing closed) are in `MOD-LICENCE-ANALYSIS.md`. The register entry is
   unchanged pending approval; the item-level profile belongs in the attribution and integrity PR.
2. **The unregistered section has the least open-licence supply.** Defence news that is both useful and UK-specific comes mainly from commercial
   outlets (UK Defence Journal, Forces News) with no published reuse terms, so it needs written permission. Open-licence material is
   institutional (EASA, NATO, US DoD, Dstl) and covers announcements, not independent reporting. That is fine for a briefing, but it should
   not be described as coverage of the sector.

### What this means for broad coverage

- **Open licences will not produce broad UK general news.** Nothing found supplies a national general-news feed under an open licence. The
  realistic routes are the existing register (Guardian pending, openDemocracy, The Conversation, Bureau of Investigative Journalism and others
  already registered but unchecked), institutional OGL material (GOV.UK, Scottish bodies, ONS), and written permission from commercial outlets.
- The BBC is the largest gap and cannot be assessed without archiving its own current RSS terms. The evidence found is from 2005 and from a
  third-party copy, and neither should be relied on.
- Section coverage after any future confirmations should be read with the report's per-section table, not by source count: a section can
  have five sources and one organisation.

## What was not done

- No feed was fetched, so no "active" status was changed for the new candidates (they are `unchecked`).
- No terms page was archived or hashed. That needs the audit workflow's network access.
- No rights status in the register was changed. Only notes, conditions, summaries and `reviewedAt` for the two re-audited sources.
- No paid service, no Daymark or Observable Dao Translations resource was used or touched.

## Next steps (all need Dream's approval; none taken)

1. Run the audit workflow against the candidates marked "terms found, needs archive" to archive pages and verify feeds. Free tier, read-only.
2. Approve or amend the MOD interim restriction in `MOD-LICENCE-ANALYSIS.md`; build the item-level profile in the attribution and integrity PR.
3. Decide whether to approve the revised outreach drafts for sending, in the previously approved order. They are unsent and held in the private desk repository (PR 4), not here; the generic template is `PERMISSION-REQUEST-TEMPLATE.md`.
4. Approve the `evaluate` right proposal (PR #15) so that evaluation permission can be recorded at all.
