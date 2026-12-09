# Category labels and search results: findings and changes

Draft, 9 December 2026. Fictional data only. Nothing here collects, requests or activates anything.

## 1. Where the missing categories came from

Both places, for different pages.

| Page | Cause | Layer |
|---|---|---|
| Personal: Saved stories, Reading history, Reading now | The server wrote these pages itself and printed only the publisher's name. The category the build had already assigned to the story was never consulted. | Rendering |
| Personal: the saved list the page script shows | `cat` was filled with the *publisher's name*, so a publisher stood where a category was expected. | Rendering |
| Public: Save button | `sectionName()` returns "News" for a story with no section, so the browser saved a category that nobody assigned. | Rendering (and an invented label) |
| Public and Personal: Search | Results carried only a title and a snippet. Pages declared neither kind nor section, and every page's whole `<main>` was indexed, so buttons, kickers, notes and table headings reached snippets. | Index declaration |
| Stories with no label even on the news pages | A source that may be categorised and lists several sections leaves a story untagged when no rule or publisher category matches. That is the build's own answer and is kept. | Metadata (by design) |

The bookmark and the reading history store no category. They did not need to, and now they must not: the label is looked up when the page is made.

## 2. What changed

**Personal pages (`src/personal/app/category.mjs`).** A label is one of two things that already exist:

1. What the live build assigned to the story (a `sectionOf` entry in the generation's own map, written beside `groupOf` and `leadOf` and retired with the generation), with how it was decided (a `sectionBasis` entry beside it). Inside the build the build's answer stands, including "no section".
2. For a story that is not in the build (keeping time ended, wording withdrawn, kept stories deleted, reading-only), the source's own reviewed section from the configuration, only where it is a subject section. UK and World are never supplied this way (section 4).

**Story-level and source-level labels are told apart.** A label is *story-level* when the build classified that story itself (a publisher category or a headline rule): it reads `Defence`. A label is *source-level* when only the source's own subject stands in (the build's single-section default, or the reviewed section outside the build): it reads `Defence source`, so a page never implies that every article from a specialist institution concerns the institution's main subject. A map written without a basis is read as source-level. A source-level answer that would be UK or World is not shown at all, inside the build or outside it: that would be the publisher's location standing for the event's. A story the build itself classified as UK or World keeps that label. The basis is read from the generation's map when the page is made; nothing about it is stored with a bookmark or the history.

A source that declares no section gets no label from either. The shared pipeline defaults an undeclared source to World; that is a default, not a classification anyone reviewed.

When classification is withdrawn or expires, the build is rebuilt without it, the label disappears, and the saved link, the person's note and the publisher's name stay. No new store, no new retention path, no analysis of headlines on these pages. Reading-only stories get no item-level category: classifying them would be new analysis of reading-only material and belongs with P5C, which has not started.

Labels use the section's own colour class (`k-<token>`) and the existing small-capitals style. The publisher stays beside the label, and the time stays on history and reading-now rows.

**Public Save button.** No section means no category (not "News"). The section's colour token is saved with the name so the Saved list on Explore can colour it. The list shows `Category · Publisher` where both are known.

**Search.**

- Pagefind's own capabilities were used and nothing else was added. Each indexed page declares `data-pagefind-filter="kind:…"` (story, section, briefing, library, history) and, where it has one, `section:<id>`. Filters are returned with each result, are not searched as text, and need no analysis. Metadata (`data-pagefind-meta`) was not used for these because it is searched as text, which would make every UK page match "UK".
- Interface-only wording is excluded with `data-pagefind-ignore`: Save buttons, section kickers, times, the story page's grouping notice, comparison controls, table headings and caption, original-link cells, the timeline and its note, the feed's filter bar, and the section page's header labels. Publisher names, headlines, permitted excerpts and the editors' own text stay indexed. The headline element is not hidden, so it still supplies the result title.
- Results show `Section · Kind` above the title (for example `UK · Story`; `Defence source · Story` where the section is only the source's subject), then the title once, then a line naming the publisher or publishers (`Source: …` or `Sources: …`), then the snippet. The publisher line is built from each story page's own `publisher:<source id>` filters and the search page's id-to-name list, so it is shown whether or not the snippet is, and whether or not the snippet happens to contain the name. A story with no useful snippet still shows it. Names are escaped; an id the page does not list names nothing. The snippet has the headline removed wherever it repeats, and is left out when fewer than three words remain. Only the headline is removed; no other wording is judged.
- `site/scripts/search-checks.mjs`, run by `check-dist.mjs`, fails the build when a story fragment has no publisher filter or a section basis other than `story` or `source`, when an indexed page lacks a known kind, when a section filter is malformed, when a fragment in the built index has no kind or title, or when the story page's own control wording (list in the script) appears in the index.

## 3. Page types in search

| Kind | Pages | Shown as |
|---|---|---|
| story | `/story/<id>/` | `Section · Story`, then `Source: <publisher>` |
| section | `/<section>/` | `Section · Section` |
| briefing | `/briefing/<date>/` | `Briefing` |
| library | explainers under `/library/` | `Section · Library` |
| history | History & Impact pieces and subject pages | `History & Impact` (with section where the piece has one) |

Definitions, evidence checks and other library kinds are not indexed pages today and are unchanged.

## 4. Classification direction (recorded; not implemented here)

Retained: the existing main navigation sections. No new section, no new tag, no taxonomy expansion in this PR.

- UK and World mean *where the event happened*. A murder investigation in London is UK. A criminal trial in France is World. A specialised subject section wins where it fits better: RAF aircraft procurement is Defence, UK inflation reporting is Economy, NASA lunar missions are Space.
- A publisher's location is not an event's location. For that reason the source-level fallback above never supplies UK or World, and a place lexicon alone would not be a sufficient basis for event location: publisher location, nationality and incidental place mentions (a French minister in a London story, a UK company's French plant) must not decide it. Event-location classification is accepted as the direction and its implementation is deferred.
- Primary sections and narrower topic tags stay distinct. Crime, Courts and RAF are candidate topic tags for later; none is added.
- Where automatic classification is unavailable, only a reviewed source-level subject section is used. Nothing is invented where metadata and permissions do not support it.

**What the existing mechanism covers, and what it does not.** Publisher categories (for example "UK news", "world") and a short list of subject phrases already classify, only where analysis is permitted. There is no rule that reads an event's location from a headline, and the title rules have no pattern for "RAF" or "NASA". Event-location classification would need a place lexicon and would change how the Public site classifies; it is a separate, approved change. This PR does not make it.

**A finding to decide, not changed here.** The shared build gives a single-section source's stories that section when nothing else applies (`taxonomy.mjs`, `launchDefaults`). For a general-news publisher declared as `uk`, that makes publisher location stand for event location on the news pages themselves. Personal Saved agrees with the news page it came from, so it shows that answer; changing the build is a Public-affecting change and is left for review.

## 5. Evidence

| Evidence | Where |
|---|---|
| Category rules, build map, label markup, Saved, Reading history, Reading now, expiry, deletion, withdrawal, undeclared source, no stored category, no reading-only wording on disk | `test/personal-categories.test.mjs` (8 tests), run locally and in CI |
| Search snippet tidying, result rows, kicker, escaping, page and index checks, template declarations | `test/search-results.test.mjs` (10 tests), run locally and in CI |
| Real Pagefind index: every indexed fragment has a kind and title and holds no interface wording; every indexed page declares one kind | `site/scripts/check-dist.mjs`, CI only (Astro and Pagefind are not available in the development sandbox) |
| Results show a kind and do not repeat the headline in a real browser | `site/scripts/browser-checks.mjs`, CI only |

Not tested by hand: how the snippets actually read on a built site. Pagefind builds excerpts from the indexed text around a match; the exclusions above remove known interface wording, but the real wording of snippets can only be judged on a built site. That is the item to look at in the Windows check.

## 6. Left alone

Public launch gates, existing holds, frozen experimental grouping, the Public organisation-based publisher cap, the shared build's ranking, grouping and taxonomy, and everything about collection and permissions.
