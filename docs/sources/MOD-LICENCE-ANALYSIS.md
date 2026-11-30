# MOD and GOV.UK: what the official licence evidence supports

> **Decision recorded (30 Nov 2026):** items whose applicable permissions remain unresolved are **excluded**, not headline-only; this is not a blanket or permanent MOD ban, and uses are reviewed individually. See `GOVUK-MOD-DECISION.md`. Where this analysis recommends `headline-only` as the default (rule 3 and "Decisions remaining" below), the decision record supersedes it. The evidence and use-by-use table remain accurate.

Revised 30 November 2026 for PR #16, after Dream's review. Desk research from the official pages named below. Nothing was contacted, nothing was archived or hashed, and nothing here is legal advice.

**How the texts were read.** The desk can only read a page through a fetch tool that returns a structured summary of the page, not its raw text. Every licence below was read that way, in full and clause by clause, but not verbatim. The National Archives' own OGL page could not be fetched at all (the request failed), so the OGL text was read from the SPDX reproduction of OGL v3.0. Conclusions that rest on a clause are marked; conclusions that rest on **silence** (a licence not mentioning automation) are marked as such, because a summary cannot prove an absence. The audit workflow should archive the raw text with a hash before any right is recorded from it.

## The question

The register entry `gov-uk` confirms fetch, analyse, group and headline on the Open Government Licence v3.0 for the whole GOV.UK news and communications Atom feed. It also confirmed a 400-character excerpt, which is now held (see "What changed in the register"). The feed carries Ministry of Defence (MOD) items. MOD publishes a separate licence. Which Observable uses are actually supported for an MOD item?

## What the official pages say

| # | Source | Finding |
| --- | --- | --- |
| F1 | GOV.UK footer, read on an MOD news page (one page) | All content is OGL v3.0 "except where otherwise stated". The page carried no carve-out, no image credit and no third-party notice. Its metadata names MOD as the publisher. It has a contact entry for a copyright enquiry to MOD's Crown copyright licensing team. |
| F2 | GOV.UK terms and conditions | Content published under the OGL may be reproduced on its conditions. Content not Crown copyright or not under the OGL is usually credited to its author or holder. |
| F3 | GOV.UK "Reuse GOV.UK content" | Reuse requires meeting the OGL's conditions. Scraping is allowed if robots.txt is respected, and heavy request rates are rate-limited. It names three APIs (the Search API is labelled unsupported). **It does not mention Atom or RSS feeds**, and does not address third-party material or attribution wording. |
| F4 | OGL v3.0 (SPDX reproduction) | **Grant:** worldwide, royalty-free, perpetual, non-exclusive use: copy, publish, distribute, transmit, adapt, and exploit commercially or non-commercially. **Not covered:** personal data; information not published under information-access law; departmental or public-sector logos, crests and the Royal Arms (unless integral to a document or dataset); military insignia; third-party rights the provider cannot license; patents, trade marks, design rights; identity documents. **Conditions:** the provider's attribution statement (default wording given), and no suggestion of official status or endorsement. Rights end automatically on breach. |
| F5 | National Archives, "Exceptions to OGL" | Crown copyright may be licensed on other terms where the provider holds a delegation (charged or non-commercial-only information). Personal data, logos and insignia, third-party rights and other IP are excluded. MOD insignia have separate arrangements. **The page does not say how a provider signals that an item is not under the OGL.** |
| F6 | MOD copyright licensing information (updated 5 June 2026) | MOD text, diagrams and illustrations "may be available" under the OGL, and requests go to the Crown copyright administrator. **It sets out no separate terms for press releases or news stories as text.** Its news-related licence is for imagery. OGL imagery excludes identifiable people. Third-party copyright needs the third party's permission. The MOD logo is not licensed to third parties. Credit "Ministry of Defence © Crown Copyright" plus the year, and an OGL line where the OGL applies. It does not address automated or bulk reuse. Some contact addresses on the page do not match their links. |
| F7 | MOD Crown Copyright News / Editorial Licence v1.0 (updated 23 August 2023) | A worldwide, royalty-free, perpetual, non-exclusive licence for **Editorial Use only**: reporting on people, places, matters, topics or events, in print, broadcast and online. It covers only material MOD solely originated **and offers under this licence**, described as including imagery and literary and artistic works. **Prohibited:** any other use; copying, adapting, modifying or altering "in any way"; publishing alternative or additional works; primarily commercial or promotional use. **Conditions:** acknowledgement ("UK Ministry of Defence © Crown copyright" plus year for non-imagery), no implied endorsement, no misrepresentation, data-protection compliance. **Excludes:** third-party material (including other departments'), logos, insignia, patents and trade marks. Rights end automatically on breach. It states there is no process for alternative uses while also naming DIPR for uses it does not cover. It does not define or mention headlines, excerpts, summaries, or automated, bulk or machine use. Its own definition of "Use" includes adapting as technically necessary, which sits uneasily with the blanket ban on alteration; that tension is unresolved in the text. |
| F8 | Defence Imagery copyright page | Images on that site are Crown copyright; selected pre-cleared images are under the OGL and some are for news and editorial use only. |
| F9 | Dstl Crown copyright page | Dstl has adopted OGL v3.0 for Dstl material cleared for use or re-use. |

## What each Observable use rests on, for an MOD item published on GOV.UK

"Supported" means a recorded licence clause covers it. "Not established" means it does not, and the answer fails closed.

| Use | Evidence | Verdict |
| --- | --- | --- |
| Fetch the feed entry | F3: scraping GOV.UK allowed subject to robots.txt and rate limits; the existing fetcher honours robots.txt. The feed itself is not named on the page (F3). | Supported at source level, as recorded. Nothing MOD-specific. |
| Display the headline | F1 and F2: the page-level OGL statement, read on one MOD page, with no carve-out. F6: no separate terms for news-story text. F4: the OGL permits copying and publishing. **F7 does not apply and is never cited**: it is for material offered under it, bans alteration, and nothing shows a feed item is offered under it. | Supported by the same page-level OGL evidence as every other GOV.UK item. Per-item status cannot be seen from the feed ("except where otherwise stated" is unverifiable per item). |
| Analyse and group on the headline | F4: the OGL permits adapting and using the Information. | Supported on the same footing as display. F7's ban on adapting is irrelevant only if F7 does not apply, which is the reading above. |
| Excerpt | Same OGL basis. F6 is cautious about text ("may be available") and offers no news-text terms. | **Not established. Held** (the approved interim restriction, applied to all GOV.UK). |
| Images | F4 and F6 exclude personal data (identifiable people) and insignia; F1 shows no credit lines to rely on. | **Not permitted** (the register already has images pending). |
| Evaluation | No register right exists and no licence mentions it. | Not permitted. |

**A judgement call, for Dream.** The evidence for an MOD headline is the same page-level OGL statement that supports every GOV.UK headline, and MOD's own licensing page does not contradict it. So the evidence does not single MOD headlines out as weaker. It does leave "except where otherwise stated" unverifiable per item, and it relies on one MOD page. If Dream or a reviewer reads that as **unsupported**, the correct outcome is not a headline-only profile but **excluding the item**. The A4 design must therefore be able to express both profiles: `headline-only` and `exclude`. This document recommends `headline-only` for MOD and for unresolved organisations, because exclusion would drop all of GOV.UK until organisation data is verified, and nothing is published yet. It is Dream's decision.

## Rules for the item-level profile (A4)

1. **Narrow only.** An item-level restriction may only narrow a source-level right, never broaden it. An item inherits the source's recorded rights and may lose some; it can never gain one the source lacks.
2. **Unknown fails closed.** If an item's organisation, or its own licence statement, cannot be determined, it takes the restricted profile, never the permissive one.
3. **Restricted profile** (MOD, MOD-owned bodies other than Dstl, and unknowns): no excerpt, no image, no body text, no embed. Headline and link only, if the judgement above is accepted. If it is not, the item is excluded and nothing about it is displayed or grouped.
4. **Attribution is a condition, not a permission.** Crediting MOD or adding the OGL line satisfies a licence that already applies. The register never records a right as confirmed because attribution text is present.
5. **No right rests on the News / Editorial Licence.** `mod-news` stays a research candidate, never registered, under the same owner as `gov-uk` (`hm-government`) so it can never count as a second organisation. A test enforces that no register right cites it.
6. **Lifting a restriction** needs evidence: a written statement from MOD's Crown copyright administrator that news-story and press-release text on GOV.UK is under the OGL, covering the use in question; or the per-item footer captured in the audit workflow. Neither exists. No permission is upgraded without it.
7. **Dstl** follows its own recorded OGL adoption for cleared material (F9) under the `gov-uk` owner, and its page needs archiving with a hash before any right is recorded.
8. **Defence and aerospace coverage.** MOD items count only as government material, never as independent journalism.

## What changed in the register (the approved interim restriction)

- `gov-uk` **excerpt**: confirmed (400 characters) to **pending**, with the reason in its clause. This applies to every GOV.UK item, because the register cannot tell MOD items apart until A4 resolves the organisation. It is a narrowing; no right was added or upgraded.
- `gov-uk` images were already pending. Fetch, analyse, group and headline are unchanged, per the judgement above.
- The `gov-uk` source-level rights still count toward section coverage. That figure is provisional until A4: if Dream chooses `exclude` for MOD or unknown items, the GOV.UK contribution to sections must be recomputed.

## What is unresolved

- Whether the GOV.UK Atom feed carries the publishing organisation per item. **Not verified.** The read-only verification method (tier 1, `FEED-VERIFICATION.md`) can check this from the feed's metadata once its first run is approved.
- Whether the Atom feed is within what F3 describes as scraping. The page does not name feeds.
- Whether any MOD news item states a licence other than the OGL. One page was read.
- The News / Editorial Licence and OGL were read through summarising fetches. The raw texts are not archived.
- The Defence Imagery and the MOD merchandising pages were not read in full.

## Decisions remaining

Dream decides whether MOD and unresolved-organisation items are `headline-only` (recommended) or `exclude`; whether to send any written request to MOD (an unsent generic draft belongs in the private desk repository, and nothing is sent without approval); and when to allow the verification run that checks the feed's organisation metadata.
