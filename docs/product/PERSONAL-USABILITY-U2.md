# Observable Personal usability U2: reading experience and dynamic home page

Status: draft PR, for independent review. It implements the approved usability design (decision D1, design H2, and the technical amendments recorded for U2), with Dream's four findings from the U1 Windows preview. Refresh on open, U3 and the shared `guardedFetch` correction are not part of it.

## What changed for the reader

* **Read now on the home page.** Stories from reading-only sources appear on the home page, rendered by this computer's server from memory on each response.
  * **Nothing kept:** Read now is the lead and the page heading. It shows up to 8 stories, the first larger, and "See all N in Reading now". A note says that nothing is kept yet and why.
  * **Kept stories exist:** Read now is a band of 4, after the kept lead story and above Top stories. It never displaces the kept lead.
  * **Nothing to read:** the page says "Nothing to read yet", offers Refresh and gives the next possible time when it can be worked out. No time is invented.
* **Reading now.** A 720 px reading column. At 1200 px and wider, a 320 px panel beside it holds the freshness facts, each subscribed source's state and Refresh. Narrower, the panel is one line above the list that opens.
  * **Each story:** the headline (22 px on desktop, 20 px on phone, 28 px for the home lead), then one quiet line with the reviewed section where one applies, the publisher and the time. The reviewed attribution is a credit line, and the excerpt appears only where permitted.
  * **Reading-only status:** said once, in the section label, not on each story.
* **Save link.** A 44 px bookmark button keeps the link, never the wording, in Saved. It says "Saved" with `aria-pressed`, announces the change politely and does not reload the page.
* **Saved, decision D4.** A link-only entry is titled "Saved article link", with the publisher and the destination host, and says "Only the link is saved. Publisher wording is not retained." No headline is rebuilt from the address.
* **In place.**
  * **What triggers it:** the reading-only sections update in place when the server's content signature changes. That covers a replacement, a removal, a rewording or a withdrawal, not only a rising count.
  * **During a Refresh:** stories appear as they are handed over. Afterwards the page reloads only if the kept stories changed; otherwise only Read now updates, so the scroll position is kept.
  * **When an update waits:** while a question or Details is open, or while the keyboard is inside the section.
  * **When the program stops**, or a page is restored by Back, the page says the stories are gone instead of showing them.

## Dream's findings from the U1 preview

| Finding | Cause | Correction |
| --- | --- | --- |
| Latest's feed was confined to a narrow right-hand column | The U1 patch added a note and a button as extra children of the page's two-column grid, so the note took the wide column and the feed the narrow one | The note, the feed and the button are one column; the aside is the other |
| Search and Menu were redundant on mobile | The Search tab opened the Menu with its search box | The Search tab, and the desktop Search buttons, open the Search page. It says what it searches and that reading-only stories cannot be searched because they are not kept. The Menu has no search box; it holds every page and section, "Your reader" (Reading now, Subscriptions, Sources and health, Your topics, Reading history) and the settings |
| "Blocked aria-hidden on an element because its descendant retained focus" when opening an overlay from Saved | Opening the Menu set `aria-hidden` on the page while the tab-bar button that opened it still had the focus, because focus moved into the dialog only afterwards | The focus moves into the dialog first, and the page behind is made `inert`, which also hides it from assistive technology; `aria-hidden` is no longer set. This applies to every page, not only Saved. Personal copy only |
| "Live feed" | Public wording | "Kept stories" on Latest and the home page's Latest list. "This page changes when you refresh." "Kept stories as of" replaces "Page updated" |

## What did not change

* Grouping, ranking, briefing selection, item policy, retention, the generation and shell safeguards, link-out through `/go/`, attribution and the network guard.
* Reading-only stories are never passed to the build. Their wording is never written to a generation, the stored shell, the search index, browser storage or a log. The build places two empty markers in the home page; the server fills them on each response, and responses are `no-store`.
* `GET /api/reading-now` is read-only and loopback-only, with the same Host, Origin and Sec-Fetch-Site checks as `/api/state`. It needs no token, as `/api/state` does not, and is never cached.
* Nothing is inferred from a story's wording: no importance, grouping or analysis. The label beside a story is the source's reviewed section (P6). The order is the order of the hand-over.
* Public output: every change is a patch to the Personal copy of the site. No Public file changes.

## Evidence

* New tests in `test/personal-reading-now.test.mjs`, RN-U2-1 to RN-U2-9:
  * the renderer and the content signal;
  * the home lead and band;
  * the endpoint and its loopback rules;
  * withdrawal, shutdown and storage;
  * Save link and D4;
  * the patched site (two markers, the Latest grid, Search and Menu, focus before `inert`, no "live feed");
  * the page script.
* **RB-1 (CI, actual Astro build and Chrome):**
  * the built home page holds only the marker, and the response holds Read now;
  * Save link works without a reload;
  * a story leaving memory updates the page in place, and the new count is announced;
  * when the session is stopped, the open page says the stories are gone;
  * `u2Shots` screenshots and measurements, which fail the test on overflow, a console warning, headlines under 22 px (20 px on phone), metadata over 14 px, a Save target under 44 px, "reading only" stated other than once, a narrow Latest feed, the panel not beside the list on desktop or not above it narrower, a Menu that does not take the focus or keeps a search box, and a Search tab that does not open its own page.
* **RB-3 (CI):** stories handed over during a Refresh appear without reloading Reading now.
