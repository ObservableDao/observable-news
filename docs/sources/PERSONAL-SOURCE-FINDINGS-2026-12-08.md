# Observable Personal: findings from the nine archived documents (8 December 2026)

**Status: layer A reading of layer B evidence, for Dream's review.** It grants nothing and changes no configuration. Evidence is in `PERSONAL-EVIDENCE-ARCHIVE-2026-12-08.md`. The readings below were made from the extracted text of the PDFs by Claude (tool-assisted, with no lawyer's review). Each source separates what the document **directly says** from **interpretation** of how it applies to Observable Personal, a free, non-commercial reader that runs on one person's computer, keeps nothing public and shows no advertising. Publisher wording is paraphrased; quotations are short and limited to one per source.

## 0. How to read the nine-purpose tables

The nine purposes are the ones in `src/personal/permissions.mjs`. Each is assessed on its own. **A specific restriction, or a third party's rights, overrides a general grant.** "Not addressed" is never read as permission.

| Mark | Meaning |
|---|---|
| **D** | Directly supported by wording in the archived document |
| **I** | Supported only by interpretation. Proposed as `pending` until Dream decides |
| **N** | Not addressed by the archived documents. Proposed as `pending` (absent) |
| **R** | Restricted or reserved by the publisher: permission needed |

The four records stay separate, as in `P5-READINESS-PLAN.md`: **(A/B)** what the publisher's document says; **project limits** this project imposes on itself (section 10); **(C) runtime eligibility** computed from the configuration; **(D) collection authorisation**, a single-use approval of one exact run plan. Nothing in this document is a collection authorisation.

## 1. EASA (European Union Aviation Safety Agency): strongest candidate

**Directly said** (Copyright page, RSS page).
* Reproduction is authorised provided the source is acknowledged, save where otherwise stated.
* Where prior permission must be obtained for textual or multimedia information (sound, images, software), that permission replaces the general authorisation and sets out any limits.
* The RSS page describes RSS as machine-readable, invites people to subscribe through a browser or "news reader" application, and lists feeds by content type (news, press releases, events, calls for tender, document-library categories, research reports, general publications, suspected unapproved parts).
* The disclaimer says the content is not necessarily complete, accurate or up to date, and that it is not an Official Publication except for documents published as such.
* Neither page mentions rate limits, a bot or crawler policy, robots rules, a user-agent requirement, text-and-data-mining or AI.

**Interpretation.**
* "Reproduction authorised with source acknowledged" is the closest thing in the whole archive to a general grant. It plausibly covers display, keeping a copy and a short excerpt, each with an acknowledgement of EASA.
* The invitation to use news-reader software supports automatic retrieval of the feeds by a reader. It is not an express statement about automated tools, and no `robots.txt` was archived.
* "Save where otherwise stated" means the general grant can be narrowed per item. The document-library feeds (regulations, certification specifications, Easy Access Rules) are more likely to carry such statements than the news feeds, so the first proposal covers only newsroom feeds.
* Categorisation, grouping and other analysis of headlines produce labels, not reproductions. The grant does not mention them. They are neither granted nor restricted.

| Purpose | Mark | Basis |
|---|---|---|
| read-display | **D** | General authorisation, source acknowledged |
| fetch | **I** | Feeds offered for subscription in readers; no bot policy found; `robots.txt` not read |
| transient | **I** | Temporary in-memory copy is part of reproduction; needed only for the optional features |
| store | **D** | Reproduction authorised (the retention limit is a project policy) |
| excerpt | **D** | Reproduction authorised, with acknowledgement (the length is a project policy) |
| categorise | **N** | Not addressed |
| group | **N** | Not addressed |
| analyse | **N** | Not addressed |
| images | **R** | Multimedia may need prior permission; V1 fetches no images |

**Conditions to carry:** acknowledge EASA as the source at each use; honour any item that states otherwise.

## 2. RUSI (Royal United Services Institute): narrow reading-only candidate

**Directly said** (RSS page and its terms).
* The feeds are available to any individual user or non-profit organisation.
* The page says a feed supplies a list of items, each with a headline, a description and a link, and that "RUSI RSS will supply headlines and links back to RUSI.org".
* It describes ordinary use as a reader automatically retrieving updates.
* Three conditions: non-commercial use (commercial use requires contacting RUSI); use limited to platforms where a working link allows the headline and link to RUSI.org to be displayed immediately; proper attribution to RUSI.
* RUSI may discontinue the service at any time and may ask for any specific use to stop immediately.
* The channels named are "Latest publications" and "Latest Commentary". Their addresses are not visible in the capture.

**Interpretation.**
* A private, free reader that shows headline and link with an attribution fits the stated conditions. Whether the project, as the party supplying the software, counts as "an individual user" is a point for Dream, though the software runs under one person's control.
* The conditions confine use to headline-and-link display. The description is mentioned as part of the feed, but nothing grants showing, keeping or analysing it.
* The right to ask for immediate cessation makes a fast, visible way to stop a source and a real way for RUSI to contact the project (see section 8) part of the condition set.

| Purpose | Mark | Basis |
|---|---|---|
| read-display | **D** | Headline and link with attribution, non-commercial |
| fetch | **I** | Automatic retrieval by readers described as normal use; no stated limits |
| transient | **N** | Not needed beyond reading |
| store | **N** | Not addressed; use limited to display |
| excerpt | **N** | Description not granted |
| categorise | **N** | Not addressed |
| group | **N** | Not addressed |
| analyse | **N** | Not addressed |
| images | **N** | Not addressed |

**Conditions to carry:** non-commercial only; immediate display of headline and a working link; attribution to RUSI; stop on request.

## 3. ONS (Office for National Statistics): automated collection stays pending

**Directly said** (terms and conditions, 8 May 2026; fair use policy, 30 April 2026).
* Most ONS content is Crown copyright and published under the Open Government Licence (OGL); reproduction is subject to the OGL and the UK Government Licensing Framework.
* Some photographs, illustrations and videos come from third parties and are outside the OGL. Further exemptions are listed on the OGL information page.
* ONS says it makes most content available through feeds for other websites and applications, and that those applications may hold edited, cached versions. It gives no guarantee of their accuracy.
* For links to ONS, permission is needed only to charge users to click one or to claim endorsement.
* Fair use: people may download content for their own use "provided they do so fairly". A bot, crawler or scraper must follow ONS's technical guidance, which includes a user-agent that identifies the operator and gives a contact. ONS may block without notice if no user-agent is sent, may contact the operator, and may restrict access for anyone affecting others.

**Interpretation.**
* The OGL is not in the archive. Everything about ONS reuse scope depends on it, so the OGL v3 text must be archived before any permission is recorded from it. The earlier reading is a layer A summary of the bots page only.
* The statement about cached versions supports keeping copies in an application, but only under the OGL, and the third-party image exclusion is explicit.
* Whether a project web page URL "provides a contact" in the sense of the fair use policy is open. The earlier reading of the bots page suggests a URL to a page saying who runs the bot and how to reach them is the preferred form.
* **Automated collection from ONS stays pending.** The mandatory technical guidance is not archived, and this project has not asked ONS anything. The "bots" request is not repeated.

| Purpose | Mark | Basis |
|---|---|---|
| read-display | **I** | OGL stated; OGL text not archived |
| fetch | **N** | Bot guidance and contact requirement not archived |
| transient | **I** | As read-display |
| store | **I** | Cached versions contemplated; OGL text not archived |
| excerpt | **I** | OGL stated; text not archived |
| categorise / group / analyse | **I** | OGL stated; text not archived |
| images | **R** | Third-party images outside the OGL |

## 4. BBC: not rejected, and not available for unrestricted processing

**Directly said** (Terms of Use v1.8, page updated 19 September 2022).
* "Services" and "content" expressly include content available through RSS feeds and metadata.
* Permission is needed for metadata, bbc.co.uk content, and anything taken from BBC services to develop or train artificial intelligence or to do computer analysis.
* Section 15 for individuals: no plucking of metadata from content or from RSS feeds. A person may add the BBC News RSS feed to their own website or social media account, provided the feed is not changed, branding is not removed, and the BBC is credited (BBC News with a link) in a prominent place nearby.
* Section 15 for business: a metadata licence is needed, and business use of RSS needs permission and may carry a fee.
* The terms prohibit making money from BBC content and sharing it, other than "shareables". The BBC RSS and metadata-licence pages the terms point to were not archived when this was written. (Superseded 9 December 2026: the BBC RSS guidance and the BBC content-use guidance, which covers metadata and RSS, were archived by the owner on 9 December; see `PERSONAL-BBC-EVIDENCE-2026-12-09.md`.)

**Interpretation.**
* The BBC is not rejected outright: one use, displaying the unchanged BBC News feed with credit, is described as allowed. That text speaks of a website or social account, not a private reader, so applying it to Observable Personal is a judgment call.
* The two instructions in section 15 look inconsistent (no plucking of metadata from RSS, yet the feed may be added to a site). The BBC's own RSS page is the place to settle it; it was not archived when this was written. (Superseded 9 December 2026: the BBC RSS guidance and the BBC content-use guidance, which covers metadata and RSS, were archived by the owner on 9 December; see `PERSONAL-BBC-EVIDENCE-2026-12-09.md`.)
* The "do not change the feed" condition rules out clipping an excerpt. A pass-through lane would show items as supplied, credited, in a clearly separate place.
* Categorising, grouping or otherwise analysing BBC items counts as computer analysis and needs permission. No unrestricted intelligence processing is proposed.

| Purpose | Mark | Basis |
|---|---|---|
| read-display | **I** | Unchanged feed with credit allowed on a website or social account |
| fetch | **N** | Automated retrieval by a private reader not addressed |
| transient | **N** | Not addressed |
| store | **N** | Not addressed; "do not change" and no-sharing rules |
| excerpt | **R** | Changing the feed is not allowed |
| categorise / group / analyse | **R** | Computer analysis needs permission |
| images | **R** | Separate rights; V1 fetches none |

## 5. The Guardian: licence is for content, not for feeds

**Directly said** (Open Licence Terms, 1 November 2022).
* Free use is allowed for four purposes: a short quotation of at most 100 words (not for advertising or endorsement); student coursework that is not published; church, village or parish newsletters (articles up to 500 words); personal, non-commercial blogs and websites with a link back to theguardian.com and a 500-word limit.
* Editing is allowed only if integrity and meaning are kept. Bylines and links must be kept, with a credit such as "Courtesy of Guardian News & Media Ltd".
* The licence requires keeping the byline, original watermark, metadata and analytics code, any disclaimer or correction, and links to external sites, and giving an acknowledgement alongside every use.
* Nothing is allowed beyond the stated purposes; other modifications, abridgements and redistribution are prohibited.
* No mention of RSS, automated retrieval, storage, analysis or AI.

**Interpretation.**
* This is a licence for using articles, not a set of feed terms. It does not say whether a private reader may fetch a Guardian feed.
* A short excerpt could fit the quotation purpose, but only if the byline can be shown. A feed that does not supply the byline cannot satisfy that condition.
* Keeping "original watermark, metadata and analytics code" cannot be done for a feed item at all. This is a point against reading the licence as covering feed use.
* All purposes remain pending until the Guardian's own feed terms are found and archived.

| Purpose | Mark |
|---|---|
| read-display | **N** (personal blog or website purpose does not clearly fit a private reader) |
| fetch | **N** |
| transient | **N** |
| store | **R** (copying only as set out) |
| excerpt | **I** (quotation purpose, byline and credit required) |
| categorise / group / analyse | **N** |
| images | **R** |

## 6. Mongabay: reconcile with the existing Public archive; no Public change

**Directly said** (site Terms of Service).
* Content belongs to Mongabay or its licensors **unless otherwise stated**, with the example of a "published under" licence near the top of a page or article.
* Users may view, play, print and download documents, audio and video for personal, informational, non-commercial purposes only. They may not modify, or copy, distribute, transmit, display, perform, reproduce, publish, license, make derivative works from, transfer or sell material unless the site says otherwise. Using material on any other website or networked computer environment is prohibited.
* The page footer has an RSS/XML link and says some content is AI-translated.

**Interpretation and reconciliation.**
* The existing Public record (archived 28 November 2026) rests on the separate Creative Commons page, which records CC BY-ND 4.0 for the site's articles. These Terms are consistent with that: the general terms yield to an item-level licence. **No second capture of the Creative Commons page is needed, and no Public permission changes follow from this document.**
* For Personal, item-level licences cannot be detected from a feed, so the general site terms are the safe floor. They support personal, informational, non-commercial reading. They do not address automated retrieval, keeping copies or analysis, and "networked computer environment" is ambiguous for a local server on a networked computer.
* Under a no-derivatives licence a shortened excerpt may count as a modification, as the Public record already notes.

| Purpose | Mark |
|---|---|
| read-display | **I** (personal, non-commercial viewing) |
| fetch | **N** (an RSS link exists, terms are silent on automated retrieval) |
| transient / store / excerpt / categorise / group / analyse | **N** |
| images | **R** (Mongabay or licensors; V1 fetches none) |

## 7. ESA (European Space Agency): secondary candidate

**Directly said** (terms and conditions).
* The site is intended for personal, non-commercial use. Users may visit, download and copy information, images, documents and materials for that use.
* No right is given to resell or redistribute, or to **compile or create derivative works**. All material is protected, and modifying, publishing, transmitting, reproducing, creating derivatives, distributing or displaying it needs prior written authorisation. Image and video use has separate terms. The ESA logo is restricted.
* The text does not mention feeds, bots or automated access.

**Interpretation.**
* Personal copying could cover a private reader showing a headline and link, but the ban on compiling is aimed squarely at aggregation, and the tension is real. ESA stays a secondary candidate behind EASA and RUSI.

| Purpose | Mark |
|---|---|
| read-display | **I** (personal non-commercial use) |
| fetch / transient / store / excerpt / categorise / group / analyse | **N** |
| images | **R** (separate image terms, not archived) |

## 8. Operator identification and the fetcher information page

None of the nine documents asks for a postal address or a named person. ONS asks for an identifying user-agent with a contact. RUSI keeps a right to ask for immediate cessation. The preferred route (Dream's decision) is the project's existing public GitHub Issues page. Three things are still for Dream to confirm and are **not** assumed: that the page exists and accepts reports from the people who need to use it; that someone monitors it and will act promptly; and that this satisfies each publisher's archived condition. The identifier stays inactive, and no contact details are invented. The project information page now has a section for reporting a problem (`docs/project/OBSERVABLE-PERSONAL-FETCHER.md`) and stays marked as a draft.

## 9. What these nine documents settle, and what they do not

* They settle that **EASA** is the only source whose archived wording contains a general reproduction grant, and that **RUSI** states clear, narrow feed terms.
* They do **not** settle ONS (the OGL text and bot guidance are missing), BBC (the RSS and metadata pages were missing then; archived on 9 December), Guardian (no feed terms), Mongabay (item-level licences) or ESA (compilation ban, separate image terms).
* They contain no robots rules and no rate limits. They do contain link destinations that the printed text does not show: the EASA newsroom and press-release feed addresses and RUSI's two feed addresses (archive record, section 6). Those are archived hyperlink destinations; whether they currently answer is untested. Robots rules and limits remain evidence gaps (archive record, section 5).

## 10. Project limits proposed (project policy, not publisher conditions)

Where a publisher states a stricter condition, the stricter one wins.

| Limit | Proposed value |
|---|---|
| Minimum interval between retrievals of one feed | 60 minutes |
| Retention of kept stories, where permitted | 14 days |
| Excerpt length, where permitted | 240 characters |
| Publisher images | none initially |
| Article body retrieval | none |
| External AI processing | none |
| Per-origin limit | to assess per origin (see the proposals) |
