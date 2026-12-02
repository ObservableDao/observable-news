# Known attribution defects (D-ATTR-1 and 2 fixed in A2; D-ATTR-3 fixed in A3)

Each defect below is **pinned by a test that fails when the defect disappears** (`test/attribution-characterisation.test.mjs`, tests named `KNOWN DEFECT D-ATTR-n`). The pin records today's behaviour so a refactor cannot change it by accident, and so nobody mistakes it for the intended behaviour. It is **not** a statement that the behaviour is right.

When the owning step fixes a defect, the pin fails on purpose. The fix then replaces the pin with an ordinary test of the corrected behaviour and marks the defect fixed here. A pin must never be edited to match new defective output.

| ID | Defect | Today | Expected correction | Fixed in |
| --- | --- | --- | --- | --- |
| D-ATTR-1 | The snapshot's per-group `publishers` counts distinct **register sources (feeds)**, not publishing organisations (`describeGroup` in `src/site/rank.mjs`). Two feeds from one organisation read as two "sources" in the interface. | Two reports from two feeds of one organisation: `publishers` 2, `owners` 1. | `publishers` is the number of distinct `ownerGroup`s (`src/site/attribution.mjs`). Same fixture: 1. | **Fixed in A2** |
| D-ATTR-2 | The stored state and the snapshot disagree. `collect()` stores `groups[id].publishers` as distinct `ownerGroup`s (already the corrected rule), while the snapshot's `publishers` is the feed count. | Same group: state 1, snapshot 2. | One definition, from the shared module, in both. | **Fixed in A2** |
| D-ATTR-3 | A headline revision is invisible. An item is keyed by its URL hash, and `collect()` skips any item whose id is already stored, so a changed title on the same URL is counted as a duplicate and the first title stays. | Title changes on a second run: stored title unchanged, `duplicates` 1, no record of the change. | Revisions recorded (first title plus the three most recent, only where permission to retain previous wording is recorded) with publisher-stated and observed times kept apart. Neutral revision notes. | **Fixed in A3** |

D-ATTR-3 as fixed in A3: the current headline follows the publisher's exact wording; previous wording is kept only under the separate `headline-history` right, which no real source has; correction and retraction labels come only from reviewed mappings, of which none exists. See `A3-CORRECTIONS-PROPOSAL.md` and `test/a3-headline-revisions.test.mjs`.

## Behaviour that is correct today and also pinned

- Group pages, homepage leads, the "just in" slot and the single-owner score penalty use `owners` (distinct `ownerGroup`s), not `publishers`. Two feeds from one organisation do not earn a page or a lead.
- `describeGroup`'s `owners` and `independent` equal the shared module's counts for every group in the fixture snapshot.

## Public pages that print counts (the A2 surface)

All reader-facing count wording is produced by `src/site/wording.mjs` and carried in the snapshot as `coverage`; Astro pages print it and never compose their own. Surfaces covered by A2: homepage, Latest, section pages, Daily Briefing, topic (library) pages, History & Impact, story (comparison) pages, About and methodology. `site/scripts/check-dist.mjs` fails a build whose own copy uses a retired phrase (D2) or whose story-page owner headings disagree with the count (D3). The older static renderer is unaffected: see `RENDERER-AUDIT.md`.

## Ownership is never inferred

Two register sources that share a homepage host but have different `ownerGroup`s are **not** merged, and are not treated as wrong either: separately owned organisations can legitimately share a host. `sharedHomepageAudit` lists them as an **evidence audit**. A person looks for evidence and records the review in `config/shared-host-reviews.json` (host, owners, date, conclusion, evidence). A review documents; it never changes a count. If the evidence shows common ownership, the fix is a register change to `ownerGroup` that cites it.

## Behaviour notes

- Two sources returning the same canonical URL produce one item. The first source in register order keeps it, with its own owner and permissions; the second source's attribution and rights are not transferred, and a missing right on the first source is not upgraded by the second (test A1-10).
- `byOwner` returns owners in sorted order and counts independent of input order. `ownerRows` is the reader-facing order: publishers by first report (ties by owner id), articles by publication time (ties by item id).
