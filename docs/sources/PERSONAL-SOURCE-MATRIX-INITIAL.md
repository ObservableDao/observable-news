# Observable Personal: initial source matrix (documentation only, 6 December 2026)

**Status: documentation. It records what the research so far suggests, per purpose, and what the application could and could not do with it. It changes no configuration, grants no permission, and authorises no collection.** Nothing in a Personal configuration exists: the real Personal home is not initialised, so at runtime **every purpose is absent and every feature unavailable for every source** (layer C). This matrix is layer A (preliminary desk reading) plus a note on layer B (recorded evidence). Sources: `PERSONAL-TERMS-RESEARCH-2026-12-06.md`, `PERSONAL-TERMS-RESEARCH-BATCH-2-2026-12-06.md`, `PERSONAL-ONS-BOTS-READING-2026-12-06.md`.

Key (layer A, as in the batch-2 record): **toward** = the page appears to support it; **limited** = supported only in part or with conditions; **silent** = not addressed (pending); **restricted** = the page appears to restrict it; **not read** = no official page has been read.

## 1. The matrix (layer A, nine purposes)

| Source | read-display | fetch | transient | store | excerpt | categorise | group | analyse | images |
|---|---|---|---|---|---|---|---|---|---|
| ONS | toward | limited (conditions) | silent | silent | toward | limited | limited | limited | silent |
| Mongabay | toward | toward | silent | silent | silent | limited | limited | limited | restricted |
| RUSI | toward | toward | silent | silent | silent | silent | silent | silent | silent |
| EASA | toward | limited | silent | silent | toward | silent | silent | silent | limited |
| ESA | limited | silent | limited | limited | silent | silent | restricted | restricted | restricted |
| NASA | silent | limited | silent | silent | silent | silent | silent | silent | limited |
| Dstl | limited (cleared items only) | silent | limited | limited | limited | limited | limited | limited | silent |
| World Nuclear Association (WNN not named) | silent | silent | silent | silent | limited (word limit) | silent | silent | silent | limited |
| BBC News | not read at the time (archived and read on 9 December 2026: `PERSONAL-BBC-EVIDENCE-2026-12-09.md`) | | | | | | | | |
| The Guardian | not read | not read | not read | not read | not read | not read | not read | not read | not read |
| RAF, AAIB | not read (held) | | | | | | | | |

**Conditions that qualify the cells**

* **ONS:** `fetch` needs an identifying user agent with a contact (Fair use policy, "must adhere" to the bots guidance), stops on HTTP 429, and has no stated refresh interval. The licence is the Open Government Licence; `categorise`, `group` and `analyse` are "limited" because the OGL permits adaptation but nothing in the readings addresses private analysis directly.
* **Mongabay:** CC BY-ND 4.0. Private categorising, grouping and analysis appear compatible with no-derivatives when nothing altered is republished; that is a reading, not advice, and the CC legal code was not re-read. Displayed text must not be altered; credit and link required.
* **RUSI:** individuals and non-profits, non-commercial, a working headline link back, credit; RUSI may withdraw at any time.
* **EASA:** reproduction authorised with acknowledgement, "save where otherwise stated" (third-party items need case-by-case handling); feeds offered with no stated terms.
* **ESA:** personal, non-commercial use; derivative works need written authorisation (hence `group` and `analyse` restricted); images are under separate terms.
* **NASA:** the feed is offered; no page read supports a **text** permission; a model-use section on the media page would have to be checked before any model-based reading.
* **Dstl:** the OGL applies to material "cleared for use or re-use"; that news items are cleared is not established.
* **World Nuclear Association:** a 2018 licence with a 150-word text limit that **does not name World Nuclear News**; its scope for WNN is unknown.

## 2. Layers B, C and D for the same sources

| Source | B: recorded evidence | C: runtime eligibility today | D: authorisation to collect |
|---|---|---|---|
| ONS | **Public only**: the register's archive (28 Nov 2026) is the `statementsandletters` page, not the Terms, Fair use or bots pages, which have no archive. Nothing for Personal | none (no Personal configuration) | none |
| Mongabay | **Public only**: the CC BY-ND licence page archived 28 Nov 2026 (text unchanged on 1 Dec). Reuse needs explicit per-purpose assessment | none | none |
| RUSI, EASA, ESA, NASA text, Dstl, WNA, BBC, Guardian, RAF, AAIB | none | none | none |

## 3. What the application could and could not do, by rule

These follow from the engine's rules (`PERSONAL-TERMS-RESEARCH-2026-12-06.md` section 0.1), not from the readings:

* **Reading** needs `read-display`; **automatic refresh** needs `read-display` and `fetch`, each evidenced. Of the sources above, ONS, Mongabay, RUSI and EASA are the ones whose readings point towards both, ESA towards `read-display` only.
* **Categorising, grouping and analysing** each need `transient` as well as their own purpose. **No source has `transient` evidence** (it is silent everywhere and the Public register has none to reuse; it is never inherited). So, with the evidence that exists, **none of these three features would be available for any source**.
* **Keeping stories locally** needs `store` **with a retention limit**. The OGL and CC texts state none, so `store` would not be effective even if confirmed; a recorded default-retention decision would be needed. **Showing excerpts** needs a recorded character limit.

**Expected feature limitations for a first real Personal edition, if configured only on what exists today:**

1. Headlines and links from permitted sources, read on demand and held in memory only (the "Reading now" behaviour); no local retention, so no kept archive, no search over kept stories, and Saved keeps links and the person's own notes only.
2. Topic preferences (P4) and the briefing's coverage counts and de-duplication depend on categorising and grouping; with those unavailable the briefing would fall back to what needs no analysis (source and recency), and the interface already says when a rule cannot be applied (shortfall notices).
3. No images from any publisher.
4. Public evidence is not Personal permission: ONS and Mongabay would need explicit per-purpose reuse assessments, and the missing purposes (`transient`, `store`) their own evidence.

## 4. Evidence gaps, in the order that closes the most

1. Archive the ONS Fair use, bots and Terms pages and the EASA, ESA and RUSI pages (`PERSONAL-ARCHIVING-CHECKLIST.md`).
2. Decide the operator-identification form for a future fetcher (ONS forbids personal names and personal emails in the user agent; see the bots reading, section 4). No identifier exists.
3. Assess `transient` and `store` (with a retention limit) per source; none is evidenced anywhere.
4. Read the BBC and Guardian terms by hand; read the held RAF and AAIB pages once approved.
5. Only then: a Personal configuration, written per purpose with a basis and a clause, and Dream's separate decision on any real collection.


## Update, 8 December 2026

Nine publisher documents were archived (hashes verified) and read: ONS terms and fair use policy, BBC, Guardian, EASA copyright and RSS pages, RUSI RSS terms, Mongabay site terms and ESA terms. The per-purpose readings supersede the "not read" cells above for those sources, in `PERSONAL-SOURCE-FINDINGS-2026-12-08.md` (direct evidence marked apart from interpretation); the archive record is `PERSONAL-EVIDENCE-ARCHIVE-2026-12-08.md`, and the P5B proposals are in `PERSONAL-P5B-SOURCE-PROPOSALS.md`. The earlier rows are kept as written for history.

## Update, 9 December 2026

The readings above are unchanged; what changed is the direction recorded in `PERSONAL-P5B-SOURCE-PROPOSALS.md` section 0: EASA's documented news-reader workflow is accepted in principle as supporting ordinary automatic retrieval, and RUSI's individual-user provision is accepted in principle for Dream's private, individual, non-commercial use, kept narrow (headline, functional link, attribution, ordinary retrieval with necessary rendering only; no storage, excerpt, grouping or analysis). Neither is activated: every purpose in this matrix still needs a recorded permission, archived evidence with a confirmed address, and, for any I-marked purpose, a review of the precise interpretation. The EASA and RUSI feed addresses are the hyperlink destinations embedded in the archived PDFs (archive record, section 6), with availability untested.
