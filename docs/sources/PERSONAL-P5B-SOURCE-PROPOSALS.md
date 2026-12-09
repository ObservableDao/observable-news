# Observable Personal P5B: source proposals and evidence gaps (8 December 2026)


## Revised recommendations (9 December 2026, after the 20:58 review)

Personal is a low-maintenance individual reader (`PERSONAL-LOW-MAINTENANCE-REQUIREMENT.md`). Ranked by the shortest compliant route to usable real news:

1. **RUSI** (independent first pilot): narrow none-declared headline-and-link reading, nothing kept; hand-over wiring prepared (pull request 55). Blocked by the identification decision, a real configuration and P5C.
2. **BBC News UK** (pass-through reading lane): now evidenced for conventional private reading (`PERSONAL-BBC-EVIDENCE-2026-12-09.md`). Not usable until an HTTPS feed address is evidenced (the archived ones are HTTP) and Dream decides the image and markup questions; design and inactive proposal only.
3. **EASA**: policy-required; the structure-only inspection tool is built for review (pull request 56) and has never run; it needs an execution approval and the identification decision. Absence of a restriction field would not prove the articles unrestricted.
4. **ONS**: pending its identification and contact text.
5. **Guardian, Mongabay, ESA**: unchanged (pending evidence or secondary).
**Status: documentation and proposed inactive configuration only.** This is the P5B preparation Dream authorised on 8 December 2026. It activates nothing: no source is added to any real configuration, no permission is recorded, no feed is requested, no one is contacted, and no collection plan is approved. P5C (the first real collection) needs separate explicit approval. Findings are in `PERSONAL-SOURCE-FINDINGS-2026-12-08.md` and evidence in `PERSONAL-EVIDENCE-ARCHIVE-2026-12-08.md`.

## 0. Decisions recorded on 9 December 2026

These are Dream's decisions on the first version of this document. They activate nothing and authorise no collection; each is a direction for the P5B work.

* **EASA:** the RSS page's documented news-reader workflow supports ordinary automatic RSS retrieval by Observable Personal (interpretation accepted in principle).
* **RUSI:** Dream's private, individual, non-commercial use fits RUSI's individual-user provision (accepted in principle). RUSI stays narrow: headline display, a functional link, attribution and ordinary retrieval with only the necessary rendering operations. No storage, excerpt, grouping or analytical right is inferred.
* **Project policy, approved as the initial direction** (a project policy; a stricter publisher requirement always prevails): 60-minute minimum interval per feed; one collection batch per origin per 60 minutes, allowing the reviewed feeds of that origin within the batch; initially 2 seconds between outbound requests; 14-day maximum retention where permitted; 240-character maximum excerpts where permitted; no publisher imagery; no article-body retrieval; no external AI processing. The origin batch time and the spacing are kept in the home's fetch state, so they hold across separate runs and restarts and are not an in-memory delay (pull request 50, `project-policy.mjs`).
* **Permissions marked I** are not automatically prohibitions, but I alone is not enough for unrestricted runtime eligibility. Each is recorded with its precise interpretation, and any material expansion is submitted for Dream's review.
* **Pilot priority:** EASA and RUSI are the first limited pilot candidates. ONS waits on its access conditions. BBC: a narrowly scoped pass-through proposal only. Guardian and Mongabay wait on their outstanding evidence questions. ESA is secondary.
* **Operator contact:** the repository Issues page remains the preferred route in principle, but it has **not** been confirmed as monitored or as satisfying every publisher's requirement. The identifier stays inactive; no infrastructure is created and no contact URL is assumed to satisfy ONS.
* **Second pass, 9 December 2026 (preparation, nothing activated):** item-level modes prepared (EASA `policy-required` with no policy built; RUSI `none-declared` as a candidate), source classifications prepared for the four proposals, the structure-only EASA inspection proposed but not approved, and the BBC pass-through lane written up as a design proposal. See `PERSONAL-P5B-ITEM-LEVEL-AND-CLASSIFICATION-PREPARATION.md` and `PERSONAL-BBC-PASS-THROUGH-PROPOSAL.md`.
* **Feed addresses** (section 3, and the archive record section 6): the four newsroom and RUSI feed addresses are the hyperlink destinations embedded in the archived PDFs. Their current availability is untested; no request was made.

## 1. Four records, kept apart

| Record | What it holds | Where this document puts it |
|---|---|---|
| Publisher conditions | What the archived documents say a source requires | Findings document; "conditions" in each proposal |
| Project limits | Limits this project imposes on itself | Section 2 below; never described as publisher conditions |
| Runtime eligibility | What the code computes from the configuration (`featureStatus`) | Section 5 |
| Collection authorisation | A single-use approval of one exact run plan | Not created. P5C only |

## 2. Proposed project policies

These are project choices, not publisher conditions, and they activate nothing. Where a publisher states a stricter condition, the stricter condition wins.

| Policy | Proposal | Note |
|---|---|---|
| Minimum retrieval interval | 60 minutes per feed | Written into each source's `minRefreshMinutes` |
| Retention | 14 days where store is permitted, never longer than a source's own limit | Matches the existing project default |
| Excerpts | up to 240 characters, only where excerpts are permitted | Never for a source that forbids changing the feed |
| Publisher images | none initially | V1 fetches no images in any case |
| Article bodies | never retrieved | Feeds only |
| External AI | none | No item text leaves the computer |
| Per-origin limit | One collection batch per origin per 60 minutes: the reviewed feeds of one origin (two for EASA, two for RUSI) are fetched together at most once an hour, plus a robots check | **Approved as the initial direction (section 0).** Enforced in code from pull request 50 and kept across runs |
| Spacing | At least 2 seconds between outbound requests | Approved initially (section 0) |

## 3. Source proposals

The detailed proposals are in `docs/sources/proposed-inactive/personal-p5b-proposed-inactive.json`: **four feed-level sources** (`easa-news`, `easa-press-releases` with the shared `ownerGroup` `easa`; `rusi-latest-publications`, `rusi-latest-commentary` with `rusi`), because the shared pipeline fetches one feed per source and a source's id and counts cannot be split. Each organisation counts once wherever publishers are counted. The file has `kind: proposed-inactive-configuration`, so the loader (`loadPersonalPermissions`, which requires `personal-permissions` and a home binding) refuses it. It is a proposal that can be reviewed, diffed and later promoted by Dream, not a configuration.

### 3.1 EASA: first detailed proposal

* **Feeds proposed:** news and press releases only. The document-library feeds (regulations, certification specifications and similar) are left out because the "save where otherwise stated" reservation is more likely to bite there. Events, calls for tender and suspected unapproved parts feeds could follow after review.
* **Permissions as proposed:** read-display, store and excerpt as `confirmed` on the general reproduction authorisation with acknowledgement (D). Fetch is left `pending` until Dream accepts the interpretation (feeds offered for news readers) and `robots.txt` has been read (I). Transient, categorise, group and analyse stay `pending` (N). Images stay `pending`.
* **Classification (prepared, source-level only):** `institution`, section `aerospace`, homepage `https://www.easa.europa.eu/`, shared ownerGroup `easa` kept for both sources; never the derived independent-news / World defaults.
* **Scope:** one feed address per source, taken from the hyperlink destinations embedded in the archived `EASA-RSS.pdf` (page 2; archive record section 6; current availability untested), link host `www.easa.europa.eu`, 60 minutes, 14 days, 240 characters, attribution line.
* **Item-level restrictions:** `policy-required` (prepared 9 December 2026). The copyright page authorises reproduction "save where otherwise stated", an item-by-item reservation, so `none-declared` is not proposed merely because the feeds belong to EASA. No item policy can be built from existing evidence, because the feed's item structure has never been observed; until one exists the source is unusable, which is the intended fail-closed state. A narrowly bounded structure-only inspection plan is prepared, **not approved and not executed** (`PERSONAL-EASA-STRUCTURE-INSPECTION-PLAN.md`; and `PERSONAL-P5B-ITEM-LEVEL-AND-CLASSIFICATION-PREPARATION.md`, sections 1 and 2, which also record how item-level narrowing holds end to end and two limits that do not affect this configuration).
* **Evidence status is left `pending` deliberately.** The configuration's rule is that a confirmed purpose counts only with archived evidence that includes a hash, a page address and a date. The page addresses are not in the PDFs, so the owner must record them first. Until then **no feature is effective**.

### 3.2 RUSI: narrow reading-only

* Read-display `confirmed` (D), everything else `pending`. Fetch `pending` pending Dream's acceptance of the interpretation (I).
* **Two feed-level sources** from the archived hyperlink destinations on page 2 of `RUSI-RSS-Terms.pdf` (current availability untested), sharing the organisation `rusi`.
* **Narrow by decision (section 0):** headline, functional link, attribution and ordinary retrieval with only the necessary rendering operations. The only retained-state purpose touched is none: the headlines are shown from memory and never kept.
* Scope carries the three conditions (non-commercial, immediate headline and working link, attribution) and the right to ask for cessation.
* **Item-level restrictions:** `none-declared` is accepted in principle (9 December) and prepared, resting only on RUSI's express, narrow, feed-wide reading permission, with the archived terms reviewed for exclusions (none found) and the mode to become `policy-required` first if any feed item is ever seen to state one. It grants no storage, excerpt, grouping or analytical right (preparation document, section 3).
* **Classification (prepared, source-level only):** `institution` (the supported vocabulary has no think-tank type, and `independent-news` would misdescribe it), section `defence`, homepage `https://www.rusi.org/`, shared ownerGroup `rusi` kept.

### 3.3 Other sources (no configuration proposed yet)

| Source | Proposed handling | What must happen first |
|---|---|---|
| **ONS** | Automated collection stays **pending**. Record no permission. The OGL text and bot guidance first. | Archive the OGL v3 text. Archive or manually read the bot guidance. Dream decides whether a contact page URL satisfies "provides a contact". Do not repeat the bots request. |
| **BBC** | Design option only: a pass-through lane for the unchanged BBC News feed, credited and kept apart, with no excerpting, no analysis, no AI. Otherwise not enabled. | Archive the BBC RSS page and metadata licence page. Dream decides whether a private reader counts as "your website". |
| **Guardian** | Nothing proposed. The licence is for article use, not feeds. | Find and archive the Guardian's own feed terms. |
| **Mongabay** | No Public change. Personal reading under the general terms only, if Dream wishes; no duplicate capture of the Creative Commons page (already archived 28 November 2026). | Decide whether item-level licences can be detected from a feed. The general terms alone do not cover automated retrieval. |
| **ESA** | Secondary candidate. Read-display only by interpretation. | Resolve the "compile" restriction question. Archive image terms if ever needed. |

## 4. Assessment grid (nine purposes)

D = directly supported, I = interpretation only, N = not addressed, R = restricted. Only D entries are proposed as `confirmed`.

| Source | read-display | fetch | transient | store | excerpt | categorise | group | analyse | images |
|---|---|---|---|---|---|---|---|---|---|
| EASA | D | I | I | D | D | N | N | N | R |
| RUSI | D | I | N | N | N | N | N | N | N |
| ONS | I | N | I | I | I | I | I | I | R |
| BBC | I | N | N | N | R | R | R | R | R |
| Guardian | N | N | N | R | I | N | N | N | R |
| Mongabay | I | N | N | N | N | N | N | N | R |
| ESA | I | N | N | N | N | N | N | N | R |

## 5. What the code computes from these proposals

The two proposals were run through the real validator (with a placeholder home binding) and `capabilities()`, offline, as of 8 December 2026:

* **As written:** valid, and **no feature is available for either source**, because the evidence records are `pending`.
* **If Dream later records archived evidence (hash, address, date) and accepts the fetch interpretation:** EASA would have read, automatic refresh, local retention and excerpts; categorise, group, analyse and images stay unavailable. RUSI would have read and automatic refresh only; retention and excerpts stay unavailable.

This is a calculation, not a state. Nothing was written to any configuration.

## 6. Outstanding evidence gaps and decisions

**Evidence to obtain** (see the archive record, section 5): OGL v3 text; ONS bot guidance; BBC RSS and metadata-licence pages; EASA `robots.txt` and any bot policy; confirmation of the capture addresses (archive record, section 7: one pass, no re-archiving); ESA image terms; Guardian and Mongabay feed terms.

**Decisions for Dream.** Resolved on 9 December 2026 (section 0): the fetch interpretation for EASA and RUSI, RUSI's individual-user fit, the per-origin batch, the project policy, the pilot priority. **Still open:**
1. Whether the project's Issues page exists, is monitored and meets each publisher's contact requirement (ONS wants a contact in the user-agent). The identifier stays inactive.
2. Confirmation of the capture addresses (archive record, section 7).
3. Item-level mode. EASA: `policy-required` is prepared; whether to approve the exact structure-only inspection plan (`PERSONAL-EASA-STRUCTURE-INSPECTION-PLAN.md`) is Dream's decision, and it cannot start while the contact route is open. RUSI: `none-declared` accepted in principle; the independent first-collection option is in `PERSONAL-RUSI-FIRST-COLLECTION-OPTION.md`. Both are required before P5C.
4. Whether any I-marked purpose beyond the interpretations above should be promoted, and who reviews it (no lawyer has).
5. The BBC pass-through proposal is now prepared (`PERSONAL-BBC-PASS-THROUGH-PROPOSAL.md`, design only). Dream reviews the BBC terms pages by hand; whether the lane is wanted at all is open, and it is not on the route to the first collection.
6. The two Personal item-narrowing limits (preparation document, section 2.1) are approved for a separate corrective pull request (9 December), to be resolved before any `policy-required` source is enabled for real retention. Contact requirements are assessed per publisher in `PERSONAL-CONTACT-REQUIREMENTS-BY-PUBLISHER.md`.

## 7. Not covered here

P5C (any real collection), publisher correspondence, automated archiving, a real Personal home, and any change to Public launch gates, holds or the Public Mongabay record.
