# Combined Windows acceptance checklist (fictional preview only)

For Dream, on the Windows laptop. About 25 minutes. It covers, in one pass, the new homepage (pull request 49), the destructive-deletion confirmation, the recovery after a failed build and the offline hardening (pull request 50), and the established P4 behaviour. **Nothing here uses a real feed, a real account, a real Personal home or the internet beyond the first dependency install.** No publisher is contacted; the real collection path is not reachable from the interface.

Automated evidence is reported separately in the pull requests (unit and browser tests). This checklist is the manual part only. Report what you saw, with "OK" or a short description. Use a clean browser window with no extensions (InPrivate or Incognito) and check light and dark themes where it says so.

**Prerequisites:** as in `P3-LOCAL-APP.md` (Windows 10 or 11, Node.js 22 or newer, Git, a browser).

## 1. Check out the integration build

```
git status                           (must say "nothing to commit, working tree clean"; if not, stop)
git fetch origin
git switch --detach origin/integration/combined-acceptance-2026-12-09
git rev-parse HEAD                   (compare with the head named in the integration pull request; they must match)
npm run personal:demo
```

Open `http://127.0.0.1:4399/`. The first build takes about a minute; until then the page says "Updating" and reloads itself.

## 2. New homepage (pull request 49)

| # | Check | Expected | Result |
|---|---|---|---|
| 2.1 | Front page, light then dark | The accepted layout: lead story, the briefing column and the rest, with the same look in both themes | |
| 2.2 | Resize the window to phone width | One column, nothing overlaps or is cut off. The header is the accepted compact one (a later refinement is deferred and is not expected) | |
| 2.3 | Menu and front-page wording | The menu describes the Daily Briefing as **"Built on this computer from your sources and topics"**; the front page says it is **built on this computer when you refresh**, from your own sources and topics, and that **nothing is collected in the background**. It must **not** say the briefing is "selected each morning" or "the same for every reader" | |
| 2.4 | Briefing page and its edition notice | Say the stories are from **the last 24 hours** and that the edition is **built on this computer when you refresh, with no daily schedule**; none says "every morning", "overnight", or "07:05". (The small "This morning" label on the front page is a known, unchanged heading) | |
| 2.5 | Unsubscribe from every source, then look at the front page | An empty state says there is nothing to show; no blank or broken page | |
| 2.6 | Subscribe again to one source only | The sparse state (few stories) is readable; no gaps or overlapping | |
| 2.7 | A source that shows headlines only | The text-only state has no empty image boxes | |

## 3. Deleting kept stories asks once

On **Subscriptions** (keep a few stories first: open some, press **Save** on others).

| # | Check | Expected | Result |
|---|---|---|---|
| 3.1 | Press **Delete kept stories** beside one source | Nothing is deleted yet. A confirmation appears under the button saying which source, that the kept copies **cannot be recovered**, that it does **not** unsubscribe and does **not** remove saved links. Focus moves to **Cancel** | |
| 3.2 | Press **Cancel**, then open it again and press **Escape** | Each closes it; focus returns to the button that opened it; nothing is deleted | |
| 3.3 | Press the confirm button once | The copies are deleted after **this one** confirmation (no second step, no phrase to type). The page says how many were removed | |
| 3.4 | Repeat with **Delete all kept stories** | Same one-step confirmation, wording says "all", and it applies to every source | |
| 3.5 | Keyboard only (Tab, Enter, Escape) | Every step above can be done without the mouse; the confirmation is announced as a group | |

## 4. A failed build leaves a working page (optional; needs a fresh demo home and the network switched off)

Skip this if inconvenient: the automated tests P5A-70 and P5A-71 cover it.

1. Stop the demo (Ctrl+C), start a **new** demo home as in `P3-LOCAL-APP.md`, **with the network turned off** before the first build.
2. Expected: the page does **not** crash and does **not** stay on "rebuilding for ever". It shows a red notice that the site could not be rebuilt, says nothing from before is shown, and says it tries again. Subscriptions and Preferences still open.
3. Turn the network on. Expected: within about a minute the page builds itself and the notice goes.

## 5. Preferences and Your topics (established P4)

| # | Check | Expected | Result |
|---|---|---|---|
| 5.1 | **Your topics**: More on one topic, Less on another; reload | The marks persist; the page text says up to three top stories and a minimum share of UK, World and Business | |
| 5.2 | **Briefing** with no topics marked | Nine stories; the first three say "Top story: Reports from 2 publishers"; the notice says World and Business have no eligible story (expected on the sample data) | |
| 5.3 | **Reset all topics to normal** | The briefing returns to the unmarked order | |
| 5.4 | Quick clicks: several More/Less presses, then Subscribe on two sources | No error page, no unstyled page; the final state is the last you chose | |

## 6. Established P4 behaviour

| # | Check | Expected | Result |
|---|---|---|---|
| 6.1 | Subscribe and Unsubscribe | The page keeps its layout during the rebuild; the new state appears; a source you unsubscribed from shows no story | |
| 6.2 | **Saved stories**, **Reading history**, **Reading now** | Each keeps the normal layout during a rebuild; history and saved stories behave as in P4 | |
| 6.3 | A story's fictional destination page | Three buttons (Reading history, Saved stories, Front page) readable in both themes | |
| 6.4 | **Clear reading history** | After one confirmation the history is empty | |
| 6.5 | Console (DevTools, clear, reload each page above) | No errors or warnings from the application; no "Permissions-Policy" or "interest-cohort" message | |
| 6.6 | Close the demo and start it again | Your settings, subscriptions and kept stories are as you left them | |

## 7. Not expected (do not report as faults)

* No real story: every publisher here is invented, and a story link opens a fictional page.
* The mobile header refinement is deferred; the phone-width header is the accepted compact one.
* The real collection path is not reachable. If anything in the interface appears to start collecting from a real site, **stop and report it at once**.

## 8. Report

Send the table results (OK or what you saw), the output of `git rev-parse HEAD`, and any console message. If a check fails, say which number and what you saw instead.
