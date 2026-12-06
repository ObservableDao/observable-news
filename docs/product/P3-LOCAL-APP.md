# P3: Observable Personal, local application (fictional preview)

Status: open for review (PR #45); accepted as a working prototype subject to the final Windows preview; not merged. Content is fictional throughout. Nothing here collects from the internet, and Dream's real Personal home is never created or touched.

## What it is
A small Node application. `npm run personal:demo` creates a **preview home** (marked as such, separate from the real Personal home), refreshes it from fictional fixture feeds, builds the real Astro + Pagefind site in an isolated workspace under that home, and serves it on `127.0.0.1`.

Commands (`npm run …`): `personal:init`, `personal:refresh`, `personal:build`, `personal:start`, `personal:stop`, `personal:status`, `personal:clean`, `personal:demo` (init if needed, then start). Options after `--`: `--home DIR`, `--port N` (default 4399). The default preview home is under the user's application-data folder (`personal-preview`), never the real home.

## Windows runbook (fictional preview)

**What you review:** the commit named in the pull request description as the final reviewed head (PR #45, branch `m3/p3-local-app`). The code last changed after the first Windows preview (see "Manual preview results" below); the commit to compare is the one named in the PR description. The preview uses fictional data only. It never creates or reads the real Personal home, and it collects nothing from the internet.

**Prerequisites:** Windows 10 or 11; Node.js 22 or newer (`node --version`); Git; a web browser. The first build downloads the site's dependencies from the npm registry once, so the computer needs internet access for that step (about a minute). No account, key or other install is needed.

**1. Check out the reviewed commit, from your existing clone.** In a terminal in the repository folder (nothing is deleted or reset):

```
git status                      (should say "nothing to commit, working tree clean"; if not, stop and tell me)
git fetch origin
git switch --detach origin/m3/p3-local-app
git rev-parse HEAD              (compare with the commit written in the PR description)
```

**2. Start (one command):**

```
npm run personal:demo
```

(or double-click `scripts\personal-preview.cmd`). No `npm install` is needed first.

**3. Open** `http://127.0.0.1:4399/` in a browser.

**Signs that it started properly**
- The console prints "Observable Personal (fictional preview) is running" and the address above.
- Until the first build finishes the page says "Updating" and reloads itself. This takes about a minute the first time (dependency install), then a few seconds.
- The page shows the **Observable Personal** bar with "Fictional preview", the line "Last successful refresh …", and the buttons Refresh, Subscriptions, Sources and Reading now. There is no "Demonstration" banner and no Contact or Removal links.

**4. Smoke test (about five minutes)**
1. Press **Refresh**. The status line says the sources were not read again until their minimum interval passes; that is expected.
2. **Save** a story (the bookmark button on a card). The Saved count goes to 1. Click **Saved** in the navigation (rail, phone tab bar or Menu): it opens the dedicated **Saved stories** page, listing the story with its publisher. Reload: still saved. Click the story: Observable shows a local "Fictional destination" page (the sample publisher address does not exist and is never requested); the click is recorded as read. Use **Remove** on the Saved page: the empty state appears. Real publisher links, when real sources exist, still go straight to the publisher.
3. **Reading history**: open an article link from the front page (the local "Fictional destination" page appears), then open Reading history: it is listed. Clear it: the page says nothing has been read.
4. **Subscriptions**: add a feed address (for example `https://my-own-feed.example/rss`): it is recorded as pending and nothing is requested. Unsubscribe from "Sample Local Keeper": its stories leave the front page. Subscribe again.
5. **Delete kept stories** for one source, then for all: the front page still opens, with nothing kept.
6. **Reading now** shows the reading-only stories (held in memory, never written to disk). **Sources** shows source health.
7. Switch your system between light and dark and narrow the window: the layout should hold.

**4b. From the P4 version onward: topics and the briefing (about two minutes)**
1. Open **Your topics** (in the bar, or Menu on a phone). Mark **Nuclear energy: More**. The page reloads; the pressed button is More.
2. Open **Briefing**. Each story shows a line saying why it is there, and the "Fictional nuclear power station" story is near the top. General news (UK) is still present. On this small sample a notice says World and Business have no story (none exists in the sample): the briefing reports what it could not deliver. The full corrected steps are in `P4-WINDOWS-ACCEPTANCE.md`.
3. Mark **UK: Less** and open the Briefing again: UK stories are still there, lower down. Press **Reset all topics to normal**.
4. On an iPhone (only possible once Personal can be reached from the phone, which is not built), Share, Add to Home Screen would install it; on the laptop, nothing changes.

**5. Stop and clean up**
- Stop: press Ctrl+C in the console, or run `npm run personal:stop` from another one. Stop asks the running program to quit; it never ends a process by its number.
- Remove the temporary preview data: `npm run personal:clean` (refuses while the preview is running, and refuses anything that is not a fictional preview home).
- Return the clone to where it was: `git switch main` (or the branch you were on).

**Why it can be trusted to show only what is permitted:** every page request re-checks a *decision digest* covering every effective permission condition (capabilities, subscriptions, retention and excerpt limits, text and link scope, attribution, evidence, expiry). If it changed, the live site is retired at once, stored and in-memory material is narrowed or removed, content pages answer "Updating", and a new site is built; a failed build leaves nothing revoked behind. A damaged or missing configuration shows nothing until it is valid again. Refresh respects each source's minimum retrieval interval and has no override.

**Windows CI.** The `windows` job on windows-latest now starts the real preview (`scripts/personal-smoke.mjs`: init, refresh, real Astro and Pagefind build, page requests, path-traversal refusals, a second start refused, clean refused while running, stop, clean). The Ubuntu job drives a real browser through the interactions in step 4.

## Manual preview results (recorded separately from automated tests)
**Dream's first manual run (Windows laptop, Node v24.13.1, commit 2be3ed88, `npm run personal:demo`, 6 December 2026) confirmed by hand:** it starts; the homepage loads; search works; section navigation works; light and dark themes work; saving a story updates the Saved count to 1; the Personal identity and fictional-preview notice are correct.
**Defects found by that run:** (1) Saved in the navigation went to Explore rather than a dedicated Saved page; (2) opening a fictional article showed DNS_PROBE_FINISHED_NXDOMAIN; (3) Node printed `[DEP0190]` (a `shell` option with arguments) from the build step.
**Not manually confirmed in that run:** Refresh, reading history, subscription management, deletion and shutdown. They are covered by automated tests only (real-browser scenarios on Ubuntu; the real start, build, stop and clean on windows-latest). They are not reported as manually tested.
**Corrections since (automated results only; not yet re-run by hand on the laptop):** a dedicated Saved page behind every Saved entry, with real-browser tests that click the actual navigation control (desktop rail, phone tab bar and Menu; light and dark); a local fictional-destination page for reserved sample addresses; and the npm invocation corrected to run npm's own script with the controlling Node and an argument list, no shell (`shell:false`), with the Windows smoke test also asserting the output carries no DEP0190 or deprecation warning. The next manual check of the Saved page is planned for the next application version.

## Reader features
Homepage, Latest, the existing sections, search (Pagefind), sources and health, manual refresh, bookmarks, reading history, subscription management with per-feature availability, and deletion of kept stories. All use the existing Astro design, components and navigation; the Personal pages share the generated site's shell.

## Permissions at runtime
Every request re-evaluates the permission configuration (a digest of effective capabilities plus the earliest expiry/retention date is stored with the live generation). If it changed, or a date passed, the server at once: retires the live generation (pointer cleared, files deleted), sweeps the store (retained items, search-index terms, snapshot text, bookmark wording; the person's own notes stay), drops affected in-memory reading-only items, answers content routes with 503 "Updating", and rebuilds in the background. A refresh uses current permissions and cannot restore a withdrawn or expired item. Writes are atomic (temp file then rename) under a lock; concurrent refreshes run once.

## Reading-only (transient) sources
Sources that allow display but not storage are held only in the server's memory and shown at `/live/` ("Reading now"), never written to disk, never in the generated site or search index, never in a service worker, localStorage, IndexedDB or the history file (history keeps only the story identity and time). Responses are `no-store`. **Limits:** the browser and operating system may keep page text in memory, swap, crash dumps or the session cache; closing the program drops the server copy but this is not forensic deletion and no such claim is made.

## Server security
127.0.0.1 only; Host, Origin and Sec-Fetch-Site validated; GET/HEAD/POST only; every state change needs the per-launch token (constant-time compare), JSON, ≤16 KiB; static files only from the live generation (decoded-path traversal, NUL, backslash and dotfile refusal); strict CSP (no inline script, no remote sources), nosniff, no-referrer, frame denial, CORP/COOP, noindex. No analytics, telemetry, external fonts or third-party images. Links to stories pass through `/go/<id>`, which redirects only to https URLs on the source's declared hosts. Custom feed addresses are recorded as pending and never fetched.

## Network guard
Feed responses come only from an injected fixture transport. The application modules import no network client; a runtime guard refuses `fetch`, `https`, non-loopback `http` and non-loopback sockets. Only the one-time dependency install (a child process) uses the registry.

## Boundaries left unfinished (documented, not expanded)
Persisted Public state and the publish integration; any Public use of Personal data (Public artifact and deploy paths reject Personal input; the final build boundary checks product provenance); P4 personalisation, balance floor and personalised briefing; notes, watchlists, notifications, OPML, scheduling, desktop packaging, remote access; real collection and real source configuration.

## Measurements
Synthetic CI environment (ubuntu runner, fictional preview, 17 kept stories plus 8 reading-only). **Not a Windows-laptop measurement; the 60-second laptop target stays provisional until measured on the laptop.** Different runs give different figures, and each is kept with its provenance rather than replaced:

| Measure | Value | Provenance |
|---|---|---|
| Refresh-to-readable, cold | 8.7 s | job log of the earlier P3 head 1a8f95f (personal workflow) |
| Refresh-to-readable, cold | 5.458 s | final-head measurement file, personal artifact 15961359024, run 47589798403 (head 1a8f95f) |
| Refresh-to-readable, cold | 5.19 s (install 3.79 s, Astro 1.10 s, Pagefind 0.24 s) | run 47599409042, head 46b0490 (the reviewed code), artifact 15965989582 |
| Refresh-to-readable, cold (corrected application, with the Saved page) | 7.333 s (install 5.02 s, Astro 1.69 s, Pagefind 0.27 s); the spread against 5.2 to 6.3 s is the npm install step on a shared runner, not a code change | run 47678718773, head 50aa625, artifact 15999992243 |
| Withdrawal at that head | content routes stop serving 120 ms; rebuilt and readable again 1.68 s later; state file 11,332 B; site 125 files, 3,252,496 B; home 71,649 B (gzip 15,065 / brotli 9,158), Latest 73,523 B (15,006 / 9,041), Reading now 43,530 B (8,890 / 6,816) | same run |
| Windows preview at that head | start, refresh, real build, requests, stop, clean: 0 problems in 103 s; the output carries no DEP0190 or deprecation warning (asserted by the smoke test) | same run, `windows` job |
| Browser checks at that head | 90 page views: 0 failures; interaction scenarios include the Saved page on desktop, phone tab bar, phone Menu and dark, each clicking the real Saved control | same run, `build` job |
| Withdrawal: content routes stop serving | 37 ms; rebuilt and readable again 1.37 s later | same run |
| State file (`store.json`) | 11,332 bytes | same run |
| Generated site | 125 files, 3,252,659 bytes | same run |
| Page size, uncompressed | home 71,673 B, Latest 73,547 B, Reading now 43,554 B | same run |
| Page size, compressed (gzip -9 / brotli -11) | home 15,067 / 9,158 B; Latest 15,006 / 9,039 B; Reading now 8,889 / 6,830 B | same run (computed from the pages the server sent; the local server itself does not compress) |
| Windows preview, real start, build, requests, stop and clean | passes on windows-latest in the `windows` job (about 90 s) | same run |
| Browser checks | 84 page views (14 pages x 3 widths x 2 themes): 0 axe violations, 0 CSP violations, 0 console errors, 0 sideways scrolling, 0 requests outside the local server; plus 8 interaction scenarios in a real browser | same run |

Public budgets and the pinned M1 reference are untouched; the Public worktree (tracked, untracked and ignored files) is verified byte-for-byte unchanged by a Personal build. The cumulative build-time reference result for this head is recorded in docs/BENCHMARKS.md.
