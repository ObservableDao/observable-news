# Homepage layout, refined direction C: narrowly scoped implementation plan (revised 8 December 2026)

**Status: approved by Dream on 8 December, subject to the decisions recorded below, for implementation in a separate draft pull request using fictional content only. Implementation is not part of PR #48.** It is separate from P4 and from P5. The arrangements are shown in the design canvas "Observable homepage layout: refined direction C (proposal)" (eight boards: desktop and phone, each with and without imagery and the Bigger Picture, and a sparse-news day; the Theme tweak on each board shows the dark view).

## Dream's decisions (8 December), and how this plan applies them

| # | Decision | How it is applied |
|---|---|---|
| 1 | Latest may overlap stories in the main editorial column; preserve chronological integrity | Latest stays strictly chronological, newest first, and is built from the same data as today. It is not filtered against the main selection and is not re-ordered. |
| 2 | The briefing rail card shows edition information and a link, without repeating story titles | The card shows the edition (date, edition label, story count, any shortfall) and a link to the briefing. No story titles. |
| 3 | Retain the existing lower Daily Briefing module only if it has a distinct purpose; avoid unnecessary duplication | The lower module lists the first briefing stories and the round-up links, which the rail card does not. It is kept for that purpose only. Where the rail card and the phone briefing banner would both appear, only one is shown (below). If the lower module cannot be justified on the finished page it is reported, not silently removed. |
| 4 | Keep the Bigger Picture directly beneath its associated lead | The Bigger Picture is placed immediately under its lead, attached to it, in the main column at every width. It is never moved into the rail or separated by other stories. |
| 5 | Preserve the existing desktop sidebar, full navigation, mobile tab bar and Observable identity; the simplified proposal navigation is not a replacement | `Base.astro` and its navigation are not changed. The proposal's simplified navigation is not implemented. The change is confined to the main region of the home page. |
| 6 | Retain publisher attribution and publication times in Latest | Each Latest entry keeps its publisher attribution and its publication time exactly as today. |
| 7 | Constrain licensed image sizes, especially on phone, so important headlines are not pushed far down | The lead image has a bounded height (a fixed aspect ratio and a maximum height on phone) so the headline appears within the first screen of a typical phone; secondary stories use small thumbnails or none. The check measures the headline's vertical position at 390 px. |
| 8 | Adapt gracefully when the lead, imagery, Bigger Picture, Latest or briefing content is unavailable | The degradation matrix below, each case with a test and a screenshot. |
| 9 | Render only permitted excerpts, imagery and contextual material | The page reads the same permission-filtered snapshot fields it reads today. No new field is read; no excerpt, image or context is shown that the existing rules would not show. |

Also: the page must keep existing ranking, grouping, permissions, attribution, accessibility, responsiveness and performance. The shared layout applies to Public and Personal. Fictional content only.

## The agreed design

- A main editorial column of about 60% of the available width: the lead story with a prominent headline, then the Bigger Picture **directly beneath and attached to the lead** where one exists, then secondary stories below (two companions with a line of summary, then compact rows).
- A right rail that is **primarily Latest and the Daily Briefing** (edition card with a link; no story titles).
- **No story appears twice within the main editorial selection.** Latest is a different list with a different job and may overlap the main column.
- **Sparse days adapt**: only stories that exist are drawn; no empty bands, boxes or placeholders; the rail shortens; the briefing card states the shortfall in the same words the briefing page uses.
- **No reliance on licensed imagery.** An image is optional (Public only, with its credit and licence as now).
- The newspaper identity stays: the Observable masthead, existing typography (Crimson Text and DM Sans), the existing sidebar and navigation, colours, section kickers and the Public and Personal product marks.
- **One shared layout for Public and Personal.** Product differences stay where they are today.

## Graceful degradation matrix

| Missing | Result |
|---|---|
| Lead story | The first available story takes the lead position; if there are none, a single plain "no stories yet" line replaces the main column and the rail still renders what exists |
| Image | Complete layout without an image; the headline grows slightly; no empty frame |
| Bigger Picture | The lead is followed directly by the companions; no empty box |
| Companions or rows | Only those that exist are drawn; no placeholders |
| Latest | The Latest block is omitted; the rail shows the briefing card alone, or is omitted if both are absent and the main column widens to a readable measure |
| Briefing | The card is omitted, or states its shortfall in the briefing page's own words |
| Everything but one story | One lead, no rail, a readable single column |

## What exists today (from `site/src/pages/index.astro`)

The lead is a three-column band (lead text, optional image, Bigger Picture) that collapses to two columns with no image; a full-width Top stories section follows with Latest as its right column; then the AI desk, the Daily Briefing, History and Impact and Make it yours. With neither image nor Bigger Picture the lead text sits in the left 40% and the rest of the band is empty. The selection logic already tracks used story ids when it builds Top stories, so the "no duplicates" rule extends something that exists.

## Scope (the smallest change that delivers the design)

In scope:
1. `site/src/pages/index.astro`: the lead and Top stories sections become one two-zone region: main column (lead, Bigger Picture, companions, rows) and a rail (Latest, briefing card). The existing selection variables are reused; the only logic added is to guarantee the lead is not also in the top list and to render the sparse cases.
2. `site/src/styles/site.css`: homepage grid rules (60% main column, rail, gaps), image-size limits and the breakpoints below. No change to type, colour or spacing tokens.
3. A small briefing-card block, fed from the existing briefing edition data, with the shortfall wording unchanged.
4. `BiggerPicture.astro`: placement only; content, summary variant and data unchanged.
5. Tests (below).

Out of scope: `Base.astro` and navigation; ranking, grouping, attribution, credit and permission rules; the snapshot schema; the AI desk, History and Impact and Make it yours modules; section pages; the Personal runtime; new dependencies; any change to the Public launch gates or evidence.

## Breakpoints and order

- **1100 px and above:** two zones inside the main region, main about 60%, rail the remainder. The existing sidebar rail (at 1200 px and above) is untouched, so the content region is narrower than the full window; the 60% is of the content region.
- **About 700 to 1100 px:** the home rail moves below the main column; Latest uses two columns; the briefing card sits above Latest.
- **Below 700 px (phone):** one column in this order: lead (image first if present, height-bounded), Bigger Picture, companions in ranking order, briefing card, Latest. Source order equals visual order, and the rail is a labelled `aside`. The existing mobile briefing banner and tab bar are unchanged. Because the banner already links to the briefing on phones, the rail briefing card is shown only where the banner is not (641 px and above), so there are not three entry points to one briefing.

## Verification plan

- **Behaviour at four widths** (1440, 1024, 768, 390) in both themes, with fictional data and variants (image and Bigger Picture; Bigger Picture only; neither; sparse day; no lead; no Latest; no briefing): no horizontal overflow, no empty band, each story once in the main selection, the Bigger Picture directly under the lead, DOM order equal to phone visual order, the headline within a stated vertical position on phone.
- **Accessibility:** axe with zero violations on the homepage in every variant, a single `h1`, a labelled rail landmark, contrast at least 4.5:1, touch targets at least 44 px on phone.
- **Real browser screenshots** for both products (Public preview and Personal), both themes, desktop and phone widths, and the sparse-news scenarios, returned before merge approval is requested. Fictional data only.
- **Budgets:** Public page budget (80 kB), largest page, build-time comparison against the pinned reference and against `main` (+10% budget, 7% warning) and the Personal page sizes.
- **No policy drift:** the existing attribution, credit, ranking and wording tests pass unchanged; none is edited to make the layout pass. Selectors in tests that mention the old Top stories band are updated deliberately and listed.

## How sparse variants are produced

Sparse-news variants are built from the existing fictional fixtures by a test-only variant parameter that removes stories, images, the Bigger Picture, Latest or the briefing from the fictional snapshot before the build. It is used only by the browser checks and changes no production default. Astro builds only in CI, so the screenshots come from CI.

## Order of work and effort

One draft pull request, separate from PR #48 and from P5A, not merged automatically. Claude Sonnet 5.5 at medium effort.

## Recorded for later review: mobile header (not part of this pull request)

The measured headline position on a 390 px phone is about **689 px with imagery and 448 px without** (before any Bigger Picture). On both, the chrome above the lead (the Personal or demonstration banner, masthead, briefing banner and navigation) takes a large share of the first screen. A narrowly scoped refinement is recorded here for a later, separate review:

* **Scope:** only how much vertical space the header and the briefing banner take on phone widths, for example a more compact banner, a single-line masthead or a collapsed briefing banner on the homepage. Candidate measure: the lead headline within the first viewport (about 844 px) on the 390 px phone with imagery.
* **Out of scope:** any redesign of navigation, the tab bar, the menu, or the desktop header; no change to the homepage composition, ranking or wording.
* **How to review it:** measure the same positions again on the fictional variants in both products and both themes, and compare screenshots with this pull request's as the baseline.
* **Not done here** so that this pull request does not grow. No code in this pull request changes the header.

## Personal wording about when the briefing is selected (second review)

Public says the briefing is selected each morning, the same for every reader. Personal's briefing is built on this computer when the person refreshes, from a rolling 24-hour window, and is shaped by their topics, so that claim is replaced in Personal's own copy of every surface that carried it: the menu entry, the briefing page description, the "Get the briefing" note, the short-edition and Bigger Picture notes, the about page and the briefing-method paragraph on the sources page. Public wording is not changed. `test/p4-briefing-rules.test.mjs` (R17) applies the patches to those files and fails if the Public claim survives in the Personal copy, or if Public loses its own wording. The "This morning" label above the briefing link on the home page is a time-of-day label, not a claim about scheduling or sameness, and was left as it is.
