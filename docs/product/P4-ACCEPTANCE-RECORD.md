# P4 acceptance record (6 December 2026)

This record keeps two kinds of evidence apart. **Manual observations** are what Dream saw on the Windows laptop. **Automated verification** is what the CI workflows checked on fictional data. One does not stand in for the other, and no automated scenario is described below as manually tested.

## Outcome

Dream approved merging PR #46 at head `c537010` after the second manual Windows session. It was merged by squash as `ec7c1bc368373079e2427e992449852e324097cc` (parent `0d34c7f`, the P3 merge). The head was unchanged at merge, every check on it was green (ci, site including the Public comparison, personal build and Windows jobs, isolation-windows) and the pull request was mergeable and clean.

## Manual observations (second session, Windows laptop, Node v24.13.1, P4 preview at `c537010`)

Worked:
- Topic preferences stay styled after More and Less.
- UK Less moved the defence story to position 4, Normal put it at position 7, More at position 9; Reset restored the original briefing and normal preferences. The three protected top stories did not move.
- Topic preferences also appeared to work in Latest (an observation, not a measured check).
- Subscription interactions kept the layout; navigation worked during rebuilding.
- The fictional destination page's buttons were readable in both themes.
- Reading history could be cleared; source-specific deletion worked.
- Manifest identity and standalone display mode were correct; no service workers were registered; Cache Storage held no entries.
- The earlier `interest-cohort` console warning was absent.
- Shutdown and temporary preview cleanup worked; PowerShell confirmed the removal of `C:\Users\dream\AppData\Local\Observable\personal-preview`; the working tree returned to `main`.

Not observed by hand (covered by automated checks only): rapid consecutive clicks, every dynamic page during a rebuild, the Delete all kept stories control, the failure paths, and the Public safeguards.

## Source deletion: what the implementation does

Dream observed that stories deleted from a source did not come back simply by subscribing again. Reviewed against `src/personal/retention.mjs` (`deleteSource`), `src/personal/app/server.mjs` (`/api/delete-source`, `/api/delete-retained`, `/api/subscribe`) and `src/personal/app/refresh.mjs`. This is the intended behaviour, not a defect.

1. **Deleting** removes the kept copies for that source: items, search-index entries, group memberships and snapshot references. Bookmarks keep the person's own address and notes, and lose publisher wording unless deletion of bookmarks is asked for (the buttons do not ask). It also advances the user epoch and retires the current generation, so nothing deleted is shown from an old build.
2. **Subscribing and unsubscribing** record a preference only. They fetch nothing. Unsubscribing stops the source being refreshed and removes its stories from the site; subscribing again makes it eligible for the next refresh.
3. **Collecting** happens only in a refresh. For each subscribed source the refresh checks, in this order: the `auto-refresh` feature is available under the current permissions; the source's `minRefreshMinutes` has elapsed since its last attempt (a forced refresh cannot override it); then it fetches, validates, decides every item against the current permissions and admits only retainable items through the guards. Deletion does not reset the last-attempt time, so resubscribing straight after deleting usually shows "skipped: minimum retrieval interval not yet reached".
4. **There is no tombstone.** Deleting kept stories from a source that is still subscribed does not stop the next eligible refresh from fetching the stories the feed still offers, and that is the same path as any other refresh: permissions, minimum interval and the guards all apply. The automated browser scenario for deletion advances the clock past the interval and confirms that stories are fetched again; the refresh scenario confirms that the interval is respected.

Result: no correctness or safety defect. Nothing bypasses a permission, an interval or a deletion safeguard.

## Future usability improvement (not P4, not scheduled)

Dream asked for this to be recorded and for P4 not to be expanded.
- Explain retained stories on the page: what is kept, from which source, until when, and why.
- Say plainly that deleting removes what is kept now, that unsubscribing stops future collection, and that a subscribed source can be collected again at the next permitted refresh.
- Confirm before a destructive deletion, naming what will be deleted and that it cannot be undone.
- Show the next permitted refresh time for a source after a deletion.
