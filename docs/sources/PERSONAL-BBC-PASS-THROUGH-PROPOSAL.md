# Observable Personal: BBC pass-through lane (design proposal, 9 December 2026)

**Status: design proposal only. Nothing is implemented, nothing is activated, no request is made to the BBC.** This is not a permission and not a configuration. Dream will review and archive the BBC pages by hand (section 2); this document does not depend on any retrieval by the project and asks for none. The BBC stays `not enabled` in every configuration until the evidence below is in and Dream decides.

## 1. What the archived terms say, and what they leave open

From the archived Terms of Use (v1.8, page updated 19 September 2022; archive record, `BBC-Terms-of-Use.pdf`):

* The terms treat RSS feeds and metadata as part of the BBC's services and content.
* Permission is needed for metadata, for anything taken from the services to train or develop AI, and for computer analysis.
* For individuals (section 15): do not take metadata out of content or RSS feeds; but a person may add the BBC News RSS feed to their own website or social account if the feed is **not changed**, **branding is not removed**, and the BBC is **credited** ("BBC News", with a link) prominently nearby.
* For business: a metadata licence is needed, and business use of RSS needs permission and may carry a fee.

Left open by the archive: the two section 15 instructions look inconsistent, the text speaks of a website or social account rather than a private reader, and the BBC pages the terms point to (the RSS guidance page, and the "Can I use BBC content?" page with its metadata and RSS section) are **not archived**. A link to the second was seen inside the BBC capture; it was not read.

## 2. Minimum outstanding evidence: the exact pages, taken from the archived terms

The addresses below are **hyperlink destinations stored inside the archived `BBC-Terms-of-Use.pdf`** (read from the PDF's link annotations, with the page of the PDF where each sits). **No page was requested by the project, and none will be.** Dream reviews and archives the pages by hand; the project does not fetch them, obtain credentials or integrate BBC content in any way.

### 2.1 Pages to review and archive (required)

| # | Exact address (as stored in the archive) | Where it is linked in the terms | Questions the page must answer |
|---|---|---|---|
| 1 | `https://www.bbc.co.uk/news/10628494` | PDF page 10, section 15(a): "Read about how to set up a BBC News RSS feed here" | (a) May an individual use a BBC News feed in a **private reader** for personal, non-commercial reading, or does "your own website or social media account" mean only a published page? (b) What does "not changed" require: title, description and link all as supplied, or may a title-and-link view be shown? (c) The exact credit wording and where it must appear; is the BBC logo or any branding required, or only the text credit? (d) Any stated limits on refresh rate, automated retrieval or request identification; the feed addresses and their host. (e) Anything that treats non-web use differently. |
| 2 | `https://www.bbc.co.uk/usingthebbc/terms/can-i-use-bbc-content` , section anchor `#caniusebbcmetadataandrssfeeds` | PDF page 7, section 8: "For metadata and RSS feeds, read this". The archived link ends with the anchor followed by a stray `?` | (a) What exactly does "plucking metadata from RSS feeds" forbid: reading dates, categories or identifiers to sort, group or filter? Is ordering by the feed's own order allowed? (b) How does this reconcile with the allowance for adding the BBC News feed to a site? (c) Whether a private, non-commercial reader is an "individual" case or a business one. (d) What counts as "computer analysis" needing permission. |

### 2.2 Pages that would help but are not required to settle the first question (optional)

| # | Exact address | Where linked | Question |
|---|---|---|---|
| 3 | `http://www.bbc.co.uk/usingthebbc/terms/can-i-use-bbc-content-for-my-business/` | PDF pages 7, 10 and 17 | Only to confirm where the line falls between an individual and a business use, and what the metadata licence covers. Not needed if page 2 answers it. |
| 4 | `http://www.bbc.co.uk/branding` | PDF page 6, section 8(a) | Only if page 1 says branding must appear: what the BBC regards as its logo and branding. |
| 5 | `https://www.bbc.co.uk/usingthebbc/privacy/` | PDF pages 1, 11, 12, 15 and 19 | Only to see what the BBC records about a feed request, for the privacy line of the design. |

Seen in the archive and **not to be used:** the business-enquiries email address on PDF page 10 (for business feed use). The project does not write to the BBC, and Dream's review does not require it to.

Note on the supplied capture address: the terms were supplied as `https://www.bbc.co.uk/usingthebbc/terms/`, and the capture's own links suggest `.../terms-of-use/` as the final address; owner confirmation is a separate step (archive record, section 7).

### 2.3 The one decision each page settles

* Pages 1 and 2 together decide whether a pass-through lane is possible at all, and whether it can show a title-and-link view or must show the full supplied item. If they do not answer these questions, the answer is "not settled" and the lane is not built.
* Whether the fetch of the feed itself is permitted for a private reader is the fetch permission, and stays `not addressed` until page 1 answers it.

## 3. Proposed shape, assuming the evidence allows a private reader

A **separate lane**, not a source in the ordinary pipeline. The assessment below is the design the lane would have to meet.

| Concern | Design |
|---|---|
| **Feed preservation** | Items are shown as the feed supplied them: title, description (if page 1, question (b) requires it) and link, in the supplied order, with no clipping, rewriting, merging, translation or deduplication. If page 1, question (b) allows a shorter view, the shortened view is exactly title and link, not a rewrite. Nothing is added to a BBC item. |
| **Branding** | Nothing identifying the BBC is removed, recoloured or restyled. If page 1, question (c) requires the BBC's mark, it appears; the lane never imitates the BBC's design and uses no BBC typography. |
| **Attribution** | "BBC News", with a link to the BBC, in a visible block directly next to the items, on every page that shows them. Not a footer, not a tooltip. Exact wording from page 1, question (c). |
| **Metadata handling** | Read only to display. No dates, categories, identifiers, tags or authors are extracted, indexed, sorted on, filtered on or stored as separate fields. If page 2, question (a) forbids even ordering, the lane shows the feed in its supplied order and nothing else. |
| **Privacy** | One outbound request to the feed address from the person's own computer. No cookies, no credentials, no personal data in the request, no reading history recorded for BBC items, no third-party service. The request identifies the program only as the approved identifier policy allows. |
| **Retention** | Memory only, for the session. Nothing is written to the store, the run record, the health file, the snapshot, the search index or a log. Gone when the program stops or the permission changes. This is the reading-only hand-over contract of pull request 50 (tests P5A-77 onward). A saved link keeps the link and the person's own note, never BBC wording. |
| **Separation from analytical processing** | A BBC item never enters grouping, categorisation, ranking, the briefing, topic preferences, "first reported by", compare coverage, counts of publishers, the search index, or any model. It appears only in its own clearly labelled place ("From the BBC, shown as supplied"), never mixed into the main feed. The source's permissions for categorise, group and analyse stay at `pending`, and the build refuses to read the lane. No external AI processes BBC content. |
| **Refresh** | No faster than the project policy (60 minutes), or slower if page 1, question (d) says so. A failed fetch shows nothing and is not retried in the same session. |
| **Stop** | One switch turns the lane off and clears it at once. A stated BBC condition that the lane cannot meet closes the lane rather than relaxing the condition. |

## 4. What this would need in code (not started)

The existing reading-only path already holds items in memory and discards them. A pass-through lane would additionally need: an exact-as-supplied renderer that skips the excerpt shortening and the categorise and group steps; a build rule that excludes the lane from the snapshot, the search index, the briefing and the publisher count; and a test that a serialised result, the run record, the store and the snapshot contain none of the supplied wording. It would be a separate pull request, after Dream accepts the evidence. The category and search follow-up (pull request 52) already shows a reading-only item with its source and a "reading only" label and keeps nothing.

## 5. Status and decisions for Dream

Dream's position (9 December): the narrow BBC reading lane **remains wanted** as a potential route towards broader general-news coverage. It stays a design proposal only until the evidence above is in. Nothing is implemented, no BBC page is requested by the project, no credentials are sought, and BBC content is not integrated into the analytical pipeline.

1. After pages 1 and 2 are reviewed: whether a private reader counts under the individual-use allowance (page 1, question a; page 2, question c).
2. If yes: whether a title-and-link view counts as "not changed" (page 1, question b).
3. Whether the lane's cost is worth its benefit once the answers are known; it adds no analysis, so it offers coverage rather than intelligence.

The BBC is **not** on the route to the first permitted collection. RUSI is (see `PERSONAL-RUSI-FIRST-COLLECTION-OPTION.md`), and EASA follows its own gates.
