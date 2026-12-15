# Observable Personal: Refresh on open

Status: draft PR, for review. It implements the approved proposal (14 December 2026) and the ten binding requirements of 15 December 2026.

## What it is

An optional setting, **off by default** for every existing and new home. When Dream turns it on, starting an everyday (standing) session with `start` counts as one press of Refresh, made once at the start of that session. It is the same Refresh as a press: `doRefresh` in the session and `runStandingRefresh` in the run, under the collection lock, with every gate. The Refresh is narrowed to the standing approvals the setting covers. A source that is not due is not requested.

Nothing else starts collection. Opening a browser tab, a page, a reload, navigation, the status poll, a new window and the passage of time never do. There is no timer, retry, catch-up or periodic run, and a trial session never collects on its own.

## Commands

| Command | Effect |
|---|---|
| `npm run personal:real -- refresh-on-open` | Shows the setting and the sources it covers. Writes nothing. |
| `… refresh-on-open --enable` | Lists every subscribed source with an active standing approval (approval id and scope code) and says what the setting does. Records it only if Dream types `enable`. Anything else cancels. If the approvals change while the text is open, nothing is recorded and the new list is shown. |
| `… refresh-on-open --disable` | Turns it off at once, without a question. It applies from the next start. |
| `… start` | With the setting on, one Refresh starts once the session listens. The command line says so, then says what the Refresh did. |
| `… start --no-refresh` | No opening Refresh for this session. The setting is unchanged. |
| `… start --trial` | Never collects on its own. It says Refresh on open does not apply. |

The page can only turn the setting off: the **Turn off** control in the bar's Details disclosure and on Sources (`POST /api/refresh-on-open/disable`, with the session token). No route or control turns it on.

## Authorisation

The existing standing approvals were given for presses ("Future manual refreshes may collect this source…"), so they do not cover a startup trigger by themselves.

* The record `config/refresh-on-open.json` holds exactly `{ enabledAt, confirmedApprovals }`. A missing, empty or malformed record means off.
* The opening Refresh covers an approval only if its id is in `confirmedApprovals`. An id gets there in one of two ways:
  * it was listed when Dream typed `enable`;
  * it was granted or renewed at the command line while the setting was on. The grant text then said so before the source id was typed.
* Coverage is bound to the consent displayed. Before the source id is typed, the grant text reads the setting once and says whether it is on. The approval is then added only to that same setting, and only if it is still in force when the approval is recorded. This is checked under the standing-approvals lock by matching `enabledAt`. The cases:
  * shown off: never covered, even if Refresh on open was turned on while the confirmation was pending;
  * shown on, then turned off while pending: not covered, and the setting stays off;
  * shown on, then turned off and on again while pending: not covered, because the new setting did not list it.

  In the last two cases the command line says the approval is not covered (review of PR #69; RO-14, RO-15).
* An approval recorded any other way is not collected on open until the setting is confirmed again. That includes earlier approvals, renewals made while the setting was off, and approvals made outside the command line. Details and `start` say how many such sources there are.
* The new grant and renew wording is "Future refreshes you start may collect this source… With Refresh on open turned on, starting Observable counts as starting one."

## Preserved unchanged

These all apply to the opening Refresh exactly as to a press. The FR-U1-D tests run with both triggers.
* Source eligibility, approval state, permissions and the identifier.
* Publisher intervals, holds, suspension and back-off.
* The 19-feed and 20-request limits, and the 40 s and 45 s limits.
* The collection lock, with no retry when it is held.
* Cancellation on close, with nothing resumed.
* The retrieval-record failure stop.

U2's reading-only home page and its progressive, in-place updates are unchanged. A window opened during the opening Refresh shows its progress and the stories as they arrive, without a reload.

## What the reader sees

These four states are kept apart:
* **Setting:** Details says "Refresh on open: on, for N sources", "off", or "off, because its setting could not be read".
* **Covered sources:** "N sources", plus any sources with an approval that is not covered until confirmed again.
* **This session:** "This session pressed Refresh once when it started", or "Skipped for this session (started with --no-refresh)".
* **Actual collection:** the attempt record carries `trigger: "open" | "press"`. Older records read as press. The words say "Refresh on open: refreshed 2 of 2 eligible sources", or "Refresh on open: no sources were due, so nothing was requested", or "Refresh on open did not run: …".

## Tests

`test/personal-refresh-on-open.test.mjs` covers the proposal's acceptance tests 1 to 13, plus RO-14 and RO-15 (consent bound to the displayed setting):
* RO-1 to RO-12, on the offline seams through the command line's `start`;
* RO-13, start, stop and kill in separate processes on each runner, including the abandoned-lock recovery;
* RO-5 is also covered by FR-U1-D1 to D5, which run with the trigger "open".

`RB-ROO` (`test/personal-real-build.test.mjs`) runs the browser checks with the actual build and Chrome. They are in `test/refresh-on-open-browser-support.mjs`:
* the first window during the opening Refresh;
* Details;
* twenty-one loads, tabs and a second window with no request;
* Turn off from the keyboard.

All tests use fictional sources and temporary homes.
