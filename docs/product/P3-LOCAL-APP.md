# P3: Observable Personal, local application (fictional preview)

Status: open for review; not merged. Content is fictional throughout. Nothing here collects from the internet, and Dream's real Personal home is never created or touched.

## What it is
A small Node application. `npm run personal:demo` creates a **preview home** (marked as such, separate from the real Personal home), refreshes it from fictional fixture feeds, builds the real Astro + Pagefind site in an isolated workspace under that home, and serves it on `127.0.0.1`.

Commands (`npm run …`): `personal:init`, `personal:refresh`, `personal:build`, `personal:start`, `personal:stop`, `personal:status`, `personal:clean`, `personal:demo` (init if needed, then start). Options after `--`: `--home DIR`, `--port N` (default 4399). The default preview home is under the user's application-data folder (`personal-preview`), never the real home.

## Windows runbook (fictional preview)
1. Prerequisites: Node.js 22 or newer (`node --version`), the repository checked out, then `npm ci --prefix site` is **not** needed: the first build installs its own site dependencies inside the preview home (needs the npm registry once; later builds reuse them).
2. Start: in the repository folder run `npm run personal:demo` (or double-click `scripts\personal-preview.cmd`). The first start refreshes and builds; the page shows "Updating" until the build finishes (about a minute on first install).
3. Open `http://127.0.0.1:4399/` in a browser.
4. Stop: press Ctrl+C in that window, or run `npm run personal:stop` from another one.
5. Remove the temporary data: `npm run personal:clean` (refuses to delete anything that is not a preview home).

The CI `windows` job runs steps init, refresh, status, config and clean and the server tests on a real Windows runner. It does not run the Astro build or a browser on Windows; the Ubuntu job does.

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
Synthetic CI environment (ubuntu runner, fictional preview, 17 kept stories plus 8 reading-only), from the `personal` workflow log of the PR head. Not a Windows-laptop measurement; the 60-second laptop target stays provisional.

| Measure | Value |
|---|---|
| Refresh-to-readable, cold (fetch + sweep + npm ci + Astro + Pagefind + first page served) | 8.7 s |
| Withdrawal: content routes stop serving | immediate (the same request); rebuilt and readable again 2.1 s later |
| State file (`store.json`) | 11.3 KB |
| Generated site | 125 files, 3.24 MB |
| Page size, uncompressed | home 68.6 KB, Latest 71.8 KB, Reading now 40.7 KB |
| Browser checks | 84 page views (14 pages x 3 widths x 2 themes): 0 axe violations (WCAG 2.0/2.1/2.2 A/AA), 0 CSP violations, 0 console errors, 0 sideways scrolling, 0 requests outside the local server |

Public budgets and the pinned reference are untouched; the Public worktree (tracked, untracked and ignored files) is verified byte-for-byte unchanged by a Personal build.
