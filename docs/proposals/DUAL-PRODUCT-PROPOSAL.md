# Observable Public and Observable Personal: one core, two isolated products (proposal, 2 December 2026)

**Status: for Dream's review. Nothing here is implemented.** No code, configuration, permission, hold or workflow changes with this document. Desk research only: no feed was fetched or probed, nothing was archived or hashed, nobody was contacted, no account, mailbox, repository, credential, Cloudflare resource or paid service was created, and nothing here is legal advice (it records what was read and what remains unknown). Fictional canaries are proposed for tests; no real Personal data exists.

## 1. Summary

* **One repository, one shared core, two products.** Observable Public stays what it is. Observable Personal is the same pipeline and the same site components run on the laptop against a **data home outside the repository**, with its own source register, its own permission profile, its own state, search index and build output.
* **Isolation is structural, not a flag.** Personal data lives where the public build cannot reach it by any default path, every persisted artefact is stamped with its product, and every loader fails closed on a mismatch. Personal never switches the rights engine off: it runs the same engine under a different, stricter-by-default permission profile.
* **First Personal milestone has no real data.** The isolation scaffolding and its adversarial tests come before any Personal feature, and the first real collection needs a separate approval and an evidence pack (section 6).
* **Naming.** In code "edition" already means the dated Daily Briefing (`src/site/edition.mjs`, `EDITION_RULES_VERSION`, `/briefing/[date]/`, the `Edition` types). To avoid a collision the code term would be **`product`** (`'public' | 'personal'`); the prose names stay Observable Public and Observable Personal. A reversible naming choice, flagged rather than asked.

## 2. What the repository already gives us (inspected, not assumed)

| Finding | Where | Consequence |
|---|---|---|
| The pipeline core is a set of functions of explicit inputs: `collect({ register, state, fetchSource, now, itemPolicy, signals, holds, … })` returns new state and stats; nothing in it knows where state lives | `src/ingest/collect.mjs` | Personal can call the same `collect` with a different register and state. No fork |
| Only the `productionX()` defaults read repository files, by URL relative to the module: `config/holds.json`, `config/item-policy.json`, `config/credit-rendering.json`, `config/correction-signals.json` | `src/sources/holds.mjs`, `src/ingest/item-policy.mjs`, `src/sources/credit-gate.mjs`, `src/ingest/revisions.mjs` | Those four are where a **product-aware loader** is needed. Defaults must stay the public ones so nothing existing changes |
| The site only ever sees one validated file, `site/src/data/snapshot.json`, built by `scripts/build-site-data.mjs` from register + state + taxonomy | `site/src/lib/data.ts`, `src/site/snapshot.mjs`, `src/site/validate.mjs` | The snapshot is the natural edition boundary: one snapshot per product, one validator, one Astro build per product |
| Permissions are applied at every consumer from the **effective** register (holds, item policy, credit gate), and fail closed on bad configuration | `docs/sources/PERMISSION-BOUNDARIES.md`, A4/A5/A6 tests | Personal reuses this machinery; it does not re-implement it |
| A5 already solved "write output only to an ignored directory, checked as it is on disk, refusing paths that resolve elsewhere" | `internal/figures/output.mjs`, `test/figure-flags-isolation.test.mjs` | The same guard, inverted, gives Personal's "never write inside the repository" rule |
| Feed fetching has robots handling, conditional GET, a user agent, and an SSRF guard (`netguard`) | `src/ingest/fetcher.mjs`, `src/ingest/netguard.mjs` | Needed unchanged for user-added feeds, where the URL is no longer ours |
| A local static server that applies `public/_headers` (so the CSP is tested as served) already exists | `site/scripts/serve.mjs` | Basis of the local Personal server; it must bind to `127.0.0.1` only |
| Pagefind search, the browser and axe checks, the credit machinery and the budgets are all site-level tools that take a `dist` | `site/scripts/*` | Reused per build, with their own budget entry for Personal |
| The Public build-time headroom is thin (cumulative +9.2% p50 against +10%, under 1.3 points) | A6 audit | Personal-only code must add **zero** build time to the Public build (see 4.4) |
| The taxonomy already has world, UK, politics, economy, business, AI, technology, science, space, defence and aerospace; there is no nuclear-energy section or tag | `config/taxonomy.json` | Most of Dream's topics need no new work; nuclear energy is a small Personal taxonomy overlay |

## 3. Architecture: shared core, product context

```
                 shared core (this repository, tracked, public)
  feed parsing ─ normalise ─ item policy ─ collect ─ group ─ snapshot builder ─ validator
  taxonomy engine ─ search build (Pagefind) ─ attribution/credit ─ site components ─ checks
                          │                                   │
              ProductContext('public')              ProductContext('personal')
                          │                                   │
   config/ (tracked) + fixtures                 $OBSERVABLE_PERSONAL_HOME (outside the repository)
   register, holds, item policy, credit gate    personal register, personal permission profile,
   state (CI memory), snapshot, dist            state, snapshot, personal dist, preferences, notes
```

**`ProductContext`** is a small module (`src/product/context.mjs`) that answers four questions and nothing else: which product this run is; which data root it may read; where it may write; what stamp its artefacts carry. It is constructed once at the entry point (a script), passed down, and never read from a global inside the core.

| Shared (no product-specific code) | Per product (selected by the context) |
|---|---|
| Feed parsing, normalising, item policy engine, collect, SimHash grouping, ids | Source register and its rights vocabulary (Personal: purposes, section 6) |
| Taxonomy engine and rules (Personal may add an overlay file for tags such as nuclear energy) | Permitted-use policy: holds, item policy, credit gate files |
| Snapshot builder, validator, ranking, Daily Briefing builder (quotas are parameters) | Collection schedule (Public: none yet; Personal: on demand) |
| Astro components, layouts, CSS, Pagefind, credit rendering, History and Impact | State file, story-group state, search index, snapshot, build output |
| Attribution and editorial-integrity wording scanners | Preferences, bookmarks, reading history, notes, watchlists (Personal only) |
| Security headers/CSP, accessibility and behaviour checks, test helpers | Deployment boundary (Public: later, separately approved; Personal: none, local only) |

**Personal-only pages and the API** (preferences, bookmarks, history, notes, watchlists) are added to the Astro build by a small integration that calls `injectRoute` **only when the product is personal**, from a directory that the Public build never imports. Result: the Public bundle contains no Personal code at all, not merely disabled code. (This is the one design point I could not prove here: the site cannot be built in this workspace, so it is to be prototyped in P3 against the real Astro version before it is relied on.)

## 4. Isolation (the fundamental requirement)

### 4.1 Options compared

| Option | Isolation | Simplicity | Verdict |
|---|---|---|---|
| **A. Gitignored folder inside the repository** (for example `personal/`) | One `git add -f`, a broad glob, an artifact path or a `.gitignore` edit away from exposure; every repo-walking tool (scans, benchmark fixtures, CI uploads) can see it | Simplest | Reject: the data is physically in the worktree the public build runs from |
| **B. Data home outside the repository, chosen explicitly** | The public build has no path to it; nothing to commit, upload or walk; Personal tools refuse to write into the worktree | Simple: one environment variable or `--home` flag | **Recommend** |
| C. A second clone of the repository with untracked configuration | Good, but two codebases to keep in step | Duplicates the code: the thing to avoid | Reject |
| D. A separate repository | Strong | Needs approval and doubles maintenance | Not proposed; not authorised |
| E. A branch | None: same history | | Reject |

**Recommendation: B, plus defence in depth.** On Windows the home would be `%LOCALAPPDATA%\Observable\personal` (not `Documents` or `Desktop`, which are commonly synced to a cloud account by default; that would copy private data off the machine without anyone deciding it should). It is created by an explicit `personal init`, never by the public tooling.

### 4.2 Rules, each enforced in code and each tested

1. **Explicit selection only.** The product comes from the entry script (`personal:*` commands set it; every existing command is `public`). Nothing auto-discovers the home. The Public build, benchmarks, publish and every workflow never read `OBSERVABLE_PERSONAL_HOME`; a repository scan fails if a workflow, a public script or a public site file mentions it or a Personal path.
2. **Stamp and refuse.** Every persisted artefact (state, snapshot, search index manifest, register, preferences) carries `product` and a random `homeId` for Personal. Each loader requires the product it was asked for. An unstamped or mismatched artefact is an error, never a guess. Legacy Public fixtures get the stamp in P1.
3. **Path guards, both ways.** Public tools refuse any input whose real path is under a Personal home. Personal tools refuse to write anywhere inside the repository worktree (real path, symlinks resolved, as A5 does for `internal-out/`), and write only under the home.
4. **A separate permission profile, never a bypass.** Personal is not "the Public engine with rights off". It runs the same engine, but its register records Personal purposes with their own evidence (section 6). Public's holds, item policy and credit gate are never loaded for Personal and Personal's are never loaded for Public. A source missing from the Personal register is not collected, whatever the Public register says.
5. **One-way transfer is forbidden by construction.** No code path copies items, groups, ranks, tags, notes or counts from Personal into Public state, snapshot, briefing or publish bundles. The publish/export path (`src/publish`, `src/bundle`) accepts only items from sources in the Public register with product `public`. A Personal run cannot write a Public snapshot because its output root is the home.
6. **No Personal deploy target.** Personal has no deploy command, no workflow, no Cloudflare configuration. `check:forbidden` gains a rule so none can be added quietly.
7. **Local server hardening.** The server binds `127.0.0.1` only; checks `Host` and `Origin` (DNS rebinding); state-changing calls need a per-launch random token; same CSP as Public; the browser makes no external request (no fonts, analytics or images from other hosts). Feed items link out; images are not fetched in V1.
8. **Logs and CI.** Personal commands never run in CI. Local logs go under the home and carry counts and ids, never headlines or notes. Public CI artifacts and logs therefore cannot contain Personal data because the data is not on the runner.

### 4.3 Canaries and adversarial tests (fictional only)

A fictional publisher, **Canary Personal Gazette** (`canary-personal.example`), with unique marker strings (for example `OBS-CANARY-PERSONAL-<random>`) placed in the Personal register, feed items, preferences, a bookmark title and a note, in a **temporary** home created by the test. Tests (to be written in P1 and extended later):

1. The Public build, with the Personal home environment variable set and a populated home present, produces a snapshot, `dist`, Pagefind index and `_headers` containing no canary and no Personal stamp.
2. A Public loader given a Personal state, snapshot, register or index refuses it by name.
3. A Personal loader given a Public artefact refuses it.
4. A Personal command pointed at an output path inside the worktree (directly, through `..`, through a symlink, through a junction) refuses before writing.
5. A tracked-file scan (`git ls-files`) finds no canary, no home-shaped path and no Personal marker; workflows and public scripts contain no Personal path or variable.
6. The publish/export path rejects an item whose source is not in the Public register, even with a valid stamp forged to `public` (the source check is separate from the stamp).
7. The Personal register entry for a source cannot widen a Public right: running the Public readiness report with a populated Personal home gives the same figures as without it.
8. A Personal build never writes `site/dist`, `site/src/data/snapshot.json` or any tracked file; the working tree is clean after it.
9. The Personal server rejects a wrong `Host`, a cross-origin request and a missing token.
10. Removing the home leaves Public byte-identical (build id, counts, page list) to a run that never had one.

### 4.4 Cost to Public

Personal adds no Public runtime or dependency, and its routes are injected only into the Personal build, so the Public build time is unchanged by it. Any change to **shared** components or styles is a change to Public and is measured against the pinned reference and the +10% budget like any other (headroom is thin; see the A6 audit). The Public build is the regression oracle for P1: its output must be identical except for the new stamp.

## 5. Observable Personal: recommended V1 scope

**Run model.** A lightweight local web application, not a desktop framework: one Node process, no new runtime dependency, started with one command, opened in the browser at `http://127.0.0.1:<port>`. It serves a static Astro build of the Personal snapshot plus a small token-protected local API for the few things that change without a rebuild (bookmarks, read state, notes, preferences). Nothing needs a cloud account or a paid service. A desktop shell (Tauri or Electron) is not recommended unless a need appears that a local site cannot meet (system tray refresh, installer); it would add a toolchain and an update surface.

**V1 essentials** (a functional reader, not a feature set):

| Feature | How it is met |
|---|---|
| General and world news; politics and economics; science, technology and AI; space; defence and aerospace | The existing sections and rules; the Personal register decides which sources appear |
| RAF, aviation, aerospace and defence; NASA and space; nuclear energy | Existing `defence`, `aerospace`, `space` sections; nuclear energy as a small Personal taxonomy overlay (rule-based tags, reviewed like the Public ones) |
| Custom permitted RSS subscriptions | Add by URL through the guarded fetcher (SSRF guard, robots, conditional GET); each needs a recorded Personal permission entry (section 6); no credentials, cookies or paywalled feeds |
| Personal topic preferences | Bounded weights (see balance below), stored in the home |
| Bookmarks and reading history | Local files; a bookmark stores link, title and the user's own tags only |
| Personalised daily briefing | The existing briefing builder with Personal quotas and weights; rule-based, deterministic, no model |
| Search | Pagefind over the Personal build; bookmarks and notes are not in the index |

**Later (V1.1 and beyond):** private research notes, watchlists (keyword or entity rules), OPML import/export and a home backup, a Windows scheduled-refresh helper (documentation only), a personal History and Impact view, per-source health and a "why am I seeing this" panel. **Not planned:** full-text article fetching or archiving, paywall or login handling, headless-browser fetching, model-based summarising or categorising of publisher content, mobile or remote access (that needs hosting and is not authorised).

**Balance, not a filter bubble.** Preferences reorder; they do not remove. The briefing keeps a fixed floor for general, world, UK, politics and economy before any weight applies; weights are clamped (for example 0.5 to 2.0); the existing per-publisher lead cap and independent-lead balance stay; a "from outside your usual topics" slot is reserved; and a weekly balance view shows the share of items by topic, source type and owner group, so the shape of what is read is visible rather than hidden.

## 6. Source-permission strategy

### 6.1 Separate questions, separate answers

Public asks: may Observable *republish* this? Personal asks: may *one person* read, retrieve, keep and analyse this on one machine? The answers differ and neither implies the other, except in one direction: a **confirmed Public right is also a sufficient Personal permission for the same purpose** (an open licence that allows redistribution allows private reading); a Personal permission **never** widens a Public right. Personal records permissions per purpose, each with a status (`confirmed`, `pending`, `not-permitted`, `absent`), a basis, evidence and an as-of date, in the same shape as the Public register:

| Purpose | Question | Notes |
|---|---|---|
| `read` | May the person read this in their own reader? | Ordinary feed use |
| `fetch` | May the tool retrieve the feed automatically, how often? | Robots, published feed terms, rate; the existing fetcher rules |
| `store` | May headline, link and feed-supplied summary be kept locally, for how long? | Default retention the same as Public (14 days); no full text in V1 |
| `analyse` | May the title or summary be categorised, fingerprinted and grouped locally? | V1 groups on headline fingerprints only, as Public does |
| `excerpt` | May the feed-supplied summary be shown? | Truncation limits as the register's `maxChars` |
| `images` | May images be fetched or shown? | Off in V1 |

### 6.2 What the law and publishers say (read this session; not legal advice)

* **UK copyright has no general private-copying exception.** One was introduced in 2014 and quashed by the High Court in 2015 ([legislation.gov.uk note on SI 2014/2361](https://legislation.gov.uk/uksi/2014/2361/introduction/made); [GOV.UK](https://www.gov.uk/government/news/quashing-of-private-copying-exception)). "It is only for me" therefore does not by itself make storing or copying publisher content lawful.
* **Narrow exceptions exist.** GOV.UK's guidance lists non-commercial research and private study (needing a sufficient acknowledgement), text and data mining **for non-commercial research**, and fair dealing for criticism, review and reporting current events, and says contract terms cannot stop the text-and-data-mining copies ([GOV.UK, Exceptions to copyright](https://www.gov.uk/exceptions-to-copyright)). Whether a personal news reader is "research or private study", and whether local grouping counts as text and data analysis, is a legal question this project has not answered. The proposal therefore **does not rely on these exceptions** for V1.
* **Publisher terms are the practical basis, and they vary.** Examples found: RUSI offers its RSS feeds to individual users and non-profits for non-commercial use ([RUSI](https://rusi.org/rusi-rss-feeds)); the Guardian's terms, as seen only on a third-party mirror and **not verified against the official page**, say personal and non-commercial use and restrict machine-learning use of content; the BBC's RSS terms were found only in 2005 to 2008 pages and the current terms are **not verified** (`config/source-candidates.json` already lists BBC News as `terms-unverified`). Absence of terms is not permission (the register's existing rule).
* **Consequence.** A conventional local RSS reader is reasonable ground only where the feed is offered for reader use and its terms do not forbid what we do. Each source is assessed for each purpose; none is assumed.

### 6.3 Defaults that keep V1 conservative

Retrieve only feeds a publisher offers; honour robots and `Retry-After`; conditional GET and a polite interval; keep only what the feed itself supplies (headline, link, date, the feed's summary); link out for the article; no paywall circumvention, credentials, cookies or scraping; no model processing of publisher content; keep attribution (the credit machinery already exists); a source whose terms forbid a purpose has that purpose `not-permitted` and the engine fails closed on it. **User-added feeds:** the person records the feed URL, the terms URL they relied on and the date, and attests that they have lawful access; the tool refuses feeds that need credentials, defaults all purposes except `read` and `fetch` to `pending` (so the item is shown with its headline and link and nothing more is done), and keeps this record in the home only. The tool does not decide the legal question for the user; it makes the assumption explicit and keeps the default narrow.

### 6.4 Evidence: what can be reused and what is genuinely needed

* **Reuse as is (no new evidence):** the terms evidence already on file for the registered sources (archived and hashed where it was archived; some entries are still `pending`), the terms review (`docs/sources/TERMS-REVIEW-2026-12-01.md`), the evidence audit for Global Voices and NASA, the MOD licence analysis and the defence route (`MOD-LICENCE-ANALYSIS.md`, `DEFENCE-COVERAGE-ROUTE.md`), and the register's evidence schema and archive-hash conventions. Public-confirmed rights carry over to Personal for the same purpose, **including the holds**: Personal starts by inheriting the Global Voices hold, the NASA text pending status and GOV.UK exclusion, and may relax them only through its own recorded assessment.
* **Genuinely new, only for sources Dream wants that the register lacks** (mainstream UK general news, defence trade and think-tank feeds such as those listed as research candidates): the publisher's feed or RSS terms and site terms, archived with a hash, read against the six purposes. That is the same desk method as the four-page evidence proposal (`FOUR-PAGE-EVIDENCE-PROPOSAL.md`), needs the network and so needs Dream's approval first. **Not needed now.**
* **Not required for Personal:** the Public launch evidence (five independent organisations, active-feed verification, outreach), written permission requests, or the author-credit decision. These continue on the Public track unchanged.

### 6.5 What stays in force

Global Voices remains held; NASA text rights remain pending; GOV.UK remains excluded; Liberty Investigates remains stale; no correspondence is sent; no deployment, no live probe and no collection is authorised. Personal must not become a route for unlicensed material into Public (rule 4.2.5).

## 7. Implementation milestones

All development uses fictional data until P5. Effort recommendation for each: Claude Sonnet 5.5 at medium unless stated.

| # | Milestone | Content | Acceptance | Effort |
|---|---|---|---|---|
| P0 | Review | This proposal; Dream's decisions (section 9) | Reviewed | n/a |
| P1 | Product context and isolation | `src/product/context.mjs`; stamps on state, snapshot and manifests; product-aware loaders (defaults unchanged); path guards; `isolation` job in CI; canary fixtures and tests 4.3 (1 to 10) | Public build identical except the stamp; all isolation tests green; no budget changed | Medium |
| P2 | Personal register and permission profile | Personal purposes in the register schema and validator; inheritance rule; readiness report for Personal; a fictional starter pack | Personal cannot widen Public; fail-closed tests; no live data | Medium |
| P3 | Local runtime, fictional feeds | `personal init / refresh / build / serve`; local server and API with token; `injectRoute` pages (preferences, bookmarks, history); user-added feed flow with the attestation record | Axe and behaviour checks on the Personal build; server tests; build time measured; the Public build unaffected | Medium to high (the injection must be proven on the real Astro) |
| P4 | Personal briefing and balance | Briefing quotas and bounded weights; balance view; nuclear-energy overlay; notes and watchlists if V1 is felt too thin | Determinism, balance-floor tests; no model | Medium |
| P5 | First real Personal collection | Starter pack evidence (6.4), then one manual run on Dream's laptop, as with the earlier inspection runbook | Separate approval; evidence archived; run record kept in the home, not the repository | Medium, plus Dream's approval |

**Personal readiness criteria** (separate from Public): P1 to P4 merged with green isolation tests; every Personal source has all six purposes assessed with archived evidence or an explicit `pending` that the engine honours; the balance floor tested; the local server hardening tests green; the Personal build within its own budgets (proposed: refresh to readable at most 60 seconds on the laptop, compressed page at most 80 kB as Public, state at most 18 MiB, no new runtime dependency); accessibility checks green; no tracked file, workflow or artifact references a Personal path. **Public launch and experimental grouping acceptance criteria are unchanged** and are not affected by Personal readiness.

## 8. Implications

* **Isolation and security.** The strongest guarantee is that Personal data never exists on a runner or in the worktree. The residual risks are a person copying files by hand and a local-server flaw; the first is a process matter, the second is covered by the hardening and tests above. Local files are not encrypted in V1 (no passphrase or key management); the home's location is the protection. Encrypting notes is a possible later step.
* **Performance.** Measured Public figures (collection p95 399 ms at 80 sources and 2,000 items a day; build time) are for a far larger corpus than a personal reader of tens of sources, so collection compute is not expected to matter. Rebuilding the static site after each refresh is the cost to measure on the laptop in P3; nothing about it is measured yet. The Windows laptop has not been benchmarked.
* **Maintenance.** One codebase, one test suite, one set of components: a fix to feed parsing, grouping, accessibility or attribution helps both products. The costs are the `ProductContext` plumbing (small, in P1), a second budget entry, and the discipline that shared changes are Public changes for build-time purposes. Personal-only code stays in directories the Public build never imports.
* **What could go wrong.** The `injectRoute` approach failing on the real Astro (fallback: a second small Astro project that imports the shared components, which the isolation design already allows); legal terms for a mainstream source turning out stricter than a personal reader needs to respect (the engine simply holds that purpose); scope creep toward the larger feature list (V1 is deliberately thin).

## 9. Decisions needed from Dream

1. **Approve the direction**: one shared core; Personal data in a home outside the repository (default `%LOCALAPPDATA%\Observable\personal`); P1 isolation work first, with fictional data only. (Everything else above is a default you can change later.)
2. **Name the sources you most want in Personal V1** (for example which mainstream and defence feeds), so a later evidence pack, which needs its own approval and network use, targets only those. Not needed to start P1.

Not asked, with the default taken: the internal code term `product`; no desktop framework; no model processing of publisher content; Personal retention the same as Public.

## Sources read for this proposal

[GOV.UK, Exceptions to copyright](https://www.gov.uk/exceptions-to-copyright) · [GOV.UK, Quashing of private copying exception](https://www.gov.uk/government/news/quashing-of-private-copying-exception) · [legislation.gov.uk, SI 2014/2361 (quashed)](https://legislation.gov.uk/uksi/2014/2361/introduction/made) · [RUSI RSS terms](https://rusi.org/rusi-rss-feeds) · Guardian and BBC terms: secondary or archived copies only, listed above as unverified. Repository evidence: `docs/attribution/A6-INTEGRATION-AUDIT.md`, `docs/sources/*`, `config/sources.json`, `config/source-candidates.json`.
