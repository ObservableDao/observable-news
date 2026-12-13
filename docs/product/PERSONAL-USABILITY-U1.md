# Observable Personal: usability milestone U1, the Personal frame

Status: draft PR for review, 13 December 2026. Implements U1 only, as approved by Dream (decisions D1 to D10 and ChatGPT's technical amendments). U2 (the home page and Reading now) and U3 (Sources and Subscriptions) are not started.

## What U1 changes

| Area | Before | After |
| --- | --- | --- |
| Refresh | Only in the menu on a real home (the bar with Refresh was the fictional preview's banner) | A Personal bar on every page at every width, with a solid 44 px Refresh button and a status line. Removed from the menu |
| Status | One long sentence; times in UTC | A line (the state) and a detail line (next eligible time, last attempt, last success), in Europe/London with GMT or BST |
| Today's date | The date the pages were built (11 December shown on 13 December) | The computer's date when the page is served, on generated, dynamic, 404, updating and first-run pages |
| Last attempt | Kept in memory only, lost on restart | A small content-free record in `state/health.json` (`lastRefreshAttempt`), read strictly |
| Phone navigation | Header: Menu, wordmark, Search; tabs: Home, Latest, Briefing, Explore, Saved | Header: wordmark, "Personal" and today's date. Tabs: Home, Latest, Saved, Search, Menu (decision D2) |
| Identity | Public masthead and wording | Wordmark kept, with a restrained "Personal" label; tagline "Your private news reader."; strip "Private reader · No background collection." |
| Masthead time | "Page updated hh:mm" with a live dot | "Kept stories as of …" (a fact of the kept pages), or "No stories kept on this computer yet" |
| Menu | Personal entries ran title and description together; Refresh and status inline | Titles and descriptions on separate lines (the menu's two-line style); no action or status in the menu |
| Sections | Every section in the prominent bars | Sections with kept stories lead the desktop bar and phone grid; every section stays in the menu with its empty page (decision D7) |
| Latest | Self-link when empty | Points to Reading now; when nothing is kept it says so and offers Reading now |
| Public-only wording | "This morning", "Free to read", planned roundups | Removed or reworded in the Personal copy (decision D6). Attribution and licence pages are kept |
| CLI | `grant` and `renew` said Refresh did not use standing approvals yet | "Future manual refreshes may collect this source while its standing approval is active and its retrieval conditions are satisfied. Nothing has been requested." |

Nothing about collection changes. Authorisation gates, approvals, request budgets, deadlines, intervals, spacing, holds and back-off are as merged in PR #65. Refresh stays person-initiated: no state, timer, page load or poll starts a collection.

## How it works

* `src/personal/app/frame.mjs` (new): London time formatting, the attempt record (classification, words, strict validation), readiness, the frame view and the HTML fill. Content-free by construction: times, counts and fixed codes only.
* The Personal copy of the site gains `src/components/PersonalBar.astro` (`ADDED_FILES` in `patches.mjs`). `Base.astro` places it once, after the phone header and before the date strip, so it is the first thing on wider screens and sits under the sticky header on phones. Its markers (`data-obs="…"`) are filled by the server on every HTML response (`fillFrame`, called from `injectMeta`), so a page built on an earlier day still shows today's state. The stored shell carries the same markers, so dynamic pages get them too. The first-run page (no layout yet) carries `BAR_MARKUP` and loads `/_personal/personal.js` from the server.
* **Readiness** comes from the persisted record, never from a request:
  * standing session: `standingReadiness` in `real-run.mjs`, the same selection a Refresh makes (`selectStandingSources`, moved unchanged out of `standingRefresh`), plus, for a source that is not due, the latest end of its interval, the origin's back-off and the origin's batch period. It is injected into the server by `real-session.mjs`; the server still imports no run entry;
  * preview: `intervalWait` in `refresh.mjs`, the rule `refresh()` itself uses;
  * trial: a fixed "single-use trial" state.
  It is cached until an input file changes, the next eligible time passes, or a minute has gone by. When no time can be worked out (an unreadable retrieval record, a not-due source without a time), the bar says why and gives no time.
* **The attempt record**: every press that runs (not a duplicate press during a Refresh) writes `lastRefreshAttempt = { at, outcome, counts, reason? }` under the `state` lock. Outcomes: `refreshed`, `partial`, `not-due`, `unsuccessful`, `unavailable`, `refused`, `none`. Counts: read, not due, failed, deferred, held, blocked, cancelled. Not-due, held and blocked sources are not "eligible", so a source waiting for its interval is never counted as a failure. A record that is not exactly this shape reads as "no attempt recorded"; it is never repaired on reading, and the next attempt replaces it. `lastSuccessfulRefresh` and the per-source fields keep their meaning.
* **Progress**: an optional `onPlan` hook reports how many sources a standing Refresh will try to read (a count, for "1 of 2 eligible sources read so far").
* The page script keeps the bar in step through `/api/state` (local polling only, as before) and holds Refresh busy until the press is answered; the server also refuses a second Refresh while one runs.

## Bar states

| State | Line | Detail |
| --- | --- | --- |
| Ready | Ready to refresh. | Last successful refresh: … |
| Not due | No sources are due yet. | Next eligible refresh: today, 02:55 GMT. … |
| Collecting | Refreshing your sources… | 1 of 2 eligible sources read so far. |
| Progressive | Refreshing your sources… | 20 stories ready to read. Open Reading now |
| Updating pages | Updating your pages… | Last successful refresh: … |
| Refreshed or partial | (readiness) | Last successful refresh: today, 01:55 GMT. Refreshed 1 of 2 eligible sources; 1 failed. |
| Not due, after a press | No sources are due yet. | Last attempt: … No sources were due, so nothing was requested. |
| Unsuccessful | (readiness) | Last attempt: … Refresh unsuccessful; 1 failed. Flagged, with a link to Sources |
| Refused | (readiness) | Last attempt: … Refresh did not run: (plain reason). Flagged |
| Held or not refreshable | No source can be refreshed now. | 1 suspended or held for review. See Sources |
| Unknown | Refresh status is not available. | The retrieval record on this computer cannot be read. (no time) |
| Trial session | Single-use trial session. | Refresh runs the approved plan once. |

The words "up to date" are never used (a source that is not due may well have new material).

## Tests

* `test/personal-frame.test.mjs` FR-U1-1 to FR-U1-9: London times across both clock changes; every attempt outcome and strict validation; every bar state with no invented time; the frame on generated pages built days earlier, on dynamic pages, 404, the updating page after a failed build and the first-run page; a not-due press making no request (preview and standing); opening, navigating, waiting past the eligible time and polling making no request; the next eligible time from a persisted back-off; holds; an unreadable retrieval record (no time, file untouched); restart; older and malformed health files; the layout patches and the Public files untouched; WCAG AA contrast of the bar in both themes from the site's tokens; grant and renew wording.
* CI only, with the actual build and Chrome: P3-B1 checks the fill against the real Astro output and runs `scripts/personal-frame-shots.mjs` (320 to 1440 px, light and dark, 200% zoom, keyboard, layout measurements). RB-3 presses Refresh in the bar (no menu) and records the real, nothing-kept layout before the press, the bar while collecting and after. P3-B3 checks the not-due and failure states in the bar.

## Recorded for U2 and U3 (not implemented)

* One shared transient-content renderer for Home and Reading now; a safe shell fallback when no kept generation exists.
* Progressive updates from a reliable content-change signal, not a rising count alone; replacements, removals and withdrawals handled without the count rising; scroll position and open confirmations kept; back navigation and restored pages checked for stale reading-only material.
* No restricted publisher wording in generated files, persistent browser storage, search indexes, logs or other unauthorised storage. Deliberately saved article URLs and personal notes remain permitted (this corrects the earlier U2 criterion that ruled out every persisted reading-only link).
* Link-only saved entries: the publisher name, a neutral title such as "Saved article link", the destination host and accurate retention wording; notes kept; no headline rebuilt from the URL path.
* U3: Sources and Subscriptions in one place, with subscription, permission, standing approval and operational health shown separately; withdrawal and deletion keep their explicit confirmations.
