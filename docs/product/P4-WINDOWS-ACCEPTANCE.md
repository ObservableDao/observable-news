# P4 manual Windows acceptance (fictional preview only)

For Dream, on the Windows laptop, second session, after the defects from the first session were corrected in PR #46. About fifteen minutes. Nothing here uses a real feed, a real account or the internet beyond the first dependency install. The automated results (Ubuntu real-browser tests, the Windows smoke test on `windows-latest`) are reported separately and are **not** a substitute for these steps: report what you saw, step by step, and mark anything you did not do as not done.

**Prerequisites:** as in `P3-LOCAL-APP.md` (Windows 10 or 11, Node.js 22 or newer, Git, a browser).

## 1. Check out the reviewed commit

In a terminal in the repository folder:

```
git status                           (must say "nothing to commit, working tree clean"; if not, stop)
git fetch origin
git switch --detach origin/m4/p4-personalisation
git rev-parse HEAD                   (compare with the head named in the PR #46 description; they must match)
```

## 2. Start

```
npm run personal:demo
```

Open `http://127.0.0.1:4399/`. Until the first build finishes the page says "Updating" and reloads itself (about a minute the first time). **Use a clean browser window with no extensions** (an InPrivate or Incognito window, or a fresh profile) for steps 2 to 10, so that extension messages do not appear in the console.

## 2a. Changes keep the site styled and update by themselves (the first-session defects)

Each check is done in both the light and the dark theme where it says so. Report what you saw, including how long a rebuild took.

1. **Subscriptions.** Open **Subscriptions**, press **Subscribe** (or **Unsubscribe**) on one source. Expected: the page keeps its normal layout (banner, masthead, fonts) throughout; a short note says the pages are being rebuilt; the page then shows the new state by itself, with no manual reload. It must never show plain, unstyled browser text.
2. **Your topics.** Open **Your topics**, press **More** on one topic and **Less** on another. Expected: same as above; the button states change at once; after the rebuild the marks are still set (reload the page to check they persisted). Open **Briefing**: the stories you marked move as described in steps 5 and 6.
3. **Quick clicks.** Press several More/Less buttons one after another, quickly, and press Subscribe on two sources. Expected: no error page, no unstyled page; the final state shown is the last one you chose.
4. **During a rebuild.** Straight after a change, open **Saved stories**, **Reading history**, **Reading now** and **Sources** from the bar. Expected: each keeps the normal layout; none shows a story from a source you have just unsubscribed from. The home page may say "Updating" in the normal layout and then update by itself.
5. **Deletion (untested in the first session).** Save a story, open another, then use **Delete all kept stories** on **Saved stories**, **Delete kept stories** beside one source on **Subscriptions**, and **Clear reading history** on **Reading history**, one at a time. Expected: each says what it removed; the list is then empty; the layout is kept throughout. (Report any of these three that you could not find or did not try.)
6. **Fictional destination page.** Open any story from the front page. Expected: the **Reading history**, **Saved stories** and **Front page** buttons look alike (one filled, two outlined), with readable text, in **both** light and dark themes.

## 2b. Console

With a clean window, open DevTools, **Console**, clear it, and reload the front page and each page used above. Expected: no errors and no warnings from the application. In particular there must be no "Permissions-Policy" or "interest-cohort" message. Report any message you see and which page it appeared on.

## 3. Your topics page

1. Open **Your topics** (in the bar, or Menu on a narrow window).
2. The page text must say the briefing keeps *up to three top stories and a minimum share of general news (UK, World and Business), as far as eligible stories exist that day*, and that *when there are too few, the briefing says so rather than filling the gap*. It must **not** say top stories or general news are "always" in the briefing.
3. Under UK, World and Business the small line must say a minimum share is kept whatever you choose. Under Nuclear energy it must read "Follows the section each story is in" while unmarked.

## 4. The briefing, with no topics marked

1. Open **Briefing**. Expected on the fictional sample data (23 items from 6 sources):
   - Nine stories. The first three carry the line "Top story: Reports from 2 publishers": the nuclear power station licence extension, the AI safety rules, and the crewed orbit mission.
   - Then one UK story with "Shown so the briefing stays balanced: UK", more UK stories and one defence story with "Included on coverage and recency".
   - A notice above the list: **"World has no story in this briefing: no eligible World story was available. Business has no story in this briefing: no eligible Business story was available."** This is expected: the sample feeds contain no World or Business story. It is the briefing saying what it could not deliver.
2. No line anywhere says a story is confirmed, verified or independently reported.

## 5. Less moves a topic later but never removes the guarantees

1. In **Your topics** mark **UK: Less**. Open **Briefing**.
2. The three top stories are unchanged and still first. The defence story now sits **above** the UK stories (before the change it was among them), the UK stories are still there, and each carries "although UK is marked less".
3. Mark **UK: More**. Straight after the three top stories come four UK stories labelled "In a topic you marked more: UK"; then the UK story labelled "Shown so the briefing stays balanced: UK" and the defence story last.
4. Press **Reset all topics to normal**. The page says no topic is marked and the briefing returns to the order in step 4.

## 6. Overlap (narrower topic decides)

1. Mark **Science & Space: Less** and **Nuclear energy: More**. Open **Briefing**: the nuclear power station story is still first (it is a top story, which preferences never change).
2. Mark **Science & Space: More** and **Nuclear energy: Less**. Open **Briefing**: the nuclear power station story is still first for the same reason. The crewed orbit mission, also a top story, is still in the top three. These two cases cannot show the override on this small sample; the override is covered by the automated tests (`R11`) and is not reported as manually verified.
3. Press **Reset all topics to normal**.

## 7. Installable app preparation (no service worker, no offline cache)

In Edge or Chrome, with the page open: press F12, open **Application**.
- **Manifest**: name "Observable Personal", short name "Personal", display "standalone", icons present.
- **Service workers**: expand the section on its own and say what it shows: none registered.
- **Cache storage**: expand the section on its own and say what it shows: no caches.
- **Storage** summary (0 B in the first session) may be reported as well, but it is not a substitute for expanding the two sections above.
- Chrome may warn that richer-install screenshots are missing; that is cosmetic and not a failure.
Do not install the app. Installing to an iPhone home screen is not possible until Personal can be reached from the phone, which is not built and not authorised.

## 8. Stop and clean up

Press Ctrl+C in the console (or `npm run personal:stop` from another one), then `npm run personal:clean`. Return to your branch with `git switch -` when finished.

## What to report

For each numbered step: done and as described, done and different (what you saw), or not done. Include the Node version (`node --version`) and the commit from step 1. Steps 1 to 5, 2a, 2b and 7 are manual checks; step 6 is expected not to show the override on this sample.
