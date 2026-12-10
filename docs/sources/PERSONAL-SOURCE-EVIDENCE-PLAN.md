# Observable Personal: source evidence plan (2 December 2026)

**Status: plan only. Nothing here is a permission.** The twelve sources are Dream's preferred *initial research candidates* for Observable Personal, in priority order. No live publisher feed probe, automated evidence acquisition, archiving, hashing, correspondence or real collection is authorised in this round; everything below comes from desk reading already done, from the existing register and from the evidence already on file. Not legal advice. The permission model it feeds is section 6 of `docs/proposals/DUAL-PRODUCT-PROPOSAL.md`.

## 1. Method

* **Two tiers per source.** *Basic reading* means `read-display` and `fetch` (headline and link shown in the person's own reader, feed retrieved politely). *Advanced processing* means `transient`, `store`, `excerpt`, `categorise`, `analyse-group` and `images`. A source can be ready for the first tier and not the second, and the plan says which.
* **Light evidence for basic reading.** Where a publisher's official terms clearly offer a feed to individuals for reader use, the clause, URL and date are enough for the first tier. No legal review is needed for ordinary reading where the official terms establish the use.
* **Reuse before new work.** Open-licence evidence already on file is reused as is (section 6.7 of the proposal); this plan lists only what is missing.
* **Flexible list.** If a publisher offers no suitable feed, or its terms prevent the intended use, the plan recommends a credible alternative rather than spending time on that source. Third-party aggregator feeds (Flipboard, Google News and similar) are not substitutes: they are not the publisher's offer and carry their own terms.
* **Never:** paid subscriptions, paywall bypass, credentials, cookies, full-article scraping.
* **When evidence is eventually acquired** (separately authorised, one source at a time, manual, on Dream's laptop, following the earlier inspection-runbook pattern): record the official terms and feed-terms URLs, archive them with a hash, and read them against the eight purposes. Not before approval.

## 2. The twelve candidates

Vocabulary note (6 December 2026): "Ready" and "Desk-supported" below are research labels about layers A and B (see `PERSONAL-TERMS-RESEARCH-2026-12-06.md` section 0). They are not Personal permission states: no Personal configuration exists, so nothing here is effective at runtime, and no collection is authorised.

Status key: **Ready** = evidence on file supports the stated tier; **Desk-supported** = an official page was read in this project's desk research but is not archived or hashed; **Unverified** = only secondary or archived copies seen; **Blocked** = no suitable official feed or access route.

| # | Source | Official feed known? | Evidence on file | Basic reading | Advanced processing | What is needed | Alternative if unsuitable |
|---|---|---|---|---|---|---|---|
| 1 | BBC News | BBC publishes RSS feeds; current terms not verified (`bbc-news` is `terms-unverified` in `config/source-candidates.json`; terms seen only in 2005 to 2008 pages) | None official | Unverified | Unverified | Official current BBC RSS terms page and its personal and non-commercial conditions, archived with a hash; confirm whether use in a local reader that stores items is covered | If terms exclude storage or analysis: use `read-display` and `transient` only, or substitute The Guardian or ONS for general news |
| 2 | Reuters | No. Reuters ended its public RSS feeds in June 2020 | None | Blocked | Blocked | Nothing reachable without a paid or licensed route | Drop; use BBC, The Guardian and AP-equivalent coverage from permitted feeds. Third-party Reuters-derived feeds are not used |
| 3 | Associated Press | No official feed (AP stopped its own feeds in 2024; remaining routes are third-party Flipboard or Google News feeds) | None | Blocked | Blocked | A publisher-offered feed, which is not known to exist | Drop; nothing from AP via an intermediary. General-news cover comes from BBC and The Guardian |
| 4 | The Guardian | Open Platform exists and is in the register (`the-guardian`, feed not verified, all text purposes `pending`, images `not-permitted`). Terms were seen only on a third-party mirror (personal and non-commercial use; limits on machine-learning use) | Register entry only | Unverified | Unverified | Official Guardian site terms and Open Platform terms archived and hashed, read against each purpose (note the machine-learning limit against `categorise` and `analyse-group`); the Open Platform key arrangements (a key is a credential: only if the terms allow a personal key, and only with Dream's decision, since credentials are excluded by default) | The Guardian's public section RSS feeds only if the official terms allow reader use; otherwise BBC and ONS |
| 5 | RUSI | Yes. Official RSS page `rusi.org/rusi-rss-feeds` | Official terms read in desk research (not archived): feeds offered to individuals for RSS-reader use under non-commercial, attribution, linking and other stated conditions | **Desk-supported: promising first candidate** | Not covered: nothing seen about retention, excerpts, grouping or images | Archive and hash the page; transcribe the conditions; confirm per-purpose whether storing the feed summary and grouping fall within "RSS reader use" | If storing is not covered: `read-display` and `fetch` only; link out |
| 6 | Royal Air Force | News is published on GOV.UK and the RAF site. GOV.UK is **excluded** pending the existing decision (`GOVUK-MOD-DECISION.md`); the route is the defence coverage route | Existing GOV.UK and MOD licence analysis (`MOD-LICENCE-ANALYSIS.md`, `DEFENCE-COVERAGE-ROUTE.md`); `mod-news` is `needs-clarification` | Pending the existing GOV.UK decision | Pending | A decision on whether the GOV.UK exclusion applies to Personal (it carries over by default, section 6.7 of the proposal); if RAF items appear under OGL on GOV.UK, the licence evidence exists already | The RAF's own site feed if one exists and its terms allow; `dstl` and `nato` as defence alternatives (`terms-found-needs-archive`, `needs-clarification`) |
| 7 | FlightGlobal | Behind a subscription paywall; free headlines exist but terms and feed status are unknown | None | Blocked for full use | Blocked | A free, publisher-offered feed with terms, which is not known | Aviation cover from `easa`, `aaib`, `caa` (note `caa` is `terms-restrictive`) and UK Defence Journal if its terms are found; ANS-style aviation newswires only if a permitted feed is shown |
| 8 | UK Defence Journal | Site feed likely, but no terms found (`uk-defence-journal` is `no-terms-found`) | None | Unknown | Unknown | Any published terms or contact route (contact is not authorised); absence of terms is not permission | RUSI, Dstl, NATO, and `mod-news` for defence; otherwise drop |
| 9 | NASA | Yes; in the register (`nasa`, feed `https://www.nasa.gov/news-release/feed/` marked verified; all text purposes `pending`, media-guidelines basis) | Register entry; the NASA evidence audit (`EVIDENCE-AUDIT-GV-NASA-2026-12-02.md`); NASA text rights are **pending** | Pending; the hold on text rights carries over to Personal by default | Pending | The outstanding NASA text-rights question (media guidelines cover mainly imagery and brand use); same evidence as the Public track, not a new line of work | Use as headline and link only if `read-display` is established; ESA as a space alternative |
| 10 | ESA | In the register (`esa`; feed not yet verified, all text purposes `pending`, images `not-permitted`) | Register entry only | Pending | Pending | The ESA terms and feed location, archived with a hash | ESO (`terms-found-needs-archive`) and NASA for space |
| 11 | World Nuclear News | Yes, an RSS feed exists. The World Nuclear Association has a content-licence page, but whether it applies to WNN's feed is unknown | None | Unverified | Unverified | The WNN site terms and the licence page's scope, archived and hashed | If unsuitable: nuclear coverage from `gov-uk` (excluded), Dstl, ONS energy statistics, or a general feed filtered by the nuclear-energy overlay |
| 12 | Ars Technica | Yes, `arstechnica.com/feed/`; terms not retrieved | None | Unverified | Unverified | Official terms and the feed's conditions, archived and hashed | `the-conversation-uk` or `tech-policy-press` (both in the register, each with its own evidence), accepting that neither is an equivalent general technology feed |

## 3. Existing-evidence sources also considered

| Source | Evidence on file | Basic reading | Advanced processing | Notes |
|---|---|---|---|---|
| ONS | Register `ons`: OGL v3.0, verified release-calendar feed; fetch, analyse, group, headline and excerpt `confirmed`; images `pending` | **Ready** | **Ready**, subject to OGL attribution | The model case for reuse without new evidence. Carry over the attribution rendering the Public build already applies |
| Mongabay | Register `mongabay`: CC BY-ND 4.0, verified feed; fetch, analyse, group and headline `confirmed`; excerpt `pending`; images `not-permitted` | **Ready** | Partly ready: the licence's no-derivatives term must be read against excerpting and categorisation before those are relied on in Personal | Reuse the existing evidence; do not repeat the audit |

## 4. Reading of the table

* **Ready now** (evidence already on file, for the first tier and in two cases the advanced one): ONS, Mongabay. Neither needs new evidence.
* **Promising and cheapest next:** RUSI, because its official terms were already read and clearly address RSS-reader use by individuals. One archived page would raise it to Ready for basic reading.
* **Pending on existing Public workstreams, not new work:** NASA text rights, GOV.UK for RAF, MOD and Dstl, ESA's terms.
* **Needs official terms found:** BBC, The Guardian, World Nuclear News, Ars Technica, UK Defence Journal.
* **No suitable route, recommend dropping:** Reuters, Associated Press (no official feed), FlightGlobal (paywalled).

A first Personal starter set, if a real-collection approval is later given, could realistically be ONS, Mongabay and RUSI (basic reading) plus whichever of BBC, The Guardian, NASA, ESA, World Nuclear News and Ars Technica have their terms found and archived by then. That is a recommendation about order of work, not a permission.

## 5. Coverage against Dream's topics

| Topic | Candidates | Gap |
|---|---|---|
| General news and international affairs | BBC, The Guardian (unverified); `the-conversation-uk`, `propublica`, `global-voices` (held) from the register | Mainstream general news depends on BBC or Guardian terms |
| UK politics and economics | `uk-parliament`, `bank-of-england`, `ons` from the register | Largely covered by existing evidence |
| Science, space, technology and AI | NASA, ESA, Ars Technica; `knowable-magazine`, `undark`, `tech-policy-press` from the register | Ars Technica terms; NASA text rights |
| RAF, defence, aerospace and civil aviation | RUSI, RAF, UK Defence Journal; `dstl`, `nato`, `easa`, `aaib`; FlightGlobal blocked | Defence depends on the GOV.UK decision; aviation trade press is paywalled |
| Nuclear energy | World Nuclear News; ONS and Dstl as partial sources | WNN licence scope unknown |

## 6. What this plan does not do

It does not authorise any feed fetch, probe, archive, hash, correspondence, account or collection; it does not release the Global Voices hold, restore NASA text rights, enable GOV.UK profiles, or contact any publisher or the MOD; and it does not state that any source is lawful to use. Each of those stays a separate decision, and the first step of any acquisition is Dream's approval of a named source.

Update, 8 December 2026: nine documents are archived and read; see `PERSONAL-EVIDENCE-ARCHIVE-2026-12-08.md` for what remains. ONS automated collection stays pending.

## Update, 9 December 2026

The starter-set sentence above is superseded: the first limited pilot candidates are **EASA** (news and press releases, two feed-level sources) and **RUSI** (latest publications and latest commentary, two feed-level sources, narrow). ONS waits on its access conditions; BBC is a narrowly scoped pass-through proposal only; Guardian and Mongabay wait on their outstanding evidence questions; ESA is secondary. See `PERSONAL-P5B-SOURCE-PROPOSALS.md` section 0. The shortest practical route from here to a first-collection proposal is in the pull request description for the source evidence (documentation only: nothing here authorises a request).
