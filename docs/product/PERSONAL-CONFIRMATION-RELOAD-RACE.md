# Personal: an open confirmation and the page's own automatic update

Status: corrective change for the intermittent browser scenario "deleting kept stories and clearing history". Fictional data only. No change to permissions, retention, collection or any other behaviour.

## Observed failure

The scenario opened a deletion confirmation ("Delete all kept stories"), then clicked its confirm button. On a minority of runs the click never completed and the scenario timed out. It passed on identical code on other runs, which is why it looked like a timing problem in the test.

## Mechanism (recorded from CI, not assumed)

The Personal page script (`src/personal/app/patches.mjs`, `waitReady`) polls `/api/state` every 300 ms after a change and calls `location.reload()` as soon as nothing is pending or building. A deletion confirmation is two steps on one page: open it, then confirm. If the rebuild finished in between, the reload replaced the document, so the confirmation region disappeared (a new document starts with every confirmation closed) and the click landed on an element that was no longer there.

A reproduction was added first, against the unchanged application code: it changes a subscription (which rebuilds the pages) and opens the confirmation straight away, then asks whether the same document and the open region are still there. In CI run 48391132448 (head 38e4834, application code unchanged) it failed on the first repeat: the document's `performance.timeOrigin` changed by about 2.04 s while the confirmation was open, and the new document showed no open confirmation, no pending note and no applying state. That is the document being replaced under an open confirmation. The earlier run (48388968534) had a wrong observer in the reproduction (it looked at the first confirmation on the page, not any open one), and its other failures were cascades of the changed state; this is recorded rather than hidden.

## Correction

- `waitReady` now holds the automatic reload while any confirmation region is open. It says so ("The page has been updated. It refreshes once you confirm or cancel the question."), removes the dimming, keeps polling, and reloads as soon as the question is answered or cancelled. Nothing else about the update changes.
- The original scenario now waits for the page to replace itself after the first deletion before it opens the next confirmation, so it no longer depends on which side of the reload its click lands.

## What is not done

No timeout was increased, no assertion weakened and no retry added. The new scenario is the regression test: it repeats five times, holds an update and an open confirmation together, and asserts that the same document and the open region stay in place until Cancel, after which the page updates once with every confirmation closed.
