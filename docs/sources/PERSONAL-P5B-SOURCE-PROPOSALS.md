# Observable Personal P5B: source proposals and evidence gaps (8 December 2026)

**Status: documentation and proposed inactive configuration only.** This is the P5B preparation Dream authorised on 8 December 2026. It activates nothing: no source is added to any real configuration, no permission is recorded, no feed is requested, no one is contacted, and no collection plan is approved. P5C (the first real collection) needs separate explicit approval. Findings are in `PERSONAL-SOURCE-FINDINGS-2026-12-08.md` and evidence in `PERSONAL-EVIDENCE-ARCHIVE-2026-12-08.md`.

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
| Per-origin limit | **proposed:** one refresh of an origin's approved feeds per 60 minutes, so two EASA feeds are fetched together at most once an hour, plus a robots check | A decision for Dream; stricter than per-feed alone, and needed where one origin serves several feeds |

## 3. Source proposals

The two detailed proposals are in `docs/sources/proposed-inactive/personal-p5b-proposed-inactive.json`. The file has `kind: proposed-inactive-configuration`, so the loader (`loadPersonalPermissions`, which requires `personal-permissions` and a home binding) refuses it. It is a proposal that can be reviewed, diffed and later promoted by Dream, not a configuration.

### 3.1 EASA: first detailed proposal

* **Feeds proposed:** news and press releases only. The document-library feeds (regulations, certification specifications and similar) are left out because the "save where otherwise stated" reservation is more likely to bite there. Events, calls for tender and suspected unapproved parts feeds could follow after review.
* **Permissions as proposed:** read-display, store and excerpt as `confirmed` on the general reproduction authorisation with acknowledgement (D). Fetch is left `pending` until Dream accepts the interpretation (feeds offered for news readers) and `robots.txt` has been read (I). Transient, categorise, group and analyse stay `pending` (N). Images stay `pending`.
* **Scope:** the two feed addresses (absolute forms inferred from the page's site-relative paths, **to confirm** from the live links), link host `www.easa.europa.eu`, 60 minutes, 14 days, 240 characters, attribution line.
* **Evidence status is left `pending` deliberately.** The configuration's rule is that a confirmed purpose counts only with archived evidence that includes a hash, a page address and a date. The page addresses are not in the PDFs, so the owner must record them first. Until then **no feature is effective**.

### 3.2 RUSI: narrow reading-only

* Read-display `confirmed` (D), everything else `pending`. Fetch `pending` pending Dream's acceptance of the interpretation (I).
* **Feed addresses are empty** because the capture shows the channel names only; they must be recorded from the live links.
* Scope carries the three conditions (non-commercial, immediate headline and working link, attribution) and the right to ask for cessation.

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

**Evidence to obtain** (see the archive record, section 5): OGL v3 text; ONS bot guidance; BBC RSS and metadata-licence pages; EASA `robots.txt` and any bot policy; RUSI and EASA feed addresses from the live links; page addresses for all nine captures; ESA image terms; Guardian and Mongabay feed terms.

**Decisions for Dream** (none has been assumed):
1. Accept or reject the interpretation that feeds offered for readers support automatic retrieval by Observable Personal (EASA, RUSI).
2. Whether the project's Issues page exists, is monitored and meets each publisher's contact requirement (ONS wants a contact in the user-agent). The identifier stays inactive.
3. Whether the per-origin limit in section 2 is wanted.
4. Whether RUSI's "individual user or non-profit organisation" covers the way Observable Personal is operated.
5. Whether the BBC pass-through lane is worth pursuing.
6. Whether any of the I-marked purposes should be promoted after review, and who should review them (no lawyer has).

## 7. Not covered here

P5C (any real collection), publisher correspondence, automated archiving, a real Personal home, and any change to Public launch gates, holds or the Public Mongabay record.
