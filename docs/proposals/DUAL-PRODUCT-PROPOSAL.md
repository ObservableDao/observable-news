# Observable Public and Observable Personal: one core, two isolated products (proposal, amended 2 December 2026)

**Status: direction approved by Dream (2 December 2026, 19:15) with the amendments recorded below; this document is the amended proposal. Nothing here is implemented.** No code, configuration, permission, hold or workflow changes with this document. Desk research only: no feed was fetched or probed, nothing was archived or hashed, nobody was contacted, no account, mailbox, repository, credential, Cloudflare resource or paid service was created, and nothing here is legal advice (it records what was read and what remains unknown). Fictional canaries are proposed for tests; no real Personal data exists.

**Approved by Dream:** one repository and shared core; separate Observable Public and Observable Personal products; a `ProductContext`; Personal data outside the repository (default `%LOCALAPPDATA%\Observable\personal`); a loopback-only local browser app; no desktop framework initially; no new repository or cloud resource; isolation first; fictional data until real collection is separately approved. "product" is the internal term; user-facing names stay Observable Public and Observable Personal.

**Amendments applied in this version:** A (permission semantics, section 6), B (isolation, section 4), C (local security and privacy, section 4.5), D (performance, sections 4.7, 7 and 8), and the approved V1 scope and deferrals (section 5). The source evidence plan is a separate document, `docs/sources/PERSONAL-SOURCE-EVIDENCE-PLAN.md`.

## 1. Summary

* **One repository, one shared core, two products.** Observable Public stays what it is. Observable Personal is the same pipeline and the same site components run on the laptop against a **data home outside the repository**, with its own source register, its own permission profile, its own state, search index and build output.
* **Isolation is structural, not a flag.** Personal data lives where the Public build cannot reach it by any default path. Public inputs are loaded only from explicit trusted roots and approved manifests, so a Public loader never accepts an input merely because it is stamped `public`. Stamps are defence in depth, not proof of provenance. Personal never switches the rights engine off: it runs the same engine under a different, stricter-by-default permission profile.
* **First Personal milestone has no real data.** The isolation scaffolding and its adversarial tests come before any Personal feature, and the first real collection needs a separate approval and an evidence pack (section 6).
* **Permissions are per use.** Personal records what a source allows for ordinary reading, automated retrieval, transient processing, local storage, excerpts, categorisation, grouping and images separately. A source may allow basic reading while forbidding the rest; a user attestation is never a grant.
* **Naming.** In code "edition" already means the dated Daily Briefing (`src/site/edition.mjs`, `EDITION_RULES_VERSION`, `/briefing/[date]/`, the `Edition` types). The code term is therefore **`product`** (`'public' | 'personal'`).

## 2. What the repository already gives us (inspected, not assumed)

| Finding | Where | Consequence |
|---|---|---|
| The pipeline core is a set of functions of explicit inputs: `collect({ register, state, fetchSource, now, itemPolicy, signals, holds, … })` returns new state and stats; nothing in it knows where state lives | `src/ingest/collect.mjs` | Personal can call the same `collect` with a different register and state. No fork |
| Only the `productionX()` defaults read repository files, by URL relative to the module: `config/holds.json`, `config/item-policy.json`, `config/credit-rendering.json`, `config/correction-signals.json` | `src/sources/holds.mjs`, `src/ingest/item-policy.mjs`, `src/sources/credit-gate.mjs`, `src/ingest/revisions.mjs` | Those four are where a **product-aware loader** is needed. Defaults stay the Public ones so nothing existing changes |
| The site only ever sees one validated file, `site/src/data/snapshot.json`, built by `scripts/build-site-data.mjs`. The path is imported statically by `site/src/lib/data.ts` and hard-coded in `site/scripts/check-dist.mjs`, `site/scripts/browser-checks.mjs` and `scripts/check-demonstration.mjs`. Astro writes `.astro/` and `dist/` inside `site/` | as listed; `site/.gitignore` ignores `node_modules/`, `dist/`, `.astro/`, `src/data/snapshot.json`, `public/media/fixtures/` | The snapshot is the natural product boundary. Because the path is fixed, Personal must not reuse the in-tree path (section 4.4) |
| Permissions are applied at every consumer from the **effective** register (holds, item policy, credit gate), and fail closed on bad configuration | `docs/sources/PERMISSION-BOUNDARIES.md`, A4/A5/A6 tests | Personal reuses this machinery; it does not re-implement it |
| A5 already solved "write output only to an ignored directory, checked as it is on disk, refusing paths that resolve elsewhere" | `internal/figures/output.mjs`, `test/figure-flags-isolation.test.mjs` | The same guard, inverted, gives Personal's "never write inside the repository" rule |
| Public entry points for items are few: the Public collector reading the registered feeds, signed desk bundles accepted by `src/bundle/accept.mjs`, and tracked fictional fixtures | `src/ingest`, `src/bundle`, `test/` | These become the explicit trusted roots for Public (section 4.3) |
| Feed fetching has robots handling, conditional GET, a user agent, and an SSRF guard (`netguard`: default port, no local hosts, public IPs only, every redirect hop checked) | `src/ingest/fetcher.mjs`, `src/ingest/netguard.mjs` | Applied unchanged to all Personal retrieval, including user-added feeds |
| A local static server that applies `public/_headers` (so the CSP is tested as served) already exists | `site/scripts/serve.mjs` | Basis of the local Personal server; it must bind to loopback only |
| Pagefind search, the browser and axe checks, the credit machinery and the budgets are site-level tools that take a `dist` | `site/scripts/*` | Reused per build, with their own budget entry for Personal |
| Public build-time headroom is thin (cumulative +9.2% p50 against +10%) | A6 audit | Shared-code changes are measured against the unchanged Public budgets; Personal-only code is kept out of the Public build (section 4.7) |
| The taxonomy has world, UK, politics, economy, business, AI, technology, science, space, defence and aerospace; there is no nuclear-energy section or tag | `config/taxonomy.json` | Nuclear energy is a small Personal taxonomy overlay |

## 3. Architecture: shared core, product context

```
                 shared core (this repository, tracked, public)
  feed parsing ─ normalise ─ item policy ─ collect ─ group ─ snapshot builder ─ validator
  taxonomy engine ─ search build (Pagefind) ─ attribution/credit ─ site components ─ checks
                          │                                   │
              ProductContext('public')              ProductContext('personal')
                          │                                   │
   config/ (tracked) + fixtures                 Personal home (outside the repository)
   register, holds, item policy, credit gate    personal register, personal permission profile,
   state (CI memory), snapshot, dist            state, snapshot, build workspace, preferences
```

**`ProductContext`** is a small module (`src/product/context.mjs`) that answers four questions and nothing else: which product this run is; which data roots it may read; where it may write; what stamp its artefacts carry. It is constructed once at the entry point (a script), passed down, and never read from a global inside the core.

| Shared (no product-specific code) | Per product (selected by the context) |
|---|---|
| Feed parsing, normalising, item policy engine, collect, SimHash grouping, ids | Source register and its rights vocabulary (Personal: purposes, section 6) |
| Taxonomy engine and rules (Personal may add an overlay file for tags such as nuclear energy) | Permitted-use policy: holds, item policy, credit gate files |
| Snapshot builder, validator, ranking, Daily Briefing builder (quotas are parameters) | Collection trigger (Public: none yet; Personal: manual refresh) |
| Astro components, layouts, CSS, Pagefind, credit rendering, History and Impact | State file, story-group state, search index, snapshot, build output |
| Attribution and editorial-integrity wording scanners | Preferences, bookmarks, reading history (Personal only) |
| Security headers/CSP, accessibility and behaviour checks, test helpers | Deployment boundary (Public: later, separately approved; Personal: none, local only) |

**Personal-only pages and the local API** (preferences, bookmarks, reading history, source health, refresh) live in a Personal directory that the Public build never imports. How they are attached to the Personal build is settled in P1 and P3 by prototype against the real Astro version; the approach in section 4.4 (an isolated build workspace) needs no change to the Public site, and is preferred because it is the least invasive.

## 4. Isolation (the fundamental requirement)

### 4.1 Options compared

| Option | Isolation | Simplicity | Verdict |
|---|---|---|---|
| **A. Gitignored folder inside the repository** (for example `personal/`) | One `git add -f`, a broad glob, an artifact path or a `.gitignore` edit away from exposure; every repo-walking tool (scans, benchmark fixtures, CI uploads) can see it | Simplest | Reject: the data is physically in the worktree the public build runs from |
| **B. Data home outside the repository, chosen explicitly** | The public build has no path to it; nothing to commit, upload or walk; Personal tools refuse to write into the worktree | Simple: one environment variable or `--home` flag | **Approved** |
| C. A second clone of the repository with untracked configuration | Good, but two codebases to keep in step | Duplicates the code | Reject |
| D. A separate repository | Strong | Needs approval and doubles maintenance | Not proposed; not authorised |
| E. A branch | None: same history | | Reject |

The home is `%LOCALAPPDATA%\Observable\personal` by default, not `Documents`, `Desktop` or any synced folder (section 4.5). It is created by an explicit `personal init`, never by the Public tooling.

### 4.2 Rules, each enforced in code and each tested

1. **Explicit selection only.** The product comes from the entry script (`personal:*` commands set it; every existing command is `public`). Nothing auto-discovers the home. The Public build, benchmarks, publish and every workflow never read the home variable; a repository scan fails if a workflow, a public script or a public site file mentions it or a Personal path.
2. **Stamps are defence in depth, not provenance.** Every persisted artefact (state, snapshot, search index manifest, register, preferences) carries `product`, and Personal also a random `homeId`. Each loader requires the product it was asked for, and an unstamped or mismatched artefact is an error. **A stamp proves nothing about where an artefact came from**: anyone or anything can write `public` into a file. Public trust therefore never rests on the stamp (rule 3).
3. **Public inputs come only from explicit trusted roots and approved manifests.** The Public build accepts items and state from exactly three routes: (a) its own collector, run from the registered Public feeds into Public state; (b) signed desk bundles verified by `src/bundle/accept.mjs`; (c) tracked fictional fixtures under named test directories. Anything else is refused, **including an article that carries a `public` stamp and names a registered Public publisher**, because a registered publisher name is not evidence of origin. The roots and manifest list are in tracked configuration, compared by resolved path (rule 4), and the list is itself a tested artefact.
4. **Resolved paths, both ways.** All path decisions use the resolved real path (`realpath`, case-normalised on Windows, short 8.3 names expanded), never the string given. Public tools refuse any input whose real path is under a Personal home. Personal tools refuse to write anywhere inside the repository worktree and write only under the home. Windows **junctions**, symlinks, `..` traversal, UNC and `\\?\` prefixes, drive-letter case, and a home that is itself a link into the worktree are all refused and tested (the A5 guard `internal/figures/output.mjs` is the starting point).
5. **A separate permission profile, never a bypass.** Personal runs the same engine, but its register records Personal purposes with their own evidence (section 6). Public's holds, item policy and credit gate are never loaded for Personal and Personal's are never loaded for Public. A source missing from the Personal register is not collected, whatever the Public register says.
6. **One-way transfer is forbidden by construction.** No code path copies items, groups, ranks, tags, preferences or counts from Personal into Public state, snapshot, briefing or publish bundles. The publish/export path accepts only items from sources in the Public register through the routes in rule 3. A Personal run cannot write a Public snapshot because its output root is the home.
7. **No Personal deploy target.** Personal has no deploy command, no workflow, no Cloudflare configuration. `check:forbidden` gains a rule so none can be added quietly.
8. **Logs and CI.** Local logs live under the home and carry counts and ids, never headlines or preferences. **Two separate rules, not to be confused:** (i) synthetic Personal isolation tests, using a temporary home and entirely fictional data created by the test, **do run in CI**, because they are the proof of isolation; (ii) **real user homes, real personal configuration and real Personal collection are never used in CI**, and the Personal tooling refuses to run in CI against the default home or any home not created by the test harness (it checks `CI` and a harness-issued marker, and fails closed).

### 4.3 Canaries and adversarial tests (fictional only)

A fictional publisher, **Canary Personal Gazette** (`canary-personal.example`), with unique marker strings (for example `OBS-CANARY-PERSONAL-<random>`), is placed in the Personal register, feed items, preferences and a bookmark title in a **temporary** home created by the test. The fictional Public fixtures include a deliberately same-named publisher. Tests (written in P1 and extended later):

1. The Public build, with the Personal home variable set and a populated home present, produces a snapshot, `dist`, Pagefind index and `_headers` containing no canary and no Personal stamp.
2. A Public loader given a Personal state, snapshot, register or index refuses it by name.
3. A Personal loader given a Public artefact refuses it.
4. A Personal command pointed at an output path inside the worktree (directly, through `..`, a symlink, a junction, a case-variant or short-name spelling) refuses before writing; a home that is a link into the worktree is refused.
5. A tracked-file scan (`git ls-files`) finds no canary, no home-shaped path and no Personal marker; workflows and public scripts contain no Personal path or variable.
6. **Forged provenance.** An item from the Personal feed, deliberately relabelled `product: public` and naming a registered Public publisher, offered to the Public collector, snapshot builder, publish and bundle paths, is refused because it comes from no trusted root or manifest. The same item with a correct Public stamp but supplied from an untrusted path is also refused.
7. **Same-publisher contamination.** Personal and Public both hold items from the same (fictional) publisher with different content and rights. Neither build contains the other's item, state, group, tag or count, in either direction, including after a relabelled Personal item.
8. The Personal register entry for a source cannot widen a Public right: running the Public readiness report with a populated Personal home gives the same figures as without it.
9. A Personal build never writes `site/dist`, `site/src/data/snapshot.json`, `.astro/` or any tracked or ignored path inside the worktree: `git status --porcelain --ignored` is identical before and after a synthetic Personal build.
10. The Personal server rejects a wrong `Host`, a cross-origin request and a missing or stale token, serves no file outside its build, and exposes no debug or log endpoint.
11. Removing the home leaves Public byte-identical (build id, counts, page list) to a run that never had one.
12. The Personal tooling refuses to start in CI against anything but a harness-created temporary home.

### 4.4 How the Personal build consumes its own snapshot

The tracked path `site/src/data/snapshot.json` is Public's: it is imported statically and hard-coded in four checks. Personal must never write it, even temporarily (a crash would leave Personal data in the worktree). Two designs are acceptable; the first is preferred.

* **Preferred: an isolated build workspace under the home.** `personal build` copies the tracked `site/` tree (from `git ls-files site`, so only tracked files, never `node_modules` or output) into `<home>/build/site`, writes the Personal snapshot into **that copy's own** `src/data/snapshot.json`, installs from the lockfile, and runs the unchanged Astro build and checks there. Astro's `.astro/` and `dist/` then also land under the home. The Public repository needs no code change for this, the Public build path is untouched, and the existing checks run unmodified inside the workspace. The costs are a copy and a dependency install per workspace (measured in P3; cached between builds) and keeping the copy from drifting, which it cannot because it is recreated from the tracked tree on each build (and compared by hash).
* **Fallback: an explicit product-aware data input.** A build-time alias (Vite `resolve.alias`) selects the snapshot file by `ProductContext`, with Public's tracked path as the unchanged default. This changes a shared build file and so counts as a Public change (measured against the budgets); it is used only if the workspace proves too slow or fragile.

The proof, in CI, is test 9: after a synthetic Personal build the worktree, including ignored files, is unchanged.

### 4.5 Local security and privacy (amendment C)

* **Network.** The server binds to loopback only (`127.0.0.1`, and `::1` if enabled), on a port chosen at launch. It validates `Host` against an exact allow-list (defeating DNS rebinding) and `Origin` on every non-GET and on any request carrying one; state-changing calls require a per-launch random token, sent in a header, plus CSRF protection (the token is not a cookie, so ambient browser credentials cannot forge a call). No CORS headers are emitted, so no cross-origin page can read a response.
* **Serving.** Only files inside the Personal build output are served, by resolved path; no directory listing, no path outside it, no dotfiles. No debug, log, metrics or configuration endpoint. Error pages carry no paths, headlines or preferences.
* **No outbound traffic except feed retrieval.** No analytics, no telemetry, no remote fonts, no unsolicited external image requests (images are off in V1), no update checks. The CSP is the Public one and forbids external subresources; the browser checks assert that no request leaves loopback during a page load.
* **Feed retrieval.** Every retrieval goes through the existing fetcher and network guard: robots, conditional GET, polite interval, `Retry-After`, no private or local addresses, every redirect hop checked, no credentials, cookies or paywalled feeds. User-added feeds get no exemption.
* **Data integrity.** Writes are atomic (write a temporary file in the same directory, flush, rename). One refresh at a time per home, enforced by a lock file with a stale-lock rule, so two refreshes cannot corrupt state; a second refresh reports "already running". A half-written file is never read: loaders validate and fail closed.
* **Location.** The home and preferences sit outside synced directories by default. `personal init` refuses a path under OneDrive, Dropbox, iCloud, Google Drive, Documents or Desktop unless the person passes an explicit override, and says why.
* **Control for the person.** The person can remove a subscription (and its retained items), clear reading history, clear bookmarks, and delete all retained content, each from the interface; deletion also removes derived data (section 6.5). Local files are not encrypted in V1; the home's location and the operating-system account are the protection.

### 4.6 Logs

Personal logs carry counts, ids and error classes, never headlines, summaries, bookmark titles or feed URLs of the user's own subscriptions, and rotate under the home.

### 4.7 Cost to Public (amendment D)

The aim is **no material regression to Public and no unnecessary Personal-only code in Public builds**. It is not a promise of exactly zero impact, which cannot be claimed before measurement. All Public budgets and warning thresholds are unchanged (build time cumulative +10% with a 7% warning against the pinned M1 reference; page budget 80 kB; state 18 MiB target and 25 MiB ceiling). Personal-only code sits in directories the Public build never imports, and with the isolated workspace nothing about the Personal build runs inside the Public build. Shared changes (the `ProductContext` plumbing, loaders, stamps) are Public changes: P1 measures the Public build before and after against the pinned reference and reports the figures, and the Public output must be identical apart from the stamp.

## 5. Observable Personal: V1 scope (approved)

**Run model.** A lightweight local web application, not a desktop framework: one Node process, no new runtime dependency, started with one command, opened in the browser at the loopback address. It serves a static Astro build of the Personal snapshot plus a small token-protected local API for the things that change without a rebuild (refresh, bookmarks, read state, preferences, subscriptions). Nothing needs a cloud account or a paid service. A desktop shell is not used initially.

**V1 includes:**

| Feature | How it is met |
|---|---|
| Homepage and Latest | The existing pages, built from the Personal snapshot |
| General news and international affairs; UK politics and economics; science, space, technology and AI; RAF, defence, aerospace and civil aviation; nuclear energy | Existing sections and rules; the Personal register decides which sources appear; nuclear energy is a small Personal taxonomy overlay (rule-based tags) |
| Custom permitted RSS subscriptions | Through the guarded fetcher; each subscription starts with every purpose pending (section 6.3) |
| Manual refresh and clear source-health information | A refresh button and a source-health view (last success, last error class, items kept, which purposes are permitted) |
| Search | Pagefind over the Personal build; bookmarks are not in the index |
| Bookmarks and reading history | Local files; a bookmark is a URL plus the user's own metadata (tags, a note they type) and retains publisher wording only where the source permits it (section 6.3) |
| Bounded topic preferences | Clamped weights (below), stored in the home |
| Rule-based personalised daily briefing | The existing briefing builder with Personal quotas and weights; deterministic; no model |
| Existing History and Impact, where practical | Reused if it needs no new data; otherwise deferred without blocking V1 |

**Deferred:** advanced watchlists, notifications, research notes, OPML import/export, remote access, desktop packaging, scheduled background operation. **Not planned:** full-text article fetching or archiving, paywall or login handling, headless-browser fetching, model-based summarising or categorising of publisher content, mobile or remote access.

**Editorial principles carried over from Public.** Original publisher headlines are kept. Reporting, commentary, institutional announcements and research are distinguished (the existing content-type labels). Grouping and multiple-source coverage are never presented as establishing factual accuracy (the existing neutral wording rules apply to Personal).

**Balance, not a filter bubble.** Preferences reorder; they do not remove. The briefing keeps a fixed floor for general, world, UK, politics and economy before any weight applies; weights are clamped (for example 0.5 to 2.0); the per-publisher lead cap and independent-lead balance stay; a "from outside your usual topics" slot is reserved; and a balance view shows the share of items by topic, source type and owner group.

## 6. Source-permission strategy (amendment A)

### 6.1 Separate questions, separate answers

Public asks: may Observable *republish* this? Personal asks: may *one person* read, retrieve, keep and analyse this on one machine, and for which of those? The answers differ. A confirmed Public permission is reusable for Personal **only where the actual licence or agreement covers the same intended use and its applicable conditions**. An open licence that allows redistribution with attribution (for example OGL v3.0) clearly covers private reading, retrieval, storage and analysis, subject to its attribution condition; a **publisher-specific Public agreement or a Public permission granted for Public republication is not automatic** for Personal, because its terms may be narrower in one dimension and different in conditions. Equally, a Personal permission never widens a Public right.

### 6.2 The purposes

Personal records each purpose separately, each with a status (`confirmed`, `pending`, `not-permitted`, `absent`), a basis (licence id, terms clause or agreement), evidence reference and as-of date, in the same shape as the Public register:

| Purpose | Question | Notes |
|---|---|---|
| `read-display` | May headline and link be shown in the person's own reader, as an ordinary feed reader does? | The basic reading use |
| `fetch` | May the tool retrieve the feed automatically, and how often? | Robots, published feed terms, rate |
| `transient` | May feed content be processed in memory only for the current session, with nothing written? | The narrow reading mode (6.4) |
| `store` | May headline, link and feed-supplied summary be retained locally, for how long? | Default retention the same as Public (14 days); no full text in V1 |
| `excerpt` | May the feed-supplied summary be shown? | Truncation limits as the register's `maxChars` |
| `categorise` | May title or summary be classified (section, topic, tags) locally by rule? | Rule-based only; no model |
| `analyse-group` | May title or summary be fingerprinted and grouped, and used for other analytical processing (ranking, briefing, search indexing)? | V1 groups on headline fingerprints, as Public does |
| `images` | May images be fetched or shown? | Off in V1 |

A source may permit basic reading while prohibiting the others; the engine allows each use only where its own purpose is confirmed and fails closed otherwise. **Evidence for ordinary reading is deliberately light**: where a publisher's official terms clearly offer feeds to individuals for reader use (for example RUSI's RSS page), recording that clause, URL and date is enough for `read-display` and `fetch`; it does not need a legal review, and it says nothing about the other purposes, which stay `pending` until their own terms are read.

### 6.3 User-added feeds and bookmarks

* **A user attestation or a supplied feed URL is not a grant** of fetch, storage or analysis rights. The person records the feed URL, the terms URL they relied on and the date, and attests that they have lawful access; the tool records this, refuses feeds that need credentials or are paywalled, and starts **every purpose `pending`**. The tool does not decide the legal question for the person.
* **Resolving the earlier contradiction.** With `store` pending, the ordinary collector must not persist that feed's headlines or summaries, and the bookmark code must not either. The implementation therefore has no "collect then hide" path: the collector consults the effective purposes before writing, and **an item from a source without `store` confirmed is never written to state, the index, caches or bookmarks.** The refusal is a test (a fictional user-added feed with `store` pending leaves no trace of its items in any file under the home).
* **Transient reading mode** (where `fetch` and `transient` are confirmed, or the person has supplied terms under which they themselves choose to use it for their own reading, recorded as their own attestation and shown as such): the refresh reads the feed into memory, shows headline and link in the current session, and discards everything on exit or on the next refresh. No state, index, cache, group, briefing entry or history line is written. It supports reading only: no search, no grouping, no briefing.
* **Bookmarks** are a URL plus user-supplied metadata (tags and the person's own words). Publisher wording (headline, summary) is retained in a bookmark only where `store` is confirmed for that source; otherwise the bookmark shows the URL and the host, and the person may type their own title.
* **Reading history** records item identifiers and times; it holds publisher wording only where `store` is confirmed.

### 6.4 Defaults

Retrieve only feeds a publisher offers; honour robots and `Retry-After`; conditional GET and a polite interval; keep only what the feed itself supplies, and only where `store` is confirmed; link out for the article; no paywall circumvention, credentials, cookies or scraping; no model processing of publisher content; keep attribution (the credit machinery already exists); a purpose that a source's terms forbid is `not-permitted` and the engine fails closed on it. **Absence of terms is not permission.** Where UK law has narrow exceptions (non-commercial research and private study; text and data analysis for non-commercial research; fair dealing for reporting current events), they are **not relied on** for V1; the project has not answered whether a personal reader falls under them.

### 6.5 Withdrawal and expiry

A purpose can become `not-permitted` or lapse (an as-of date passes, a licence changes, the person removes a subscription, or the evidence is withdrawn). The engine then removes, within the next run and on demand, **everything derived under that purpose**: retained text (headlines, summaries, excerpts), search-index entries and the index itself if it cannot be edited, groups and tags and briefing entries built from the item, caches and the Personal build workspace's copy of the snapshot, history lines that hold wording, and bookmark text. A bookmark reduces to URL plus the person's own metadata. Retention expiry (default 14 days) uses the same sweep. The sweep is tested by planting canaries in each location and checking none survives; a rebuild follows so no deleted text remains in `dist`.

### 6.6 What the law and publishers say (read this session; not legal advice)

* **UK copyright has no general private-copying exception.** One was introduced in 2014 and quashed by the High Court in 2015 ([legislation.gov.uk note on SI 2014/2361](https://legislation.gov.uk/uksi/2014/2361/introduction/made); [GOV.UK](https://www.gov.uk/government/news/quashing-of-private-copying-exception)). "It is only for me" does not by itself make storing publisher content lawful.
* **Narrow exceptions exist** ([GOV.UK, Exceptions to copyright](https://www.gov.uk/exceptions-to-copyright)); this proposal does not rely on them (6.4).
* **Publisher terms are the practical basis, and they vary.** RUSI's official RSS page offers its feeds to individuals for reader use under stated non-commercial, attribution and linking conditions ([RUSI](https://www.rusi.org/rusi-rss-feeds)); that supports ordinary reading and is not a blanket grant for retention or analysis. The Guardian, BBC and AP terms were seen only in archived or mirror copies and are **unverified**. Reuters ended its public RSS feeds in June 2020. See the evidence plan for per-source status.

### 6.7 Evidence: what is reused and what is needed

* **Reuse, without repeating earlier audits:** open-licence evidence already on file (OGL-UK-3.0 for ONS, CC BY-ND 4.0 for Mongabay and others in the register), the terms review (`docs/sources/TERMS-REVIEW-2026-12-01.md`), the evidence audit for Global Voices and NASA, the MOD licence analysis and defence route, the register's evidence schema and archive-hash conventions. Public holds carry over: Personal starts with the Global Voices hold, NASA text rights pending and GOV.UK excluded, and may change them only through its own recorded assessment.
* **Genuinely new, only for sources Dream wants that the register lacks:** the publisher's feed terms and site terms read against the purposes in 6.2, **starting with basic reading** and only then the advanced purposes where wanted. The plan is in `docs/sources/PERSONAL-SOURCE-EVIDENCE-PLAN.md`. Acquiring it needs live network use and is **not authorised in this round**.
* **Not required for Personal:** the Public launch evidence (five independent organisations, active-feed verification, outreach), written permission requests, or the author-credit decision. These continue on the Public track unchanged.

### 6.8 What stays in force

Global Voices remains held; NASA text rights remain pending; GOV.UK remains excluded; Liberty Investigates remains stale; no correspondence is sent; no deployment, no live probe and no collection is authorised. Personal must not become a route for unlicensed material into Public (rules 4.2.3 and 4.2.6).

## 7. Implementation milestones

All development uses fictional data until P5. Effort recommendation for each: Claude Sonnet 5.5 at medium unless stated.

| # | Milestone | Content | Acceptance | Effort |
|---|---|---|---|---|
| P0 | Review | This proposal; Dream's decisions (done, section 9) | Approved with amendments | n/a |
| P1 | Product context and isolation | `src/product/context.mjs`; stamps; product-aware loaders (Public defaults unchanged); trusted Public roots and manifest list; resolved-path guards; the isolated-workspace design proven with a synthetic Personal build; synthetic-Personal isolation tests in CI; fictional canaries and tests 4.3 (1 to 12) | Public build identical apart from the stamp; all isolation tests green; Public figures measured before and after, no budget changed; one PR, reviewed before merge | Medium |
| P2 | Personal register and permission profile | The eight purposes in the register schema and validator; reuse rule; transient mode; withdrawal sweep; Personal readiness report; a fictional starter pack | Personal cannot widen Public; fail-closed tests; sweep tests; no live data | Medium |
| P3 | Local runtime, fictional feeds | `personal init / refresh / build / serve`; local server and API with token; Personal pages; user-added feed flow; section 4.5 hardening | Axe and behaviour checks; server tests; refresh-to-readable measured; Public unaffected | Medium to high |
| P4 | Briefing and balance | Briefing quotas and bounded weights; balance view; nuclear-energy overlay; History and Impact where practical | Determinism and balance-floor tests; no model | Medium |
| P5 | First real Personal collection | Evidence (6.7), then one manual run on Dream's laptop | Separate approval; evidence archived; run record in the home, not the repository | Medium, plus Dream's approval |

Only P1 is currently authorised, and only after this proposal merges; P2 to P5 are not started.

**Personal readiness criteria** (separate from Public launch readiness and from experimental grouping acceptance): P1 to P4 merged with green isolation tests, including the synthetic Personal tests in CI; every Personal source has its purposes assessed with evidence or an explicit `pending` that the engine honours; the balance floor tested; the local-server hardening tests green; the Personal build within its own budgets (page 80 kB as Public; state 18 MiB; no new runtime dependency); accessibility checks green; no tracked file, workflow or artifact references a Personal path. **Refresh-to-readable of 60 seconds is a provisional target**, to be measured on the actual Windows laptop in P3 and revised if the measurement says so. Public launch criteria and experimental grouping acceptance are unchanged and unaffected.

## 8. Implications

* **Isolation and security.** The strongest guarantee is that Personal data never exists on a runner or in the worktree, and Public never trusts a stamp. Residual risks: a person copying files by hand, and a local-server flaw; the second is covered by section 4.5 and its tests. Local files are not encrypted in V1.
* **Performance.** Public figures measured so far (collection p95 399 ms at 80 sources and 2,000 items a day) are for a much larger corpus than a personal reader, so collection compute is not expected to matter. The costs to measure on the laptop are the workspace copy and install, the Astro build and Pagefind per refresh; nothing is measured yet, and the Windows laptop has not been benchmarked. The practical approach is preferred over more infrastructure: cache the installed workspace and rebuild only after a refresh that changed something.
* **Maintenance.** One codebase, one test suite, one set of components. Costs: the `ProductContext` plumbing (small, in P1), a second budget entry, and the discipline that shared changes are Public changes for build-time purposes.
* **What could go wrong.** The isolated workspace proving too slow on the laptop (fallback: the product-aware data input, 4.4); a mainstream source's terms turning out stricter than a personal reader can use (the engine simply holds those purposes; the transient mode or an alternative source remains); scope creep toward the deferred list.

## 9. Decisions

**Approved by Dream on 2 December 2026 (19:15):** the direction and architecture in the list at the top; the amendments A to D; the V1 scope (section 5) and its deferrals; the implementation order (this proposal, then P1 only). The twelve initial research candidates are in the evidence plan and are not permissions.

**Not asked, defaults taken:** the internal code term `product`; no desktop framework; no model processing of publisher content; Personal retention the same as Public.

**Genuinely open:** none that blocks P1. Real Personal collection (P5) needs a separate approval after the evidence in 6.7 exists.

## Sources read for this proposal

[GOV.UK, Exceptions to copyright](https://www.gov.uk/exceptions-to-copyright) · [GOV.UK, Quashing of private copying exception](https://www.gov.uk/government/news/quashing-of-private-copying-exception) · [legislation.gov.uk, SI 2014/2361 (quashed)](https://legislation.gov.uk/uksi/2014/2361/introduction/made) · [RUSI RSS terms](https://www.rusi.org/rusi-rss-feeds) · Guardian, BBC and AP terms: secondary or archived copies only, unverified. Repository evidence: `docs/attribution/A6-INTEGRATION-AUDIT.md`, `docs/sources/*`, `config/sources.json`, `config/source-candidates.json`, `site/astro.config.mjs`, `site/.gitignore`, `scripts/build-site-data.mjs`.
