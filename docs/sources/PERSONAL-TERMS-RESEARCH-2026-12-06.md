# Observable Personal: official-terms desk research, five sources (6 December 2026; revised the same evening after Dream's review)

**Status: research record. Nothing here is a permission, and no configuration or live permission is changed.** It was done by an AI reading publicly accessible pages through a search and page-summary tool on 6 December 2026. It is **not a legal opinion and not a cryptographically archived record**: the tool returns a summary, so "the page does not address X" means "not found in that reading". No feed was probed, no news was collected, no publisher was contacted and no acquisition tool was run. Real collection stays separately gated. This follows the form in `PERSONAL-EVIDENCE-BATCH-1.md` section 2.

**Revision note.** The first version used the word "ready" and the phrase "confirmed from an official offer" for what is only a desk reading, and it described optional purposes as supported without assessing `transient`, which the nine-purpose model requires for categorising, grouping and analysing. Both are corrected here. "Ready" is no longer used as a status for any source in this record.

## 0. Four things kept apart

| Layer | What it is | Where it lives | State for these five sources today |
|---|---|---|---|
| **A. Preliminary research conclusion** | What an official page appears to say, read through a summarising tool on 6 December 2026. Not archived, not hashed. | This document | Recorded below for ONS, Mongabay and RUSI. BBC and Guardian: official pages not retrievable, so no conclusion |
| **B. Recorded permission evidence** | A basis and clause **plus** an archived terms record (address, retrieval date, hash) or a granted written permission, as `rightEvidenced` in `src/sources/eligibility.mjs` requires. | The **Public** register (`config/sources.json`) for ONS and Mongabay (terms archived 28 November 2026); nothing in any Personal configuration | ONS and Mongabay: Public records exist. RUSI, BBC, Guardian: none. This desk research adds none. |
| **C. Runtime eligibility** | What the engine computes as effective for a purpose and a feature on an as-of date (`purposeState`, `featureStatus` in `src/personal/permissions.mjs`): confirmed, evidenced, not withdrawn or expired, with the scope limits (a retention limit for `store`, a character limit for `excerpt`). | Computed from a Personal configuration | **No Personal configuration exists** and the real home is not initialised: every purpose is `absent` and every feature unavailable, for every source |
| **D. Authorisation to collect real content** | A separate approval by Dream to read a real feed. | Dream's decision | **None given** |

Moving up a layer needs the layer before it, and none moves automatically. A preliminary conclusion (A) is not evidence (B); evidence is not eligibility (C) until a Personal configuration records it per purpose; eligibility is not authorisation to collect (D).

### 0.1 What "reading" means against the nine purposes

* **Reading is two purposes**, `read-display` and `fetch`. The feature "read headlines and links" needs `read-display`; "automatic refresh" needs both. The first thing a source could provide is therefore both of those, each evidenced, not one "reading" flag.
* **`transient` is a separate purpose** (necessary in-memory processing). Showing a fetched headline does not need it. **Categorising, grouping and analysing each need it as well as their own purpose.** A source whose `transient` is pending can therefore be read, but cannot be categorised, grouped or analysed, even if `categorise`, `group` and `analyse` were individually confirmed. The first version of this record said ONS supported those purposes without assessing `transient`; that was incomplete.
* **`store` is only effective with a retention limit** on its evidence (or a recorded `defaultRetentionPermitted`, which allows the 14-day project default): the OGL and Creative Commons texts state none, so `store` would not be effective even if confirmed. **`excerpt` is only effective with a recorded character limit.** No source has either assessed.
* **Public evidence is reused only by explicit, per-purpose assessment** (`reusePublicEvidence`: headline to `read-display`, fetch to `fetch`, excerpt to `excerpt`, analyse to `categorise` and `analyse`, group to `group`, images to `images`). **`store` and `transient` are never inherited.** No such assessment has been written for any source, so nothing flows from the Public register to Personal today.

## Provenance rule applied

Only the publisher's own pages count. Mirrors, web archives and third-party reproductions of terms are listed where seen, labelled, and **not relied on**.

## 1. Office for National Statistics (ONS)

* **Official pages read:** `https://www.ons.gov.uk/help/terms-conditions` ("Last updated: 8 May 2026", read 6 December 2026); the Open Government Licence v3.0 page (`https://nationalarchives.gov.uk/doc/open-government-licence/`, a search excerpt only today); ONS geography licence page (`https://www.ons.gov.uk/methodology/geography/licences`, excerpt).
* **Clauses (paraphrased):** most ONS content is Crown copyright, published under the OGL, subject to the UK Government Licensing Framework; some content is exempt; third-party photos, illustrations and videos are not covered and need the rights holder's permission. The page says ONS makes most content available through feeds and that third-party sites using them may hold edited copies ONS does not control. It does not address scraping or automated retrieval directly but refers to a separate **Fair use policy** that was not read. Lawful use is required. Links are welcome; permission is asked before implying endorsement. The OGL's default attribution is "Contains public sector information licensed under the Open Government Licence v3.0" unless the provider gives its own; the geography page gives "Source: Office for National Statistics licensed under the Open Government Licence v.3.0".
* **A. Preliminary conclusion:** the page appears to offer feeds and to license reuse and adaptation of text under the OGL. This points towards `read-display` and `fetch`, and is consistent with a wider reading for text purposes; `images` is open (third-party images are exempt); the Fair use policy's request-rate rules are unread, so `minRefreshMinutes` has no evidence-based value yet.
* **B. Recorded evidence:** the **Public** register holds `ons` with terms archived 28 November 2026 (hash on file) and `fetch`, `headline`, `excerpt`, `analyse` and `group` confirmed on an open-licence basis; `images` pending. This is Public evidence. It is not a Personal permission.
* **C. Runtime eligibility today:** none. No Personal configuration exists. If one were written, each purpose it names would need its own assessment: reuse of the Public record for `read-display`, `fetch`, `excerpt`, `categorise`, `analyse` and `group` by explicit `reusePublicEvidence`; **`transient` and `store` have no Public record to reuse and need their own Personal evidence**; `store` also needs a retention limit; `excerpt` a character limit.
* **D. Collection authorisation:** none.
* **Conditions to carry:** the attribution statement; no implied endorsement; a conservative refresh interval until the Fair use policy is read.
* **Open questions:** the ONS Fair use policy (read the official page next); `transient` and `store` evidence; `images`.

## 2. Mongabay

* **Official pages read:** `https://news.mongabay.com/copyright/creative-commons/` (read 6 December 2026); site terms `https://news.mongabay.com/terms/` (search excerpt only); feed listing `https://news.mongabay.com/topics` (Mongabay itself lists XML feeds there, excerpt).
* **Clauses (paraphrased):** articles are published under CC BY-ND 4.0; a republisher credits the author and Mongabay and links to the specific article; the no-derivatives term bars translating or editing except for time, place or basic style; the material may not be sold separately or placed behind a paywall or registration; photos credited to Mongabay or its author may be used unchanged with their caption, other photographers' images need their permission. The page says nothing about feeds, excerpts, summaries, automated use or private use and points such questions to its rights address. The site terms are a separate document and, in the excerpt seen, restrict use of site material on other sites beyond the licence page; that tension was not resolved.
* **A point to re-check on the page itself:** the summary of the licence page said headlines "should be rewritten". That sits oddly with no-derivatives and may be a summary error; read the sentence directly before relying on it.
* **A. Preliminary conclusion:** Mongabay lists XML feeds, which points towards `read-display` and `fetch`. `categorise`, `group` and `analyse` produce no republished or shared adaptation and so appear compatible with a no-derivatives licence when done privately; that is a reading of the licence, not legal advice, and rests on general knowledge of CC's published position that was not re-read. `excerpt` is open; `images` are not permitted for third-party images and, for Mongabay's own, only unchanged with their caption.
* **B. Recorded evidence:** the **Public** register holds `mongabay` with terms archived 28 November 2026 (hash on file) and `fetch`, `headline`, `analyse` and `group` confirmed (basis recorded as open-licence or published-guidelines); `excerpt` pending; `images` not permitted. The Public record's `analyse` and `group` clauses are Public assessments and were not made for private reading; the desk reading above is not a substitute for a Personal assessment.
* **C. Runtime eligibility today:** none. As for ONS: reuse only by explicit per-purpose assessment; `transient` and `store` need their own evidence; `store` needs a retention limit, `excerpt` a character limit.
* **D. Collection authorisation:** none.
* **Conditions to carry:** credit author and Mongabay; link to the article; no alteration of displayed article text; nothing sold or paywalled.
* **Open questions:** the page's "headlines should be rewritten" sentence; the site terms against the licence page; CC legal code or FAQ on private analysis.

## 3. RUSI

* **Official page read:** `https://rusi.org/rusi-rss-feeds` (read 6 December 2026; the only date on it is "Copyright 2026").
* **Clauses (paraphrased, in the page's order):** the feeds are offered to any individual user or non-profit organisation; use must be non-commercial, with commercial use raised with the RUSI web address; use is limited to platforms that provide a working link showing the headline and linking back to RUSI.org; RUSI must be credited as the source; accessing the service indicates agreement. Modification and storage are not addressed. RUSI may discontinue the service at any time and may ask that any specific use stop.
* **A. Preliminary conclusion:** the page appears to offer the feeds to individual users for reader use under the stated conditions, which points towards `read-display` and `fetch` only. Nothing is said about `transient`, `store`, `excerpt`, `categorise`, `group`, `analyse` or `images`: each is open, neither permitted nor prohibited.
* **B. Recorded evidence:** **none.** RUSI is not in the Public register and the page was read, not archived or hashed.
* **C. Runtime eligibility today:** none. For anything to be effective the page would first have to be archived with a hash and a Personal configuration written with a basis and clause per purpose.
* **D. Collection authorisation:** none.
* **Conditions to carry:** non-commercial; a working headline link back to RUSI.org; credit RUSI; stop on request (a source disabled at once if asked, which the permission model already does).
* **Open questions:** whether private storage, grouping and analysis count as "reader use"; archiving the page.

## 4. BBC News

* **Official pages:** the BBC's current terms and RSS pages **could not be retrieved with the available tools** on 6 December 2026. Search returned only third-party copies.
* **Seen but not relied on (not evidence):** a page at `bbctodays.pages.dev` that reproduces "Can I use BBC content?" with an "Updated: 28 July 2025" line but carries build and preview elements, so it is evidently a preview or staging copy, not bbc.co.uk; web-archive copies of BBC terms pages from 2016 and 2020; a 2010s-era news item about the BBC opening RSS syndication. The preview page's wording says metadata and anything taken "to do computer analysis" or to train AI needs BBC permission, and that RSS on a website or social account is allowed only with the feed unaltered, BBC branding kept and a prominent BBC News credit and link. If that is what the BBC's real page says, it bears on `categorise`, `group`, `analyse` and `store`, and on how a reader may present BBC items.
* **A. Preliminary conclusion:** **none.** Whether the current official page offers the feeds for a private reader was not established.
* **B. Recorded evidence:** none (`bbc-news` is `terms-unverified` in `config/source-candidates.json`).
* **C. Runtime eligibility today:** none.
* **D. Collection authorisation:** none.
* **Next step (manual, no contact):** Dream opens `bbc.co.uk/usingthebbc/terms` and the "Can I use BBC content?" explainer in his own browser and reads the RSS and metadata sections against the preview page's wording; the findings go into this record. Until then BBC News is pending, and a reading of it would be headline and link only, with no categorisation or grouping of BBC text.

## 5. The Guardian

* **Official pages:** theguardian.com's own terms of service, feeds help page and Open Licence Terms **could not be retrieved with the available tools**. The Open Licence Terms address was found as a reference only (`https://www.theguardian.com/info/2022/nov/01/open-licence-terms`).
* **Seen but not relied on (not evidence):** a Wasmer-hosted copy of the Guardian's terms of service whose wording limits the site and content to personal, non-commercial use and refers other uses to licensing or the Open Licence Terms; UNT web-archive copies (2012, 2014) of the RSS help page, which says using the feeds is deemed acceptance of the site terms; a third-party (inkl) reproduction of the Open Platform terms that suggests limits on machine use and text mining.
* **A. Preliminary conclusion:** **none.** If the real terms match the copy, personal reading of feeds might fall inside "personal and non-commercial use"; that is a hypothesis about a page not read.
* **B. Recorded evidence:** none (`the-guardian` in the Public register has every text purpose `pending`, its terms archive pending and written permission `to-send`).
* **C. Runtime eligibility today:** none.
* **D. Collection authorisation:** none.
* **Next step (manual, no contact):** Dream reads the Guardian's terms of service and Open Licence Terms in his browser; the clauses are transcribed here. Pending.

## 6. Summary

| Source | A. Preliminary conclusion (desk reading, not archived) | B. Recorded permission evidence | C. Runtime eligibility today | D. Collection authorised |
|---|---|---|---|---|
| ONS | feeds and OGL text reuse appear offered; Fair use policy unread; images open | Public register: terms archived, five text rights confirmed (Public only) | none (no Personal configuration) | no |
| Mongabay | feeds listed; private analysis plausible under CC BY-ND (not legal advice); excerpt, images open | Public register: terms archived; fetch, headline, analyse, group confirmed (Public only) | none | no |
| RUSI | feeds offered to individuals for reader use, non-commercial with link and credit; everything else unaddressed | none | none | no |
| BBC News | none (official page not retrieved) | none | none | no |
| The Guardian | none (official page not retrieved) | none (Public: all pending) | none | no |

For every source, **`transient` and `store` have no evidence anywhere**, so categorising, grouping, analysing and keeping items are unavailable regardless of what the desk reading suggests; the reader would work from the live feed only, which is how the permission model already treats a pending purpose. The two general-news sources a reader most wants, the BBC and the Guardian, are the two whose official terms could not be read; that is a research-tool limit, not a finding against either publisher.

## 7. Corrections to the first evidence batch

* **NASA.** The batch described NASA as having its text rights "pending under the existing hold". The documentary hold was **removed on 2 December 2026** in the same change that narrowed NASA's Public text rights to **pending** (`HOLDS.md`). NASA's *Public* republication text rights are therefore **pending, not held**. NASA's *Personal* permissions are a separate question and can be investigated on their own terms, independently of that Public status.
* **RAF.** The batch tied RAF news to the GOV.UK exclusion. That exclusion (`GOVUK-MOD-DECISION.md`) concerns Public use of GOV.UK content and is not reopened. The RAF's **Personal** permissions can be investigated independently of Public republication or the GOV.UK exclusion; a Personal finding is not a Public permission, and no MOD or publisher contact is authorised.
* **Vocabulary.** In `PERSONAL-SOURCE-EVIDENCE-PLAN.md`, "Ready" means evidence on file supports the stated tier and "Desk-supported" means an official page was read but not archived. Under that key RUSI is **Desk-supported**, not Ready; ONS and Mongabay are Ready only in the sense that Public evidence is on file. Neither word is a Personal permission state.
