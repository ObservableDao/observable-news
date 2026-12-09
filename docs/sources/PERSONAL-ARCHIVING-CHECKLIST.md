# Observable Personal: consolidated manual-archiving checklist (6 December 2026)

**Status: a checklist for Dream to carry out by hand. Nothing here has been archived, requested or contacted, and this document is not evidence.** It consolidates the earlier recommendations (batch-2 record section 5) with the new ONS bots reading and Dream's request to avoid duplicate archiving. Only pages that materially support a usable Personal permission are listed.

## 1. How to archive each page (the same for every row)

1. Open the **official address** in your own browser (no automated tool). Note the **UTC date and time** and the browser.
2. **Print to PDF** (Chrome: Print, Save as PDF) and, if the page loads fully, also **Save Page As, Webpage complete**. A PDF is the record; the HTML copy lets the text be extracted and hashed.
3. In PowerShell: `Get-FileHash -Algorithm SHA256 <file>` for each file. Record: address, UTC time, file names, SHA-256, the date line on the page (if any), and who archived it.
4. Check the page date against what the 6 December readings recorded. If the page differs from the reading, say so on the record before anything is assessed from it.
5. Keep the files with the other desk evidence (the private desk repository), never in the public repository, and never paste a whole page into a public document.

An archive records **what a page said on a date**. It grants nothing. A permission for Personal still needs a basis and a clause **per purpose**, recorded in a Personal configuration with Dream's decision.

## 2. Reusable evidence already held (do not archive these again)

The Public register (`config/sources.json`, `evidence.termsArchive`) holds archived copies from 28 November 2026. **What exactly is archived matters:**

| Source | Page the register archived | Retrieved | Reuse for this checklist |
|---|---|---|---|
| Mongabay | `https://news.mongabay.com/copyright/creative-commons/` (the CC BY-ND licence page; text hash on file; text unchanged on the 1 December hash check) | 28 Nov 2026 | **Yes, for that page.** The licence page needs no new archive. It is Public evidence: use in Personal only by explicit per-purpose `reusePublicEvidence`; `store` and `transient` are never inherited |
| ONS | `https://www.ons.gov.uk/news/statementsandletters` (a different page from the ONS terms and Fair use pages; text hash on file) | 28 Nov 2026 | **Not for the pages below.** The register's ONS archive is the `statementsandletters` page. The ONS Terms and conditions page, the Fair use policy and the bots guidance have **no archived record** |

**Correction.** The 6 December records said ONS "terms archived 28 November". That is accurate only for the `statementsandletters` page. The ONS Terms and conditions page (read 6 December, "last updated 8 May 2026") is not what the register archived; whether `statementsandletters` itself carries the OGL statement the Public record cites has not been re-read here.

No Public archive exists for RUSI, BBC, The Guardian, EASA, ESA, NASA text, Dstl or World Nuclear News terms (NASA's media page is in the register for images; it does not cover text).

## 3. The checklist, in order

| # | Page and address | New archive needed? | Why it materially supports a permission | What it can and cannot support |
|---|---|---|---|---|
| 1 | **ONS Fair use policy** `https://www.ons.gov.uk/help/fair-use-policy` | **Yes** (no record exists) | It is the condition set for automated access: must follow the technical guidance, identifying user agent with contact, may block without notice | Conditions on `fetch`; **grants no purpose** and gives no refresh interval |
| 2 | **ONS bots guidance** `https://developer.ons.gov.uk/bots/` | **Yes**, because it is materially relevant: it carries the numeric limits (120 per 10 s, 200 per minute, 15 per 10 s on high-demand assets), the 429 and `Retry-After` behaviour and the user-agent format that the Fair use policy requires | The page the Fair use policy points to. It shows **no date**, so the archive date is the only date the record will have | Conditions on `fetch`; no licence, no purpose, no RSS statement |
| 3 | **ONS Terms and conditions** `https://www.ons.gov.uk/help/terms-conditions` | **Yes** (the register archived a different ONS page). Archive with 1 and 2 in the same session | The OGL statement for ONS content, the feeds remark and the attribution text. This is the page that would carry `read-display`, `excerpt` and the text-analysis purposes for Personal | The register's ONS clauses were assessed for Public; Personal needs its own assessment |
| 4 | **EASA Copyright, Disclaimer and Confidentiality** `https://www.easa.europa.eu/en/copyright-disclaimer` (or the repository's `.../en/node/16456`, as Dream prefers) | **Yes** | The clearest general grant of the pages read: reproduction authorised with acknowledgement, save where otherwise stated | `read-display`, `excerpt`; per-item exceptions for third-party material |
| 5 | **EASA RSS page** `https://www.easa.europa.eu/en/rss` | **Yes**, archived with 4 | Records which feeds are offered (News, Press Releases, Events, Calls for tender, others) and that no terms are stated for them | `fetch` is limited: the feed is offered, with no stated terms for automated use |
| 6 | **ESA Terms and conditions** `https://www.esa.int/Services/Terms_and_conditions` | **Yes** | The only basis found for a narrow personal-use permission: viewing, downloading and copying for personal non-commercial use | Narrow `read-display` and personal copies; **derivatives need written authorisation**, so it does not support `categorise`, `group` or `analyse` without that; silent on scraping and feeds |
| 7 | **RUSI RSS terms** `https://rusi.org/rusi-rss-feeds` | **Yes** (no Public record; read, not archived) | Feeds offered to individual users and non-profits for non-commercial use, with a headline link back and credit | `read-display` and `fetch`; silent on everything else. RUSI may withdraw at any time, so a re-check date matters |
| 8 | **Mongabay licensing terms** | **Licence page: no** (see section 2). **Site terms** `https://news.mongabay.com/terms/` **: optional, yes if you want the tension resolved** | The licence page is archived. The site terms (search excerpt only so far) may restrict use of site material beyond the licence page | The licence page already supports the Public clauses. Before relying on it, read the archived page's sentence about **headlines being rewritten**, which sits oddly with no-derivatives (a check of the existing archive, no new capture) |

**Suggested single session:** ONS 1, 2 and 3 together; EASA 4 and 5; ESA 6; RUSI 7; Mongabay site terms (8). Eight captures, nine files at most.

## 4. Not on this list, and why

* **BBC News, The Guardian:** pending Dream's own reading of the official terms (the tools could not retrieve them). Add them once read.
* **NASA (RSS page, media guidelines):** neither supports a text permission; the media page is already in the Public register for images.
* **ESA images terms, Dstl, World Nuclear Association licence:** do not support a usable permission now (batch-2 record section 5).
* **RAF, AAIB, World Nuclear News:** research candidates; the held entries remain held.
* **Anything requiring contact with a publisher:** nothing here needs it. No correspondence is authorised.

## 5. After archiving (not part of this checklist)

Each archive supports only the purposes its clauses cover. The next steps, each needing Dream's decision, would be: assess each purpose per source (basis, clause, scope limits such as a retention limit for `store` and a character limit for `excerpt`), write a Personal configuration, and only then consider real collection. None is started.


## Archived so far (8 December 2026)

Archived by the owner as manual captures, hashes independently verified: ONS terms and fair use policy; BBC Terms of Use, and (9 December) the BBC RSS guidance and content-use guidance (`PERSONAL-BBC-EVIDENCE-2026-12-09.md`); Guardian Open Licence; EASA copyright and RSS pages; RUSI RSS terms; Mongabay site terms; ESA terms (`PERSONAL-EVIDENCE-ARCHIVE-2026-12-08.md`). Originals are kept in private evidence storage only. **Still to archive:** OGL v3 text; EASA `robots.txt`; the page address for every capture; ESA image terms. **Do not capture again:** the Mongabay Creative Commons page (already archived 28 November 2026). Record the page address with each capture, because print-to-PDF files do not carry one.
