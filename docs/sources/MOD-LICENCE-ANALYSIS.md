# MOD and GOV.UK: what the official licence evidence supports

Prepared 30 November 2026 for PR #16. Desk research from the pages named below, each surfaced by a web search on that date. Nothing was contacted, no rights status in `config/sources.json` was changed, and nothing here is legal advice. Where a page was read through a summarising fetch rather than line by line, that is stated.

## The question

The register entry `gov-uk` records fetch, analyse, group, headline and excerpt (400 characters) as **confirmed** on the Open Government Licence v3.0, for the whole GOV.UK news and communications Atom feed. That feed carries Ministry of Defence (MOD) press releases and news stories. MOD publishes a separate licence for some of its material. Does the register's basis cover MOD items, and for which uses?

## What the official pages say

| # | Source (date shown on page) | Finding |
| --- | --- | --- |
| F1 | GOV.UK page footer (seen on several GOV.UK pages) | All content is available under OGL v3.0 "except where otherwise stated". This is a site-wide statement, not an MOD-specific one. |
| F2 | GOV.UK terms and conditions | Most content is Crown copyright published under the OGL, which itself sets out what is exempt. Content not under the OGL or not Crown copyright is usually credited to its author or holder. |
| F3 | OGL v3.0 text (National Archives) | Does not cover personal data, departmental logos, crests, the Royal Arms (unless integral to a document or dataset), military insignia, or third-party rights the provider cannot license. It permits adaptation and requires the attribution statement. |
| F4 | MOD copyright licensing information (updated 5 June 2026) | Imagery (photographs and film) taken in the last five years is offered under two licences: the MOD News/Editorial Imagery Licence, and the OGL, which does not allow reuse of imagery containing personal data, including identifiable people. For **text, diagrams and illustrations**, the page says they "may be available" under the OGL and directs requests to MOD's Crown copyright administrator. Third-party copyright material needs the third party's permission. MOD does not license its corporate logo to third parties. Re-users must credit "Ministry of Defence © Crown Copyright" with the year, plus an OGL line where the OGL applies. |
| F5 | MOD Crown Copyright News / Editorial Licence v1.0 (updated 23 August 2023; read through a summarising fetch) | Covers only material MOD itself originated **and expressly offers under this licence**. Use is limited to editorial reporting on persons, places, matters, topics or events, including online. Conditions: acknowledgement, no implied endorsement, no misrepresentation, data-protection compliance, **no copying, adapting, modifying or altering**, no primarily commercial or promotional use, no use to publish alternative or additional works. Breach ends the licence automatically. It is silent on bots, scraping, text mining and bulk use, and it does not mention headlines or excerpts. Uses it does not cover go to MOD's Intellectual Property Rights team. There is no process for alternative uses beyond that contact. |
| F6 | Defence Imagery site copyright page | Images on that site are Crown copyright. Selected pre-cleared images are under the OGL and some are for news and editorial use only. A copyright holder other than MOD is not covered by MOD's delegation. |
| F7 | Dstl Crown copyright page | Dstl has adopted OGL v3.0 for Dstl Crown copyright material "cleared for use or re-use". |

## What follows

**1. The OGL is the only recorded basis that could cover MOD text, and the evidence for it is general, not specific.** F1 and F2 support the OGL for GOV.UK content unless otherwise stated. F4, MOD's own page, says only that its text "may be available" under the OGL and sends requesters to an administrator. Nothing found says that MOD news-story text is under the OGL as a class. The per-page footer is the item-level evidence, and the feed carries no licence statement, so the register cannot see an item's footer.

**2. The News / Editorial Licence cannot support any of Observable's uses.** It is editorial-use only, forbids alteration, and says nothing about automated analysis. Grouping and evaluation read and compare text mechanically, and display of a headline is a reproduction. The licence therefore gives no basis for fetch, analyse, group or evaluate, and no basis for excerpts. It is mainly a licence for imagery, and Observable shows no images.

**3. Attribution is a licence condition, not a licence.** Crediting "UK Ministry of Defence © Crown copyright", or adding the OGL line, satisfies a condition of a licence that already applies. It does not create permission where none exists, and the register must never record a right as confirmed because the attribution text is present.

**4. The gap is narrow.** The risk is not that the OGL fails across GOV.UK. It is that MOD-originated items (and items MOD marks with third-party material, personal data in imagery, or insignia) may carry a different or narrower licence, while the register treats them identically to every other department.

## Recommended fail-closed solution

Scoped to the smallest change that leaves nothing over-claimed and nothing silently dropped.

1. **Interim register position (needs Dream's approval; not applied here).** Treat items from MOD, and from MOD-owned bodies other than Dstl, as **headline and link only**: no excerpt, no images, no body text, no embeds. Fetch, analyse and group remain as recorded, because those operate on the OGL's adaptation permission and on headline text. The register currently confirms a 400-character excerpt for all of `gov-uk`; for MOD items that should be treated as pending until item-level OGL cover is shown.
2. **Item-level profile, in the attribution and integrity work (PR 3), not here.** Resolve each GOV.UK item to a rights profile by publishing organisation. The default profile is the recorded `gov-uk` rights. A **restricted profile** (headline and link only) applies when the item's organisation is MOD or an MOD body, **or when the organisation cannot be determined**. Unknown fails closed. Whether the feed carries organisation metadata is not verified; the read-only verification method (`FEED-VERIFICATION.md`) should check it before this is built.
3. **No MOD-specific register entry on the News / Editorial Licence.** `mod-news` stays a research candidate in `config/source-candidates.json`, not registered, with the same owner as `gov-uk` (`hm-government`) so it never counts as a second organisation.
4. **Evidence that would lift the restriction:** (a) a written statement from the MOD Crown copyright administrator that news-story and press-release text published on GOV.UK is under the OGL, covering headline display and automated analysis; or (b) the OGL footer shown on each page, captured per item in the audit workflow. Either is recordable as evidence. A written request would be a generic, unsent draft prepared in the private desk repository and sent only with Dream's approval.
5. **Defence and aerospace coverage.** MOD items count only as government material in that section, never as independent journalism, and the section must not be reported as covered by independent defence reporting (`SOURCE-RESEARCH-2026-11-30.md`).
6. **Dstl** follows its own recorded adoption of the OGL for cleared material (F7) and belongs under the `gov-uk` owner. Its page should be archived with a hash before any rights are recorded for it.

## What is unresolved

- Whether MOD news-story and press-release **text** is under the OGL as a class. F1 to F4 point that way; none states it.
- Whether the GOV.UK Atom feed exposes the publishing organisation per item. Not verified.
- The News / Editorial Licence was read through a summarising fetch, not line by line. Its conclusion (nothing in it supports automated use) rests on its silence, so a full read is worth doing when the licence text is archived.
- No GOV.UK or MOD page was archived or hashed here; that needs the audit workflow.

## Approval gates

Dream approves: the interim headline-and-link restriction for MOD items (item 1), the PR 3 item-level profile (item 2), and whether to send any written request to MOD (item 4). None is taken.
