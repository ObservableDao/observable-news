# Audit: the older static renderer (`src/build/render.mjs`)

Requested before A2 changes anything. **Result: left unchanged. It is not retired by A2.**

## What it is

The M0 static renderer. It stood in for the Astro site so the M0 benchmarks had realistic page counts and weights. The real site (`site/`, Astro + Pagefind) replaced it for readers in M1.

## Who still uses it

| Consumer | Use | Why it still matters |
| --- | --- | --- |
| `scripts/bench.mjs` | `renderLive`, `renderArchive` over generated volumes | The recorded M0 benchmark baseline and the page-count / byte budgets the architecture was sized against. Changing the renderer would break comparison with the recorded baseline. |
| `test/ingest.test.mjs` | `renderLive`, `esc` | Defence-in-depth rights tests: an item without a confirmed headline right is never rendered, whatever the stored state says. These tests exercise the ingest-to-page path with the stored state. |

Not used by: the Astro site, `scripts/build-site-data.mjs`, `src/site/*`, either CI site build, or any publishing path (nothing publishes).

## What it reads, and whether A2 affects it

- It reads the **stored ingest state**, not the snapshot. Its `g.publishers` is `groups[id].publishers` from state, which `collect()` has always computed as distinct `ownerGroup`s (D-ATTR-2 recorded that the snapshot disagreed with state; A2 makes the snapshot agree with state, so the renderer was already on the corrected definition).
- Its group-page rule (`MIN_GROUP_PUBLISHERS = 2`) therefore already means two or more publishing organisations. It prints "N publishers · M items", which matches the approved wording.
- It has no per-publisher headings, no coverage labels and no comparison table, so none of the A2 surface exists in it.
- Verified by `test/attribution-a2.test.mjs` B7: stored-state keys and version are unchanged, so the renderer's inputs are unchanged.

## Remaining purposes, and a recommendation

1. Keep as the benchmark stand-in until the M0 baseline is formally superseded by the full-volume Astro benchmark (`bench-site`) in CI.
2. Keep as the second, independent check that rights are enforced at render time.
3. Retire only in a separate, reviewed change, once both purposes above are covered elsewhere. Not proposed now.
