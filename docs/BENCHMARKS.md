# M0 benchmarks

Harness: `node scripts/bench.mjs [--runs 20] [--pagefind]` (recorded synthetic feeds) and
`node scripts/bench-live.mjs` (real registered feeds and terms archive), in `.github/workflows/benchmark.yml`.
That workflow is read-only, with no secrets and no schedule. The synthetic job runs on pull requests. The live
job, which contacts publishers, runs **only when started by hand on `main`**. Every live request goes through
`src/ingest/fetcher.mjs`, which checks robots.txt before each request and each redirect hop.

Test set-up, as in the architecture: 80 sources, 2,000 items a day, 30 days of history, half the feeds
answering 304; archive of 5,000 group pages, 300 explainers and 365 editions; every stage 20 times.
All synthetic pages are labelled as such. 10% of synthetic sources have no display rights, and their
headlines carry a canary marker that must never appear in output.

## Local baseline (2-core sandbox, Node 22, 20 runs)

| Stage | p50 | p95 |
| --- | --- | --- |
| Collection, steady state (80 feeds, compute only) | 0.61 s | 0.72 s |
| Collection, cold start | 0.38 s | 0.44 s |
| Live-layer render (1,368 files) | 1.25 s | 1.45 s |
| Archive render (5,665 files) | 4.09 s | 5.03 s |

| Threshold | Result |
| --- | --- |
| Collection p95 ≤ 3 min | Pass on compute (network time comes from the live run) |
| Live-layer build p95 ≤ 6 min | Render passes; checks and deploy are measured at the hosted-testing gate |
| Archive + Pagefind ≤ 15 min | Measured on runners only |
| Static files at 12 months < 15,000 | 7,033 before the search index |
| State < 25 MB | **Fails at 30-day retention (28.5 MB)**; the pre-agreed consequence, pruning after 14 days, gives 13.3 MB |
| Canary headlines in output | 0 |

## GitHub runner results (ubuntu-latest, 4 cores, Node 22, 20 runs per stage)

| Stage | p50 | p95 | Threshold | Result |
| --- | --- | --- | --- | --- |
| Collection, steady state (compute) | 0.49 s | 0.53 s | ≤ 3 min | Pass |
| Collection over the real network (7 live feeds) | 4.1 s | 4.4 s (2 runs) | ≤ 3 min | Pass |
| Live-layer render (1,368 files) | 0.31 s | 0.33 s | ≤ 6 min incl. deploy | Pass (render only) |
| Archive render (5,665 files) | 0.77 s | 0.83 s | | |
| Pagefind 1.6.0 over the archive | 2.65 s | 2.68 s | | |
| Archive + Pagefind | | 3.5 s | ≤ 15 min | Pass |
| Static files at 12 months | 12,765 | | < 15,000 | Pass (Pagefind adds 5,732) |
| State at 30-day retention | 28.5 MB | | < 25 MB | Fail → 14-day retention |
| State at 14-day retention | 13.3 MB | | < 25 MB | Pass |
| Canary headlines in output | 0 | | 0 | Pass |

Peak memory was about 1.2 GB. The live job fetched only sources whose Fetch right is confirmed. Every feed
except Tech Policy Press answers conditional requests with 304. Tech Policy Press serves an 870 KB feed of
300 items going back to 2023, with no 304, so it is the costliest feed per run.

**Real volume is far below the design load.** Confirmed independent sources: about 15 items a day
(Mongabay ~13.5, Global Voices ~1.3, Tech Policy Press ~0.3, Liberty Investigates 0). Government and
institutional: GOV.UK ~37 (its feed holds only the newest 20, so collection every 15 minutes keeps up),
ONS ~9, NASA ~5. Compute is not the constraint; content is (see `docs/sources/SOURCE-AUDIT.md`).

**Cadence.** Collection takes seconds and every threshold has large headroom, so the proposed 15-minute
cadence stands. The 30-minute fallback is not needed.

## Design changes the benchmark forced

* **Compact state.** Stored items keep only what later steps need: the title (only where display or grouping
  is permitted), the excerpt already cut to its licensed length, and the SimHash. The full summary is never
  stored. This took the state file from 93.6 MB to 28.5 MB.
* **Group pages only for groups with two or more independent publishers**, as the architecture specifies.
  The first draft rendered every active group (9,756 files per publish); now 1,368.
* **Retention: 14 days** (the architecture's consequence for an oversized state).
* **Review fixes (PR #8):** robots.txt is checked before every request and redirect (RFC 9309: an unreachable
  robots.txt means "disallow"); 14-day retention is the code default; item links must be on the source's own host
  (the "last two labels" shortcut wrongly matched any two `.co.uk` or `.org.uk` sites); missing, invalid or
  impossible dates are quarantined, since `Date.parse` turned "31 Febtember 2026" into 3 March; group ids continue from
  a stored counter, so a gap of more than 48 hours cannot reuse old ids.
* **Stale items are skipped at ingest.** The first live run found a feed whose old items were pruned
  and re-added as new on every run.
* **Terms evidence gets two hashes:** the raw copy changes on every fetch for dynamic pages, so a hash of the
  visible text is used to detect real changes. It was identical across runs for all 7 archived sources.

## Not measurable in M0

Deploy time, morning-edition trigger-to-live time and freshness all need the hosted-testing gate. Private
Actions minutes are an estimate: desk CI runs only on pull requests, and each export is about one billed
minute, so 2 exports a day is about 60 minutes a month, against a 200-minute budget. The renderer stands in
for Astro, so the M1 build must be re-benchmarked with the real templates.


## M1: the real Astro build (re-run of the stand-in benchmarks)

M0 timed a stand-in renderer. M1 replaces it with the Astro site, so the same stages were timed again on standard GitHub runners (4 cores), through `site/scripts/bench-site.mjs`. Each run covers the snapshot (pipeline replay, rights, ranking, editions), `astro build` and Pagefind.

| Build | Runs | Snapshot p95 | Astro p95 | Pagefind p95 | Total p95 | Files | HTML pages | Largest page (gzip) |
|---|---|---|---|---|---|---|---|---|
| Synthetic preview (189 items, 67 groups, 3 editions) | 20 | 0.15 s | 2.20 s | 0.44 s | 2.81 s | 239 | 96 | 21 kB |
| Full volume: 2,000 items a day for 14 days (25,871 shown items, 3,387 story pages, 14 editions) | 3 | 6.86 s | 31.37 s | 4.95 s | 43.11 s | 7,021 | 3,434 | 35 kB |

Against the thresholds:
* **Live-layer build, checks and deploy, p95, 6 minutes or less.** The full-volume build takes 43 s; the dist checks add seconds. Deploy is not measured until the hosted-testing gate.
* **Static file count at 12 months, under 15,000.** 14 days at full volume gives 7,021 files, and Pagefind is about half of them. The 12-month archive layer (M2) must be re-measured with Astro; M0's stand-in estimate was 12,765. If it nears the limit, the stated consequence applies: archive pages after 6 months.

Design changes from these runs:
* Latest covers the last 72 hours, at most 200 stories.
* Section fronts cover the last 7 days, at most 120 stories.
* Older stories keep their story pages and stay in search.
* Page budgets apply to compressed size (80 kB), the size readers download.

## M2A step A2: a valid comparison of the build time (1 December 2026)

**The approved budget** is the M1 full-volume build plus at most 10 per cent. Dream's review quoted an M1 baseline of 27.2 s p95
(limit 29.92 s). **The 27.2 s figure is part of the project record:** it appears in the historical M2 planning document, in the
performance description ("full-volume site build 27.2 s p95") and in the acceptance table ("within 10% of today (27.2 s p95)").
It was not found in this repository, its docs or any CI log, so it cannot be traced to a run here; this file does not claim it
was never recorded, and the planning document is left as written. The M1 figure measured and recorded in this repository is
43.11 s p95 over 3 runs (table above), on a GitHub runner. The two figures come from different environments and cannot be
compared with each other (next paragraph), so the budget is enforced as a relative comparison instead.

**Why the two cannot be compared directly.** GitHub-hosted runners differ in speed by up to 2x between jobs. The same
full-volume build, with identical code, has been recorded at 21.8 s (PR #18's run), 41.9 s and 42.2 s (runs on the same
code a few minutes apart, and PR #19's), and 44.5 s (PR #20's first run). A fixed seconds figure cannot be enforced across
such a spread: a 27.2 s limit would fail unchanged code on most runners, and a 43 s limit would pass a large regression on a
fast one. The earlier benchmark did not enforce any budget; it printed timings.

**The valid comparison.** `site/scripts/bench-compare.mjs` builds the target branch and this change on the **same runner in
the same job**, interleaved (base, head, head, base, ...) so drift hits both equally, with the same stages and timing
boundaries as `bench-site.mjs` (snapshot, `astro build`, Pagefind), at full volume (2,000 items a day for 14 days). The
integrity check is timed separately. It fails the job when head's total p50 or p95 exceeds base's by more than 10 per cent,
or when build plus checks exceed six minutes. The `compare` job in `site.yml` runs it on every pull request. The budget is
unchanged; what changed is that it is now enforced, relative to a base measured under the same conditions.

**Result for PR #20** (head 36ad108 against main 44a95a3, same runner, 5 interleaved pairs, full volume):

| Stage (seconds) | main p50 | PR #20 p50 | p50 change | p95 change |
|---|---|---|---|---|
| Snapshot generation | 6.8 | 7.2 | +5.6% | +3.6% |
| Astro build | 29.3 | 29.8 | +1.9% | +4.5% |
| Pagefind | 4.9 | 5.1 | +3.5% | +0.4% |
| **Total (build)** | 41.3 | 42.1 | **+2.0%** | **+4.5%** |
| Integrity check (separate, not in the total) | 5.4 | 8.2 | +52% (+2.8 s) | +52% |

Individual totals, main: 41.4, 41.4, 40.7, 41.3, 40.9 s. PR #20: 42.1, 42.3, 41.5, 43.3, 41.8 s. With 5 runs per tree p95 is the
slowest run, so read it with p50. Files: 7,042 on main, 7,044 on PR #20 (3,444 HTML pages on both, Pagefind 3,553 and 3,555).
Size: 174.82 MB and 177.4 MB (+1.5%).

**Attribution-related cost.** The extra snapshot time is `describeAttribution` and `ownerRows` per group (about 0.3 s over
18,195 groups). The extra Astro time is the owner headings and the added markup on 3,387 story pages. The integrity check
rose because every page now has its publisher text stripped for the wording scan (D2) and, on story pages, again for the
publisher-count check (D3). It is 2.8 s, outside the build total and well inside the six-minute ceiling.

**Conclusion.** The A2 build is 2 per cent slower at p50 and 4.5 per cent at p95 than main under equal conditions, within the
10 per cent budget. The absolute ~43 s in the first A2 run reflected a slower runner, not a regression: main on the same kind
of runner takes about 42 s.

## Grouping accuracy (M2)

Story-grouping accuracy is measured separately, on a labelled synthetic corpus: see
[GROUPING-BENCHMARK.md](GROUPING-BENCHMARK.md) and `docs/grouping/baseline.json`.

## Cumulative build-time budget: pinned reference (1 December 2026)

Each pull request is compared with the branch it targets, so a series of small, individually acceptable increases could add up
(+4.5% at A2, then more at each later step) without any single comparison failing. Two things guard against that.

1. **A pinned reference.** `config/perf-reference.json` names the commit every cumulative check is measured against: the M1
   merge `4ee872cf` (PR #10, the first full-volume Astro build). Its 43.11 s p95 is kept for the record only. The check never
   compares seconds; it builds the pinned commit and the current ref on the same runner, interleaved, at full volume, and applies
   the approved +10% to total p50 and p95. Above +7% (but within +10%) the run passes with a warning, so the budget is reviewed
   before it is exhausted. The pin changes only by a reviewed pull request that says why; the old pin stays listed here.
2. **Periodic end-to-end checks, not per-PR load.** The check is the manual `reference` option of the `site` workflow (Actions >
   site > Run workflow > reference). Run it before each milestone gate and after every fifth merged change touching `site/`,
   `src/` or `fixtures/site/`. It is one job of about 10 to 15 minutes, never triggered by pull requests or a schedule, and
   its result is kept for 90 days as `site-reference-<run id>`.

Ledger of measured same-runner increases (each against its own base, so they compound rather than add):

| Change | Head | Total p50 | Total p95 |
|---|---|---|---|
| A2 (PR #20) | 36ad108 | +2.0% | +4.5% |
| A4 (PR #23) | a0d9bc25 | +0.8% | +3.5% |
| A4 (PR #23), re-run after main moved | 5b37a939 | +0.1% | -0.1% |

### Cumulative reference result for P3 (6 December 2026)

`reference` job, run 47599404369 on head `46b0490e` (the P3 code; later commits change documentation only), five interleaved pairs against the pinned M1 merge `4ee872cf`, full volume: total **p50 -0.8%, p95 -4.8%** against the +10% budget (no warning). By stage (p50): snapshot -32.6%, Astro +5.7%, Pagefind +7.8%. The separately timed integrity check rose by about 287% (p50), which the total does not include; it is a check-time figure, reported here rather than hidden. Investigated on 6 December: absolute durations from the same log were base 4.0 to 4.1 s and head 15.1 to 15.9 s in all five pairs (about +11.5 s, consistently), outside the build total and far inside the six-minute ceiling (build plus check p95 is about 45 s). P3 did not cause it: `git diff origin/main..HEAD` shows no change to `site/scripts/check-dist.mjs` or `credit-checks.mjs`. The pinned base (M1 merge `4ee872cf`) simply predates checks that main has since gained and that run on every page: credit (#39), counts wording (D2/D3), headline-history and item-level exclusion (A3/A4), and a scan of every Pagefind index fragment. Those checks were measured earlier at 16 to 17 s (see the first reference run below). Only a profile with the full fixture could attribute the 11.5 s between them, and Astro and Pagefind builds run only in CI, so no per-check split is claimed. The checks were not weakened or reduced, and an 11.5 s cost does not justify optimising them. P3 changed `src/site/snapshot.mjs` only by an optional `purposes` argument that Public builds never pass. Budgets and the pinned reference are unchanged. Artifact `site-reference-47599404369` (ID 15965868855).

### Verification of the reference job before its first use (1 December 2026)

The job had never run, so each assumption was checked against the repository (no build was run for this check).

- **Reference commit.** `4ee872cfd9a2d9160f3a214248a731cc529c27ba` exists on `main` as the merge of PR #10 (the first full-volume Astro build). The job checks out with `fetch-depth: 0`, so `git worktree add` can reach it.
- **Tooling compatibility.** The pinned tree contains every file the comparison runs: `scripts/build-site-data.mjs`, `site/scripts/check-dist.mjs`, `site/scripts/bench-site.mjs`, `site/package.json` and `site/package-lock.json`. Its lockfile is byte-identical to `main`'s (Astro 7.4.13, Pagefind 1.6.0), so both trees use the same toolchain and `npm ci` works from the lockfile in each. The comparison script is run from the current tree and only executes the same three stage commands in each tree.
- **Comparable fixture volume.** `--scale` sets `OBS_SCALE=1`, which both trees read in `fixtureSnapshot`. The only change to the scaled workload since the pin is the filter in `fixtures/site/scale.mjs` that leaves out the later fictional portal, so the benchmark input is the original 13 publishers in their original order. Other fixture changes affect only the unscaled preview. **The two builds do not produce the same pages:** the current site has features the pin does not (attribution, story comparison, demonstration pages from later changes), so file count and size rise. That is the cumulative cost the check measures; it is a change in the product, not in the workload.
- **Timing boundaries.** Both trees are timed with identical boundaries: snapshot generation, Astro build and Pagefind index form the total; the integrity check is timed separately and excluded. Pairs alternate order (A B, B A, ...) on one runner.
- **Not compared.** Absolute seconds, and the recorded 43.11 s (a different runner on a different day).

What the result can and cannot support. With five pairs, the "p95" is simply the slowest of five runs, an empirical maximum, not a high-confidence estimate of the 95th percentile (that would need on the order of 20 or more runs per tree). The p50 is the median of five. Treat a result near +7% to +10% as indicative and repeat before acting. The budget is never changed by a failed check.

### First cumulative reference result (A6, 2 December 2026)

First run of the `reference` job (run 46809281136, head `5a9ac4d`, five interleaved pairs, full volume): total **p50 +9.2%, p95 +8.7%** against the +10% budget, so it passes with the +7% warning. By stage (p50): snapshot +13.8%, Astro +8.5%, Pagefind +6.3%. The integrity check is timed separately (4.4 s at the pin, 16 to 17 s now, because it checks credit, history and exclusion on every page) and is not in the budget. The budget was not raised. The margin is under 1.3 points, so the next change that adds build time needs to be measured against this reference and offset, or the budget reviewed, before it is merged.

Units, reconciled in A6 without relaxing any threshold: state limits are in MiB (18 MiB target = 18,874,368 bytes, 25 MiB ceiling = 26,214,400 bytes); where this document says "MB" for the 25 limit in the M0 tables above it meant MiB (the harness divides by 2^20). The page budget is decimal kB (80 kB = 80,000 bytes, the smaller reading). `scripts/bench-integration.mjs` also checks the state against 18,000,000 bytes.

Pins: `4ee872cf` (M1 merge), from 1 December 2026.

Limit of the method: the build is compared at full synthetic volume. A change that only affects live collection or the
12-month archive is not exercised by this check; those need their own measurements at their gates.
