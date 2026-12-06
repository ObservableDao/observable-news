# Observable Personal: official-terms desk research, five sources (6 December 2026)

**Status: research record. Nothing here is a permission, and no configuration or live permission is changed.** It was done by an AI reading publicly accessible pages through a search and page-summary tool on 6 December 2026. It is **not a legal opinion and not a cryptographically archived record**: the tool returns a summary, so "the page does not address X" means "not found in that reading". No feed was probed, no news was collected, no publisher was contacted and no acquisition tool was run. Real collection stays separately gated. This follows the form in `PERSONAL-EVIDENCE-BATCH-1.md` section 2.

**How each source is read.** Ordinary personal reading (`read-display`, `fetch`: a person's own reader retrieving a feed and showing headlines and links to that person) is kept apart from the optional purposes (`transient`, `store`, `excerpt`, `categorise`, `group`, `analyse`, `images`). A page that does not address a purpose leaves it **pending**, never confirmed and never prohibited. A publisher's silence on public republication is not evidence about private reading.

**Provenance rule applied.** Only the publisher's own pages count as evidence. Mirrors, web archives and third-party reproductions of terms are listed where they were seen, labelled as such, and **not relied on**.

## 1. Office for National Statistics (ONS)

* **Official pages read:** `https://www.ons.gov.uk/help/terms-conditions` ("Last updated: 8 May 2026", read 6 December 2026); the Open Government Licence v3.0 page (`https://nationalarchives.gov.uk/doc/open-government-licence/`, seen as a search excerpt only today; the full licence text is in the register's earlier verified record and was not re-read); ONS geography licence page (`https://www.ons.gov.uk/methodology/geography/licences`, excerpt).
* **Clauses (paraphrased):** most ONS content is Crown copyright, published under the OGL, and reproduction is subject to the OGL and the UK Government Licensing Framework; some content is exempt; third-party photos, illustrations and videos are not covered by the OGL and need the rights holder's permission. The page says ONS makes most content available through feeds, and that third-party sites using them may hold edited copies that ONS does not control. It does not address scraping or automated retrieval directly, but it refers to a separate **Fair use policy** whose contents are not on that page and were not read. Lawful use is required (no denial of service, no unauthorised access). It welcomes links, and asks for permission before a site says it is associated with or endorsed by ONS. The OGL's default attribution is "Contains public sector information licensed under the Open Government Licence v3.0" unless the provider gives its own; ONS's geography page gives "Source: Office for National Statistics licensed under the Open Government Licence v.3.0".
* **Ordinary reading:** confirmed from an official offer (feeds, OGL).
* **Optional purposes:** `store`, `excerpt`, `categorise`, `group`, `analyse`: supported by the OGL, which permits adaptation and which the register already holds as verified; `images`: **pending** (third-party images are exempt from the OGL; ONS-made charts are a separate question).
* **Conditions:** attribution statement above; no implied endorsement; the Fair use policy's request-rate rules are unread, so keep a conservative `minRefreshMinutes` until it is read.
* **Open question:** contents of the ONS Fair use policy (read the official page next).
* **Conclusion:** ready for reading and the stated optional purposes (text only); images pending.

## 2. Mongabay

* **Official pages read:** `https://news.mongabay.com/copyright/creative-commons/` (read 6 December 2026); site terms `https://news.mongabay.com/terms/` (search excerpt only); feed listing `https://news.mongabay.com/topics` (Mongabay itself lists XML feeds there, excerpt).
* **Clauses (paraphrased):** articles are published under Creative Commons Attribution-NoDerivatives 4.0 (CC BY-ND 4.0); a republisher credits the author and Mongabay and links to the specific article, not the homepage; the no-derivatives term bars translating or editing except for time, place or basic style; pages with advertising are fine, but the material may not be sold separately or placed behind a paywall or registration; photos credited to Mongabay or its author may be used unchanged with their caption, other photographers' images need their permission. The page says nothing about feeds, excerpts, summaries, automated use or private use, and points such questions to its rights address. The site terms are a separate document and, in the excerpt seen, restrict use of site material on other sites or networked environments beyond what the licence page grants; that tension was not resolved.
* **A point to re-check on the page itself:** the summary of the licence page said headlines "should be rewritten". That sits oddly with no-derivatives and may be a summary error; read the sentence directly before relying on or ignoring it.
* **Ordinary reading:** confirmed from an official offer (published XML feeds).
* **Optional purposes:** `categorise`, `group`, `analyse` produce no republished or shared adaptation and so appear compatible with a no-derivatives licence when done privately; that is a reading of the licence, **not legal advice**, and rests on general knowledge of CC's published position that was not re-read today, so it stays **pending** until the CC legal code or FAQ is read. `excerpt` (showing part of an article): **pending**. `store`: pending the same reading. `images`: **not permitted** by this page for third-party images; Mongabay's own images only unchanged with caption: treat as pending.
* **Conditions:** credit author and Mongabay; link to the article; no alteration of displayed article text; nothing sold or paywalled.
* **Conclusion:** ready for reading (headline and link, attributed); every optional purpose pending.

## 3. RUSI

* **Official page read:** `https://rusi.org/rusi-rss-feeds` (read 6 December 2026; the only date on it is "Copyright 2026").
* **Clauses (paraphrased, in the page's order):** the feeds are offered to any individual user or non-profit organisation; use must be non-commercial, with commercial use to be raised with the RUSI web address; use is limited to platforms that provide a working link showing the headline and linking back to RUSI.org; RUSI must be credited as the source; accessing the service indicates agreement. Modification and storage are not addressed. RUSI may discontinue the service at any time and may ask that any specific use stop.
* **Ordinary reading:** confirmed from an official offer to individual users for RSS-reader use.
* **Optional purposes:** none is addressed: `transient`, `store`, `excerpt`, `categorise`, `group`, `analyse`, `images` all **pending**.
* **Conditions:** non-commercial; a working headline link back to RUSI.org; credit RUSI; stop on request. The reader must be able to disable a source at once if asked (already the permission model's behaviour).
* **Conclusion:** ready for reading (headline, link, credit); everything else pending.

## 4. BBC News

* **Official pages:** the BBC's current terms and RSS pages **could not be retrieved with the available tools** on 6 December 2026. Search returned only third-party copies.
* **Seen but not relied on (not evidence):** a page at `bbctodays.pages.dev` that reproduces "Can I use BBC content?" with an "Updated: 28 July 2025" line but carries build and preview elements, so it is evidently a preview or staging copy, not bbc.co.uk; web-archive copies of BBC terms pages from 2016 and 2020; a 2010s-era news item about the BBC opening RSS syndication. The preview page's wording says metadata and anything taken "to do computer analysis" or to train AI needs BBC permission, and that RSS on a website or social account is allowed only with the feed unaltered, BBC branding kept and a prominent BBC News credit and link. If that is what the BBC's real page says, it bears directly on `categorise`, `group`, `analyse` and `store`, and on how a reader may present BBC items.
* **Ordinary reading:** **not established** from an official page today. The BBC has long published RSS feeds; whether the current page offers them for a private reader was not confirmed.
* **Optional purposes:** all pending, and likely restricted if the preview page matches the real one.
* **Next step (manual, no contact):** Dream opens `bbc.co.uk/usingthebbc/terms` and the "Can I use BBC content?" explainer in his own browser and reads the RSS and metadata sections against the preview page's wording; the findings go into this record.
* **Conclusion:** pending. Until read, BBC News is not marked ready, and any reading of it would be feed headline and link only, with no categorisation or grouping of BBC text.

## 5. The Guardian

* **Official pages:** theguardian.com's own terms of service, feeds help page and Open Licence Terms **could not be retrieved with the available tools**. The Open Licence Terms address was found as a reference only (`https://www.theguardian.com/info/2022/nov/01/open-licence-terms`).
* **Seen but not relied on (not evidence):** a Wasmer-hosted copy of the Guardian's terms of service whose wording limits the Guardian site and content to personal, non-commercial use and refers other uses to licensing or the Open Licence Terms; UNT web-archive copies (2012, 2014) of the Guardian's RSS help page, which says using the feeds is deemed acceptance of the site terms; a third-party (inkl) reproduction of the Open Platform terms.
* **Ordinary reading:** **not established** from an official page today. If the real terms match the copy, personal reading of feeds falls inside "personal and non-commercial use".
* **Optional purposes:** all pending; the copied Open Platform wording suggests limits on machine use and text mining that must be read at source before any analytic purpose is considered.
* **Next step (manual, no contact):** Dream reads the Guardian's terms of service and Open Licence Terms in his browser; the clauses are transcribed here.
* **Conclusion:** pending; not marked ready.

## 6. Summary and what the research changes

| Source | Ordinary reading | Optional purposes | Position |
|---|---|---|---|
| ONS | confirmed (OGL, feeds) | text purposes supported; images pending; Fair use policy unread | ready |
| Mongabay | confirmed (published feeds) | all pending; images not for third parties | ready for reading only |
| RUSI | confirmed (feeds offered to individuals, non-commercial, link and credit) | all pending | ready for reading only |
| BBC News | not established | pending, likely restricted | pending |
| The Guardian | not established | pending | pending |

The two general-news sources a reader most wants, the BBC and the Guardian, are the two whose official terms could not be read today. That is a research-tool limit, not a finding against either publisher. Where a record says "pending", the Personal permission model already behaves correctly: the reader works from the live feed only and does not store, excerpt or analyse that text.

## 7. Corrections to the first evidence batch

* **NASA.** The batch described NASA as having its text rights "pending under the existing hold". The documentary hold was **removed on 2 December 2026** in the same change that narrowed NASA's Public text rights to **pending** (`HOLDS.md`). NASA's *Public* republication text rights are therefore **pending, not held**. NASA's *Personal* permissions are a separate question and can be investigated on their own terms (private reading and the optional purposes), independently of that Public status.
* **RAF.** The batch tied RAF news to the GOV.UK exclusion. That exclusion (`GOVUK-MOD-DECISION.md`) concerns Public use of GOV.UK content and is not reopened. The RAF's **Personal** permissions can be investigated independently of Public republication or the GOV.UK exclusion; a Personal finding is not a Public permission, and no MOD or publisher contact is authorised.
