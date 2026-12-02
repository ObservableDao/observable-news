# P1: product context and isolation scaffolding (2 December 2026)

Implements milestone P1 of `docs/proposals/DUAL-PRODUCT-PROPOSAL.md`. **Fictional data only.** No Personal feature, no Personal register, no real home, no collection, no probe, no deployment. Public behaviour, defaults, group ids, source policies, budgets and site output are unchanged apart from the product stamp (below).

## What exists

| Module | Purpose |
|---|---|
| `src/product/context.mjs` | `createProductContext({ product, home })`. Public has no home. Personal needs an explicit, initialised home (`initPersonalHome` writes `.observable-personal-home.json`) that is outside the repository worktree, not a link or junction, and not in a synced folder (OneDrive, Dropbox, iCloud, Google Drive, Documents, Desktop). In CI only a home made by the test harness in a temporary directory opens; real homes and the default location are refused. `resolveWrite` / `resolveRead` are the only ways a Personal tool turns a path into a place it may touch. `personalHomeOf` lets Public tools recognise a Personal home by its marker, with no environment variable. |
| `src/product/paths.mjs` | Resolved-path decisions: real path of the deepest existing ancestor (links, junctions, short names), Windows case, separator and `\\?\` normalisation, refusal of NUL, device paths, UNC shares and alternate data streams, link detection, synced-folder detection. |
| `src/product/stamp.mjs` | `requireStamp` / `requireProduct`. A stamp is defence in depth and is not proof of provenance. Unstamped is refused, except pre-P1 Public state that arrived through a trusted route (`legacyPublic`); Personal has no legacy. |
| `src/product/collected.mjs` | The in-memory trust registry (see "Threat model"). |
| `src/product/intake.mjs`, `config/public-input-manifest.json` | How anything enters the Public pipeline. The manifest is an **explicit allow-list of named files** (route, kind), with no directory roots and no patterns. Routes: `collector` (state a Public `collect()` produced from trusted input, unchanged since), `desk-bundle` (a token issued by `verifyDeskBundle`, which runs the real `acceptBundle` itself and binds the result to the SHA-256 of those exact bytes), `fixture`/`config` (an allow-listed file whose real path is exactly the listed path, with no link or junction below the repository root; **loaded by the intake**, so the object admitted is the one parsed from that file; an object offered with a path must equal that file's content). A path under a Personal home is refused on every route. |
| `src/product/public-build.mjs` | `buildPublicSnapshot(ctx, args)`: the Public snapshot path. It requires a register that came through the intake and trusted Public state, then calls the shared builder. |
| `site/src/lib/boundary.mjs`, `site/src/lib/expected-product.json` | The final website boundary (below). |
| `src/product/workspace.mjs` | The Personal build workspace: a copy of the tracked `site/` tree under `<home>/build/site`, with the Personal snapshot sealed by the Personal build as that copy's own `src/data/snapshot.json` and the copy's own `expected-product.json` set to `personal`. The repository is only read. |

Wiring into existing code (Public defaults unchanged): `collect()` and `buildSiteSnapshot()` take an optional `stamp` (default `{ product: 'public' }`) and check the state's stamp; `emptyState()` and the snapshot carry the stamp; `validateSnapshot` requires a consistent stamp; `scripts/build-site-data.mjs` admits its inputs through the intake rules; `source-readiness`, `source-coverage`, `verify-feeds` and `publish-run` refuse a path under a Personal home.

## Threat model

In scope: **accidental cross-product contamination, untrusted input files, and unsupported import paths** (a Personal file, state or register reaching a Public tool; a relabelled artefact; a link that redirects an input). Out of scope: code running in the process, and a maintainer who rewrites the application. The controls are accordingly small: trust is held by object identity in memory, so a file or a caller-supplied label cannot create it.

* `emptyState()` issues trusted state. `collect()` keeps trust only if its **input** was trusted (and, for Public, its register came through the intake); otherwise it still runs but its output is untrusted, so the Public snapshot path refuses it. A caller-supplied `product: "public"` never confers trust.
* A trusted state carries a digest of its provenance-bearing record fields (ids, source, URL, title, fingerprint, times, group ids). Records inserted or changed after trust was conferred make the digest differ and trust is lost. Cost: two digests per collection run, measured below.
* The legacy exception (pre-P1 unstamped Public state) works only for trusted state, so it cannot be used to smuggle Personal state with its metadata removed. Genuine pre-P1 state is read through `loadPublicJson` on an allow-listed `fixture-state` input.

## Entry-point audit

| Entry point | State |
|---|---|
| `scripts/build-site-data.mjs` (Public snapshot) | **Enforced.** Loads world, policy, taxonomy and library through the intake; builds through `buildPublicSnapshot`; seals the snapshot. |
| `source-readiness`, `source-coverage`, `verify-feeds`, `publish-run --store fs:` | **Enforced** for path arguments: refused under a Personal home. They are operator tools that print or verify; they do not build Public output. |
| Astro `site/src/lib/data.ts`; `check-dist`, `browser-checks`, `check-demonstration` | **Enforced**: product, home metadata and seal are checked at the build and again on what was built. |
| Persisted Public state loading | **Not yet integrated.** `loadPublicJson` exists and is tested; nothing persists Public state until collection is authorised. |
| `src/publish` (desk bundle export) | **Not yet integrated.** `verifyDeskBundle` and the token are tested; `gate.mjs` and `acceptBundle` are unchanged. Wiring them is a later, separately reviewed step. |
| Dist, Pagefind and artifact generation | Derived from the sealed snapshot in `site/`; `check-dist` and the browser checks refuse an unsealed or non-Public one. No separate publication path exists in this repository for Personal. |

## Final website boundary

`site/src/lib/data.ts` calls `assertSnapshotBoundary(raw, expectedProduct.product)` before anything uses the snapshot. The default Public build refuses a Personal snapshot, an unstamped one, one carrying Personal home metadata, and one that was not sealed by the Public build (the seal is a digest over the canonical snapshot, written only by `build-site-data`, so a hand-placed, copied, relabelled or altered file fails). The expected product is a **tracked file**, not an environment variable; no code on the boundary reads the environment. The Personal workspace writes its own `expected-product.json` and Personal seal in its copy; P3 completes the Personal build around that.

## Windows

`.github/workflows/isolation-windows.yml` runs only the isolation tests on `windows-latest` (real junctions, case-insensitivity, `\\?\` and device paths, UNC, alternate data streams, hard links, short names, trusted-input redirection) with synthetic temporary homes only. The path-string tests in `test/product-isolation.test.mjs` are simulations and prove nothing about Windows by themselves; `test/product-isolation-windows.test.mjs` is the real-filesystem evidence and is skipped (with a stated reason) elsewhere.

`personal init` refuses an existing non-empty directory instead of adopting it, and a marker that is a link, hard-linked, malformed or foreign is not a marker.

**Residual risks, accepted as proportionate:** a person or process with write access to the home or the repository can alter files after a check (time-of-check to time-of-use) and can modify the application itself; a second process writing to the home at the same moment is not coordinated until the P3 refresh lock; local files are not encrypted; short-name and stream behaviour depends on the volume.

## Tests (`test/product-isolation.test.mjs`, P1-1 to P1-21, and `test/product-isolation-windows.test.mjs`)

Path forms and Windows comparisons; contexts and refusal cases (inside or containing the repository, link or junction on the home, synced folders); write guards (direct, `..`, junction into the repository, junction elsewhere); CI refusal; stamps and legacy state; snapshot stamps; manifest validation; **forged provenance** on every route; a **link inside a trusted root** leading outside it; **the same fictional publisher in both products**, including deliberately relabelled Personal state; the Public snapshot byte-identical with a populated Personal home present, with the home variable set, and after removal; the Public readiness report unchanged by a Personal register that grants everything; a tracked-file scan for canaries and Personal paths; and the workspace test: after a synthetic Personal build, `git status --porcelain --ignored` is identical. Personal homes in the tests are temporary directories made by the test; nothing real is read or written. These run in the existing `test` job, so the synthetic isolation tests are part of CI, while the tooling refuses real homes there.

## What differs from the proposal, and what is not yet shown

* **Test 10 (local server: Host, Origin, token) is not in P1**, because no server exists until P3. The hardening rules stay as written in section 4.5 and become tests with the server.
* **The Astro build inside the workspace has not been run.** This sandbox cannot install the site's dependencies. P1 proves what the isolation requires (tracked tree copied, snapshot written into the copy, worktree unchanged, copy reproducible by hash). Running `astro build` and Pagefind in the workspace, and measuring it, belongs to P3; the fallback (a product-aware data input) remains available if it proves unsuitable.
* **The stamp changes Public output in exactly two places** (and the written snapshot gains a `seal`). `product: "public"` is added to the snapshot and state, so the snapshot's `buildId` (a hash of its content) changes and `collection.stats.stateBytes` grows by 19 bytes. Compared against the same fixture build on the previous main, every other field is identical.
* **The legacy rule.** Public keeps reading genuine pre-P1 state, only through the intake (see Threat model).
