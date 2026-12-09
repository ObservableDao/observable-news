# Observable Personal: BBC pass-through lane (design proposal, 9 December 2026)

**Status: design proposal only. Nothing is implemented, nothing is activated, no request is made to the BBC.** This is not a permission and not a configuration. Dream will review the BBC terms pages by hand; this document does not depend on any retrieval by the project and asks for none. The BBC stays `not enabled` in every configuration until the evidence below is in and Dream decides.

## 1. What the archived terms say, and what they leave open

From the archived Terms of Use (v1.8, page updated 19 September 2022; archive record, `BBC-Terms-of-Use.pdf`):

* The terms treat RSS feeds and metadata as part of the BBC's services and content.
* Permission is needed for metadata, for anything taken from the services to train or develop AI, and for computer analysis.
* For individuals (section 15): do not take metadata out of content or RSS feeds; but a person may add the BBC News RSS feed to their own website or social account if the feed is **not changed**, **branding is not removed**, and the BBC is **credited** ("BBC News", with a link) prominently nearby.
* For business: a metadata licence is needed, and business use of RSS needs permission and may carry a fee.

Left open by the archive: the two section 15 instructions look inconsistent, the text speaks of a website or social account rather than a private reader, and the BBC pages the terms point to (the RSS guidance page, and the "Can I use BBC content?" page with its metadata and RSS section) are **not archived**. A link to the second was seen inside the BBC capture; it was not read.

## 2. Minimum outstanding evidence

Nothing further is needed from any other BBC page. To settle whether a pass-through lane is possible at all:

| # | Question | Where it is expected | Why it decides the design |
|---|---|---|---|
| 1 | May an individual use a BBC News feed in a private reader for personal, non-commercial reading? Or does "your own website or social account" mean only a published page? | BBC RSS guidance page (`bbc.co.uk/news/10628494`) | If a private reader is outside the permission, the lane stays closed. |
| 2 | What exactly is meant by "not changed"? Must title, description and link all appear as supplied, or is a title-and-link display acceptable? | RSS guidance page | It decides whether the lane may show a shortened view (headline and link only) or must show the full supplied item. The project's 240-character excerpt limit cannot be applied to BBC items if the answer is "unchanged". |
| 3 | What does "plucking metadata" prohibit in a feed? Reading dates, categories or identifiers to sort, group or filter? | "Can I use BBC content?", metadata and RSS section; the metadata licence page | It decides whether even ordering by date or showing a time is allowed, and whether the lane can have any search or filter. |
| 4 | The credit wording and where it must appear. Is the BBC logo or other branding required, or only the text credit? | RSS guidance page | It fixes the attribution block and the branding rule below. |
| 5 | Any stated limits on refresh rate, request identification or automated retrieval. | RSS guidance page; `robots.txt` (a separate, bounded step, not part of this proposal) | It decides the fetch permission, which stays `not addressed` until it is found. |

Dream reviews pages 1 to 4 by hand. If a page answers none of them, the answer is "not settled", and the lane is not built.

## 3. Proposed shape, assuming the evidence allows a private reader

A **separate lane**, not a source in the ordinary pipeline. The assessment below is the design the lane would have to meet.

| Concern | Design |
|---|---|
| **Feed preservation** | Items are shown as the feed supplied them: title, description (if question 2 requires it) and link, in the supplied order, with no clipping, rewriting, merging, translation or deduplication. If question 2 allows a shorter view, the shortened view is exactly title and link, not a rewrite. Nothing is added to a BBC item. |
| **Branding** | Nothing identifying the BBC is removed, recoloured or restyled. If question 4 requires the BBC's mark, it appears; the lane never imitates the BBC's design and uses no BBC typography. |
| **Attribution** | "BBC News", with a link to the BBC, in a visible block directly next to the items, on every page that shows them. Not a footer, not a tooltip. Exact wording from question 4. |
| **Metadata handling** | Read only to display. No dates, categories, identifiers, tags or authors are extracted, indexed, sorted on, filtered on or stored as separate fields. If question 3 forbids even ordering, the lane shows the feed in its supplied order and nothing else. |
| **Privacy** | One outbound request to the feed address from the person's own computer. No cookies, no credentials, no personal data in the request, no reading history recorded for BBC items, no third-party service. The request identifies the program only as the approved identifier policy allows. |
| **Retention** | Memory only, for the session. Nothing is written to the store, the run record, the health file, the snapshot, the search index or a log. Gone when the program stops or the permission changes. This is the reading-only hand-over contract of pull request 50 (tests P5A-77 onward). A saved link keeps the link and the person's own note, never BBC wording. |
| **Separation from analytical processing** | A BBC item never enters grouping, categorisation, ranking, the briefing, topic preferences, "first reported by", compare coverage, counts of publishers, the search index, or any model. It appears only in its own clearly labelled place ("From the BBC, shown as supplied"), never mixed into the main feed. The source's permissions for categorise, group and analyse stay at `pending`, and the build refuses to read the lane. No external AI processes BBC content. |
| **Refresh** | No faster than the project policy (60 minutes), or slower if question 5 says so. A failed fetch shows nothing and is not retried in the same session. |
| **Stop** | One switch turns the lane off and clears it at once. A stated BBC condition that the lane cannot meet closes the lane rather than relaxing the condition. |

## 4. What this would need in code (not started)

The existing reading-only path already holds items in memory and discards them. A pass-through lane would additionally need: an exact-as-supplied renderer that skips the excerpt shortening and the categorise and group steps; a build rule that excludes the lane from the snapshot, the search index, the briefing and the publisher count; and a test that a serialised result, the run record, the store and the snapshot contain none of the supplied wording. It would be a separate pull request, after Dream accepts the evidence. The category and search follow-up (pull request 52) already shows a reading-only item with its source and a "reading only" label and keeps nothing.

## 5. Decisions for Dream

1. Whether a private reader counts under the individual-use allowance (evidence question 1).
2. If yes, whether a title-and-link view counts as "not changed" (question 2).
3. Whether the lane is wanted at all, given that it adds no analysis and so offers less than the other sources. It is a convenience for reading the BBC alongside the rest, and can be left unbuilt without cost to the first EASA and RUSI collection.

The BBC is **not** on the route to the first permitted collection. EASA and RUSI are.
