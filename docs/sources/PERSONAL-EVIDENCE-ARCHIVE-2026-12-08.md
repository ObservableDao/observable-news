# Observable Personal: source evidence archive record (8 December 2026)

**Status: layer B (recorded evidence) for nine publisher documents.** This is a record of what was archived, how it was checked and where the originals are kept. It is not a permission, it activates nothing, and it changes no source configuration. The readings that rest on these documents are in `PERSONAL-SOURCE-FINDINGS-2026-12-08.md`, and the proposals in `PERSONAL-P5B-SOURCE-PROPOSALS.md`.

## 1. How the archive was made

Each page was saved as a PDF on 8 December 2026 with a Chromium browser's print-to-PDF function (every file's producer field reads Skia/PDF, and its title field carries the page title; creation times run from 22:42:38 to 22:51:30 UTC) and sent the nine files as one zip. Nothing was requested from any publisher by this project's software, no feed was probed, no one was contacted, and no automated archiving was used. The archive is therefore a manual capture by the project owner (method M in `PERSONAL-ARCHIVING-CHECKLIST.md`).

## 2. Independent verification

The nine files were hashed again from the received zip with `sha256sum`, and each hash was compared with the owner's `SHA256-Manifest.csv`. All nine match. Page counts and creation times were read with `pdfinfo`, and the text was extracted with `pdftotext` for reading. The extracted text is a working aid only; the PDF is the evidence.

| File | Publisher document | Pages | PDF created (UTC) | Bytes | SHA-256 |
|---|---|---|---|---|---|
| `ONS-Terms-and-Conditions.pdf` | ONS terms and conditions (page shows "Last updated 8 May 2026") | 7 | 8 Dec 22:42:38 | 96158 | `ba6d0205b653e9b5ab2ecee6b73bcecc59ef1f009c5a402d1359187c3cd3c4ad` |
| `ONS-Fair-Use-Policy.pdf` | ONS fair use policy (page shows "Last updated 30 April 2026") | 3 | 8 Dec 22:43:47 | 52449 | `d447ebe4b1d8aa354a42b23e06ba112dec62a464f9a4a7a8a6fdd6339d3d7c06` |
| `BBC-Terms-of-Use.pdf` | BBC Terms of Use (page shows "Page updated: 19 September 2022", version 1.8) | 19 | 8 Dec 22:45:54 | 311307 | `98708dd9aa757298904e23bd181cb9690400249642089b31bcd34358f62fc6af` |
| `Guardian-Open-Licence.pdf` | Guardian "Open Licence Terms" (page dated 1 Nov 2022) | 2 | 8 Dec 22:46:37 | 42863 | `7a26736746379c099b08e47b09c40c9c0f339dd3772c43b991798c663df2d5f7` |
| `EASA-Copyright.pdf` | EASA "Copyright, Disclaimer and Confidentiality" (page footer 2026) | 5 | 8 Dec 22:46:54 | 125361 | `b5ca9e3625362fdf75f0aefdf36348339b0c549957d294db05a7c9ef0380cb1b` |
| `EASA-RSS.pdf` | EASA "RSS - Machine-readable format" | 6 | 8 Dec 22:47:13 | 188742 | `f4a27ce78756ff2a9095bf680717cfa6b9bbc254944b86a2bb37955afce385c7` |
| `RUSI-RSS-Terms.pdf` | RUSI "RSS Feeds" page with its terms and conditions | 3 | 8 Dec 22:48:17 | 131267 | `6144196e7414119972657599c59905efc3da160cd844dd9a3bb3480cf168413a` |
| `Mongabay-Site-Terms.pdf` | Mongabay.com Terms of Service | 11 | 8 Dec 22:50:02 | 304379 | `09c6567cf02318ae3b1916b044360974e53bf3a94e757efd5af255d59cddb9d8` |
| `ESA-Terms-and-Conditions.pdf` | ESA website terms and conditions | 7 | 8 Dec 22:51:30 | 261154 | `47f31bdf56c2c3bfba6497edf6f8601c51774b0f12baf705718beda8657ae84f` |

Total: 63 pages. One correction to the covering note: it gives the creation window as 22:42 to 22:52; the actual range is 22:42:38 to 22:51:30.

## 3. What the capture does not show

* **The PDFs carry the page title and a creation time, but no page address as text** (the embedded link destinations are a separate matter: section 6). The title and the visible text identify each document; the exact address the owner captured it from is not in the file. The path-free manifest should record each address when the originals are filed (section 4).
* **Mongabay's capture contains a browser notice reading "you're currently offline"** (a service-worker message printed with the page). It does not change the terms text, which is complete in the capture, but the page was evidently rendered from the browser's own copy. Recorded as a capture artefact, not as an error.
* **The ONS bot guidance (`developer.ons.gov.uk/bots/`) could not be captured.** The archive set does not include it (an earlier reading recorded the page as unavailable); it remains a layer A reading only (`PERSONAL-ONS-BOTS-READING-2026-12-06.md`). Automated collection from ONS therefore stays pending. This project has not repeated the request.
* **The manifest supplied with the zip contains the owner's personal filesystem paths.** It must not be committed. A path-free manifest (file name, size, pages, SHA-256) is kept in the private desk repository instead.

## 4. Where the originals live

* **Private evidence storage only.** The nine PDFs, a path-free manifest and a `SHA256SUMS` file go to the private desk repository (`ObservableDao/observable-news-desk`, under `evidence/manual-archives/2026-12-08-source-evidence/`), on a branch and pull request for the owner to merge. They are not copied into this public repository.
* **This public repository holds only this record.** It lists file names, hashes, page counts and creation times, and paraphrases the publishers' conditions in the findings document with at most one short quotation per source. It contains no publisher document and no personal path.
* The archiving checklist is updated so that an archive entry for each of these sources can point to the hash above.

## 5. Evidence still to be archived

| Item | Why it matters | State |
|---|---|---|
| Open Government Licence v3 text (`nationalarchives.gov.uk/doc/open-government-licence/version/3/`) | ONS content is licensed under it, and every statement about ONS scope depends on it. A partial desk reading exists in the private repository; the licence itself is not archived. | to archive |
| ONS bot guidance (`developer.ons.gov.uk/bots/`) | The fair use policy requires adherence to it. | not in the archive; layer A reading only |
| BBC RSS page (`bbc.co.uk/news/10628494`) and the BBC metadata-licence page | The Terms of Use send readers to both for the actual feed conditions. | archived 9 December 2026 (`PERSONAL-BBC-EVIDENCE-2026-12-09.md`) |
| EASA `robots.txt` and any bot or automated-access policy | Neither supplied page mentions one. | to archive or to read at first permitted run |
| RUSI feed addresses ("Latest publications", "Latest Commentary") | The capture shows the channel names; the addresses are in the PDF's embedded hyperlinks (section 6). | **recorded 9 December 2026** from the archived hyperlink destinations; whether they currently answer is untested |
| EASA feed addresses | The RSS page text gives site-relative paths; the absolute form is in the PDF's embedded hyperlinks (section 6). | **recorded 9 December 2026** from the archived hyperlink destinations; whether they currently answer is untested |
| ESA images and videos terms | The ESA terms send image use to a separate page. | to archive if images ever matter (V1 fetches none) |
| Guardian feed or syndication terms | The open licence page says nothing about feeds. | to find and archive |
| Mongabay feed or syndication terms | The terms mention an RSS link in the footer only. The existing Public archive of the Creative Commons page (28 November 2026) is a different document; do not capture it again. | to find if wanted |

## 6. Embedded hyperlink annotations (added 9 December 2026)

The page text of a PDF shows only what was printed (for EASA, site-relative paths such as `/newsroom-and-events/news/feed.xml`). The link **destinations** are stored separately, as annotations on each page, and survive print-to-PDF. They were extracted from the original bytes of the nine files held in the private desk repository (hashes re-verified first: 9 of 9 match), by two independent methods that agree: (1) `pypdf` reading each page's `/Annots` with a `/URI` action; (2) `qpdf --qdf --object-streams=disable` followed by a count of `/URI` occurrences (exactly twice the number of annotations, because each annotation carries `/S /URI` and `/URI (...)`). The files were not modified. **No request was made to any address listed here.**

| Archive (SHA-256 prefix) | Page | Printed label | Embedded destination |
|---|---|---|---|
| `EASA-RSS.pdf` (f4a27ce7) | 2 | News (`/newsroom-and-events/news/feed.xml`) | `https://www.easa.europa.eu/newsroom-and-events/news/feed.xml` |
| `EASA-RSS.pdf` (f4a27ce7) | 2 | Press Releases (`/newsroom-and-events/press-releases/feed.xml`) | `https://www.easa.europa.eu/newsroom-and-events/press-releases/feed.xml` |
| `RUSI-RSS-Terms.pdf` (6144196e) | 2 | Latest publications | `https://www.rusi.org/rss/latest-publications.xml` |
| `RUSI-RSS-Terms.pdf` (6144196e) | 2 | Latest Commentary | `https://www.rusi.org/rss/latest-commentary.xml` |

This matches the four addresses read independently by the owner's reviewer. Annotation counts per file (pypdf): BBC 88, EASA Copyright 98, EASA RSS 131, ESA 229, Guardian 3, Mongabay 52, ONS fair use 15, ONS terms 31, RUSI 4.

**What this establishes and what it does not.** It establishes the address each archived page linked to on the capture date. It does not establish that the address currently exists, answers, serves a feed, or is the endpoint a publisher intends for automated use: that is **untested**, and stays so until a first permitted run (P5C), which needs separate approval. The proposals therefore describe these as "archived hyperlink destinations", never as verified endpoints.

Other feed-like destinations present in the archive, **not proposed**: EASA's page also links 25 further `feed.xml` destinations (document-library feeds such as regulations, certification specifications and agency decisions, an events feed, calls for tender and suspected unapproved parts) and the index `https://www.easa.europa.eu/rss`, which the proposal leaves out for the reason in the proposals document (the "save where otherwise stated" reservation is likelier to apply to documents); Mongabay's terms link `https://news.mongabay.com/feed`, which is outside the Personal pilot. RUSI's page also links a third-party directory of news readers and `mailto:web@rusi.org`, neither a feed.

## 7. Capture provenance, for the owner's confirmation

The PDFs do not contain the page address they were printed from (Chromium's header and footer were not printed), only the page title and a creation time. Two kinds of address are kept apart below:

* **Supplied address:** the address in the owner's original manual archiving instructions (restated in the owner's 9 December 2026 message). These are what was asked for.
* **Final address, hint only:** where the capture itself contains a link that points at its own page, or at a differently written address for the same page, that is shown as a hint that a redirect may have happened. It is read from the links stored inside the PDF, not from the browser, and it proves nothing about the address bar at the time. The owner states the real final address, or says there was no redirect.

No request was made to produce this table. **Nothing below is confirmed until the owner says so.**

| File | Embedded title | PDF created (UTC) | Supplied address | Final address: hint inside the capture | Owner confirmation (9 Dec 2026, 20:58) |
|---|---|---|---|---|---|
| `ONS-Terms-and-Conditions.pdf` | Terms and conditions - Office for National Statistics | 8 Dec 22:42:38 | `https://www.ons.gov.uk/help/terms-conditions` | none needed: the fair-use capture links back to this exact address | supplied address confirmed; final address not recorded |
| `ONS-Fair-Use-Policy.pdf` | Fair use policy - Office for National Statistics | 8 Dec 22:43:47 | `https://www.ons.gov.uk/help/fair-use-policy` | none needed: the terms capture links to this exact address | supplied address confirmed; final address not recorded |
| `BBC-Terms-of-Use.pdf` | Terms of Use for the BBC's digital services | 8 Dec 22:45:54 | `https://www.bbc.co.uk/usingthebbc/terms/` (restated 9 Dec; it was missing from the earlier table) | `https://www.bbc.co.uk/usingthebbc/terms-of-use/`: the page's own sign-in link carries it as its return address, so the supplied address probably redirected here | supplied address confirmed; final address not recorded |
| `Guardian-Open-Licence.pdf` | Open Licence Terms \| Information \| The Guardian | 8 Dec 22:46:37 | `https://www.theguardian.com/info/2022/nov/01/open-licence-terms` | none in the capture (it holds three links, none to itself) | supplied address confirmed; final address not recorded |
| `EASA-Copyright.pdf` | Copyright, Disclaimer and Confidentiality \| EASA | 8 Dec 22:46:54 | `https://www.easa.europa.eu/en/copyright-disclaimer` | the captures link to `https://www.easa.europa.eu/copyright-disclaimer` (no `/en`), so one form may redirect to the other | supplied address confirmed; final address not recorded |
| `EASA-RSS.pdf` | RSS - Machine-readable format - Really Simple Syndication \| EASA | 8 Dec 22:47:13 | `https://www.easa.europa.eu/en/rss` | the captures link to `https://www.easa.europa.eu/rss` (no `/en`) | supplied address confirmed; final address not recorded |
| `RUSI-RSS-Terms.pdf` | RUSI RSS Feeds \| Royal United Services Institute | 8 Dec 22:48:17 | `https://rusi.org/rusi-rss-feeds` | the feed links inside use `https://www.rusi.org/rss/...`, so the site may add `www`; the page address itself is not in the capture | supplied address confirmed; final address not recorded |
| `Mongabay-Site-Terms.pdf` | Terms of Service | 8 Dec 22:50:02 | `https://news.mongabay.com/terms/` | the capture links to `https://news.mongabay.com/terms` and to one `.../terms/` address carrying a tracking parameter (`utm_source=...`); neither is the capture address | supplied address confirmed; final address not recorded |
| `ESA-Terms-and-Conditions.pdf` | Terms and conditions | 8 Dec 22:51:30 | `https://www.esa.int/Services/Terms_and_conditions` | the capture links to `https://www.esa.int/terms-and-conditions`, so the supplied address may redirect | supplied address confirmed; final address not recorded |

**Two things are kept separate, and neither requires a repeated capture.**

* **The supplied address** is what the owner supplied for each capture. It is recorded as the page address of record for that document, with the file's hash and date. Where the browser later redirected, the address bar at capture time was simply not recorded; that does not invalidate the capture, and **no capture is repeated merely because the final address was not recorded.**
* **The final browser address** is, for now, only the inferred hint in the fifth column, read from links stored inside the PDF. It is **never recorded as fact** unless the owner states it. If the owner does not state one, the record says "final address not recorded" and keeps the supplied address.

**Owner confirmation, recorded 9 December 2026 (20:58).** Dream confirmed that all nine captures were made from the original addresses supplied for them (the fourth column). All nine supplied addresses are therefore **owner-confirmed** as the page addresses of record. The final browser destination after any redirect was not recorded and **remains unknown** for every row; the hints in the fifth column stay hints and are never recorded as fact. No duplicate capture is required. Each source's `termsArchive` can be recorded with its hash, the confirmed supplied address and the date (in a real configuration, which is a separate approval). Operator monitoring is a separate matter: the Issues page is available but not routinely monitored (`PERSONAL-CONTACT-REQUIREMENTS-BY-PUBLISHER.md`).

**A related, separate fact (resolved 9 December).** The BBC capture contains a link to the BBC's "Can I use BBC content?" page with an anchor for metadata and RSS feeds. That page and the BBC RSS guidance page were archived by the owner on 9 December 2026 and are recorded in `PERSONAL-BBC-EVIDENCE-2026-12-09.md`.

## Addendum, 17 December 2026: ONS bot guidance archived

Supplied by the owner on 17 December 2026 with the fair use policy, both verified here (`sha256sum`, `pypdf`):

| File | Page | Pages | Captured | Bytes | SHA-256 |
|---|---|---|---|---|---|
| `ONS-Bot-Guidance.pdf` | ONS developer Hub, "Guide to rate limiting and bot development" (`https://developer.ons.gov.uk/bots/`; the capture carries a link to this exact address) | 4 | 17 Dec 21:59:22 UTC (PDF creation date; Chrome) | 89029 | `ec2d2233358965fdc1339f17322f40ff737edf8e42a78fd5f45b38636cde5d7f` |
| `ONS-Fair-Use-Policy.pdf` | the 8 December capture above, resupplied | 3 | 8 Dec 22:43:47 | 52449 | `d447ebe4b1d8aa354a42b23e06ba112dec62a464f9a4a7a8a6fdd6339d3d7c06` (identical) |

**What the archived bot guidance says** (paraphrased): rate limits of 120 requests per 10 seconds and 200 per minute across the site and API, and 15 per 10 seconds for high-demand assets; on excess, HTTP 429 with `Retry-After`, which tooling should honour or face a block of up to an hour; limits may change without notice. A user agent should name the bot with a version and, as best practice, include a URL to a page giving the owner, the purpose and a means of contact (or a company email address); no personal names, usernames or personal email; no HTML; letters, numbers and basic symbols only. The archived fair use policy makes adherence to this guidance a **must** for bots, crawlers and scrapers, including a user agent that identifies the user and provides a contact.

**Against the 6 December tool-assisted reading** (`PERSONAL-ONS-BOTS-READING-2026-12-06.md`): it matches on every point that reading recorded. The capture cuts off the right-hand end of three example user-agent lines; the guidance text itself is complete. Still not addressed in either page: RSS feeds, feed readers, `robots.txt` or a polling interval, so the 60-minute interval remains project policy.

**Fit of the Personal identifier:** `ObservablePersonal/0.5.0 (+https://github.com/ObservableDao/observable-news/blob/main/FETCHER.md)` names the program with a version and links to the page stating the owner (the Observable News project), purpose and a monitored contact route; it uses only permitted characters and no personal information. The guidance's examples also put an organisation name before the URL; ours leaves the name to the linked page.

