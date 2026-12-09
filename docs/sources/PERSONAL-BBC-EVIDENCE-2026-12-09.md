# BBC supplementary evidence: record and reading (9 December 2026)

**Status: evidence record and assessment. Nothing is activated, collected or requested.** The PDFs are held in the private evidence repository (desk pull request 9, `evidence/manual-archives/2026-12-09-bbc-evidence/`), unchanged. This public record holds hashes, addresses and findings only, and no publisher document. Short quotations are kept under fifteen words.

## 1. The archive, verified independently

| File | Pages | PDF created (UTC) | Original requested address (owner-confirmed) | SHA-256 (verified) |
|---|---|---|---|---|
| `BBC-RSS-Guidance.pdf` | 3 | 9 Dec 2026 20:51:45 | `https://www.bbc.co.uk/news/10628494` | `b9def59b8b2653f7eb0501828873d1a3e1730f93ce00e8d15d377217e4eda2fd` |
| `BBC-Content-Use-Guidance.pdf` | 5 | 9 Dec 2026 20:52:08 | `https://www.bbc.co.uk/usingthebbc/terms/can-i-use-bbc-content#caniusebbcmetadataandrssfeeds` | `c8d963c4b93c8aae3388b57b3d448bb64f6eea39ece2469daa85f1956cf4fed2` |

Both hashes match the owner's manifest. Eight pages in all. Final browser addresses after any redirect were not recorded and remain unknown. The owner's manifest held a personal filesystem path and is not stored anywhere; the private copy has a path-free manifest.

**Link annotations, read independently from the PDF (pypdf), `BBC-RSS-Guidance.pdf` page 3:** `http://feeds.bbci.co.uk/news/rss.xml?edition=uk`, `?edition=us`, `?edition=int` (the "UK", "US & Canada" and "Rest of the world" Top Stories links), and the "Terms of Use" link `https://www.bbc.co.uk/terms/additional_rss.shtml`. On `BBC-Content-Use-Guidance.pdf` page 4, the RSS set-up link is `https://www.bbc.co.uk/news/10628494` (the archived RSS page) and the business link is `.../can-i-use-bbc-content-for-my-business/`. These are archived **HTTP** addresses, not checked endpoints. No address is substituted and none was requested.

## 2. What the documents establish

**RSS guidance (dated 10 January 2011, still linked from the 2025 page).** Page 1 names a modern browser, a web-based news reader and a **desktop news reader** (downloadable software installed on a computer) as ways to read BBC News feeds, and explains subscribing to a feed by pasting its address into a reader. Page 2 covers display on a person's own website: the proper format and attribution are required, attribution reads "BBC News" or "bbc.co.uk/news", and no BBC logo or other trademark may be used. The BBC reserves the right to prevent distribution, and refers to its Terms of Use.

**"Can I use BBC content?" (updated 28 July 2025).**

* Page 1 (continuing on 2): permission is needed for content, logos and branding, metadata, and anything plucked from BBC services to develop or train AI or **to do computer analysis**.
* Page 4, "For people": metadata may not be plucked from BBC content or RSS feeds. A person may add the BBC News RSS feed to a website or social media account provided the feed is not changed and no BBC branding or logo is removed; BBC News is credited with text and a hyperlink, prominently nearby; and no BBC branding is added beyond any already embedded in the feed.
* Page 4, "For business": a metadata licence is needed, and business use of feeds needs permission and may carry a fee.

**Read with the previously archived Terms of Use (v1.8, 19 September 2022):** the same rules appear in its section 15, and its section 8 requires permission for metadata and computer analysis. The new pages add the one thing that was missing: the BBC's own description of individual feed reading in a news reader, which the current guidance still links to.

## 3. Assessment

* **Conventional private RSS reading** (one person, in a reader on their own computer, feed shown as supplied, linked back to the BBC) now has a strong basis: it is the use the RSS page describes. It is an individual, non-commercial use, not a business one.
* **Not established, and not to be inferred:** storage of BBC wording, aggregation into Observable's own news pages, categorisation, grouping, ranking, search indexing, analysis of any kind, or any use of BBC content with AI. "Computer analysis" needs permission; "plucking metadata" is not allowed. So the BBC can only be a **pass-through reading lane**, apart from Observable's analytical pipeline.
* **"Do not change the feed"** is written for display on a website, but it is the closest stated rule, and a reader that rewrites, reorders, trims or re-brands items would plainly breach its intent. The design (in `PERSONAL-BBC-PASS-THROUGH-PROPOSAL.md`) therefore shows items as supplied and does **not** assume that a title-only view satisfies it.
* **Branding.** No BBC logo is added; any branding already embedded in the feed is not removed. Showing an embedded image would mean loading it from the BBC's servers (see the design for the conflict with Observable's no-remote-assets rule).

## 4. `additional_rss.shtml`: is it an unresolved applicable condition?

The 2011 RSS page sends readers to "our Terms of Use for full details" through `https://www.bbc.co.uk/terms/additional_rss.shtml`, an older address. **Assessment: not a genuinely unresolved condition for private reading, so no further manual archive is proposed now.** Reasons: (a) the current, dated guidance (28 July 2025) is the BBC's specific statement on RSS use, and its own terms link goes to the current Terms of Use, which is archived; (b) the older link is the "full details" reference of a 2011 page, and the current Terms of Use (2022) is the BBC's present statement of those terms; (c) nothing in either archived page suggests a separate condition beyond what the current terms and guidance state. **Residual uncertainty, stated plainly:** whether the old address still serves its own text or now redirects to the current terms is unknown, and was not checked. If Dream wants certainty, one manual archive of that address would settle it; it is not needed for a decision on private reading.

## 5. Identification and contact

Neither BBC page states a user-agent, bot-identification, rate or contact requirement for individual reading. The business address seen in the earlier capture is not used.
