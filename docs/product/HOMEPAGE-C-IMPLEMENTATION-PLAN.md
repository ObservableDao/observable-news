# Homepage layout, refined direction C: narrowly scoped implementation plan (6 December 2026)

**Status: plan for Dream's review. Nothing is implemented.** It is separate from P4 and from P5. Dream approved the refined C direction over A and B on 6 December; the arrangements are shown in the design canvas "Observable homepage layout: refined direction C (proposal)" (eight boards: desktop and phone, each with and without imagery and the Bigger Picture, and a sparse-news day; the Theme tweak on each board shows the dark view).

## The agreed design

- A main editorial column of about 60% of the available width: the lead story with a prominent headline, then the Bigger Picture **directly beneath and attached to the lead** where one exists, then secondary stories below (two companions with a line of summary, then compact rows).
- A right rail that is **primarily Latest and the Daily Briefing**. The briefing card is a summary (how many stories, shaped by which topics, any shortfall); it does not list stories, so it cannot duplicate the main selection.
- **No story appears twice within the main editorial selection.** Latest stays chronological and may overlap the main column; it is a different list with a different job. (If Dream prefers that Latest skip stories already shown above, that is a one-line change; it is not assumed.)
- **Sparse days adapt**: only stories that exist are drawn; no empty bands, boxes or placeholders; the rail shortens; the briefing card states the shortfall in the same words the briefing page uses.
- **No reliance on licensed imagery.** An image is optional (Public only, with its credit and licence as now). With no image the layout is complete; with no Bigger Picture the lead headline grows and the companions move up.
- The newspaper identity stays: the Observable masthead, existing typography (Crimson Text and DM Sans), navigation, colours, section kickers and the Public and Personal product marks.
- **One shared layout for Public and Personal.** Product differences stay where they are today: the Personal band, the Personal menu items and the absence of publisher imagery.

## What exists today (from `site/src/pages/index.astro`)

The lead is a three-column band (lead text, optional image, Bigger Picture) that collapses to two columns with no image; a full-width Top stories section follows with Latest as its right column; then the AI desk, the Daily Briefing, History and Impact and Make it yours. With neither image nor Bigger Picture the lead text sits in the left 40% and the rest of the band is empty (board "Current" in the earlier proposal). The selection logic already tracks used story ids when it builds Top stories, so the "no duplicates" rule extends something that exists.

## Scope (the smallest change that delivers the design)

In scope:
1. `site/src/pages/index.astro`: the lead and Top stories sections become one two-zone region: main column (lead, Bigger Picture, companions, rows) and a rail (Latest, briefing card). The existing selection variables (`H.lead`, `H.top`, `H.justIn`, the `used` set) are reused; the only logic added is to guarantee the lead is not also in the top list and to build the sparse-day case from what exists.
2. `site/src/styles/site.css`: homepage grid rules (60% main column, rail, gaps) and the breakpoints below. No change to type, colour or spacing tokens.
3. A small briefing-card component (or an inline block) fed from the existing briefing edition data on Public and from the Personal briefing on Personal, with the shortfall wording unchanged.
4. `BiggerPicture.astro`: placement only (attached under the lead); content, summary variant and data unchanged.
5. Tests (below).

Out of scope: ranking, grouping, attribution, credit and permission rules; the snapshot schema; the AI desk, History and Impact and Make it yours modules (they keep their current order below the new region); section pages; the Personal runtime; new dependencies; any change to the Public launch gates or evidence.

## Breakpoints and order

- **1100 px and above:** two zones, main about 60%, rail the remainder, column gap about 56 px.
- **About 700 to 1100 px:** the rail moves below the main column; Latest uses two columns; the briefing card sits above Latest.
- **Below 700 px (phone):** one column in this order: lead (image first if present), Bigger Picture, companions in ranking order, briefing card, Latest. The reading order in the page source is the same as the visual order on phone, and the rail is a labelled `aside`, so keyboard and screen-reader order match what is seen. The existing mobile briefing banner and tab bar are unchanged.

## Verification plan

- **Behaviour at four widths** (1440, 1024, 768, 390) in both themes, with fictional data and four variants (image and Bigger Picture; Bigger Picture only; neither; sparse day): no horizontal overflow, no empty band, each story once in the main selection, the Bigger Picture directly under the lead, DOM order equal to phone visual order.
- **Accessibility:** axe with zero violations on the homepage in every variant, a single `h1`, a labelled rail landmark, link and button contrast at least 4.5:1, touch targets at least 44 px on phone.
- **Visual regression:** representative screenshots and layout fingerprints for the home page, using the infrastructure introduced for Personal (fingerprints with a tolerance, screenshots logged from CI), extended to the Public preview build. Fictional data only.
- **Budgets:** Public page budget (80 kB), largest page, build-time comparison against the pinned reference and against `main` (+10% budget, 7% warning) and the Personal page sizes; the homepage HTML is expected to stay about the same size because modules move rather than being added.
- **No policy drift:** the existing attribution, credit, ranking and wording tests must pass unchanged; none is edited to make the layout pass.

## Order of work and effort

One pull request, draft, after Dream approves this plan: layout and CSS, the briefing card, the tests above. Then Dream's visual review of the CI screenshots. Claude Sonnet 5.5 at medium effort. Risks: the existing homepage tests that mention the Top stories section and the Latest column (`test/personal-app.test.mjs` and the site behaviour checks) will need their selectors updated deliberately and reported; the three-column lead's image sizing rules in `site.css` (`.g-lead`, `.lfig`) are removed or replaced, which needs care for Public pages that have licensed images.

## Decisions for Dream

None block starting. Three small choices have defaults: Latest may overlap the main column (default); the briefing card is a summary without story titles (default); and the Daily Briefing module that already sits lower on the page is kept for now beside the new rail card, with its retirement left to a later decision once Dream has seen both on real screens (default).
