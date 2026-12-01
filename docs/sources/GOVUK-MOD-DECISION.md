# GOV.UK and MOD items: decision record

Decided by Dream, 30 November 2026 (review of PRs #15 to #19). Recorded 1 December 2026. This settles the open question in `MOD-LICENCE-ANALYSIS.md` ("`headline-only` or `exclude`"). **Nothing is implemented by this record:** the item-level profile belongs to step A4. Exclusion is an approved policy, not yet an enforced one (see `DEFENCE-COVERAGE-ROUTE.md`).

## Decision

**Items whose applicable permissions remain unresolved are excluded.** Not headline-only, and not a blanket or permanent ban on the Ministry of Defence.

1. **Review uses individually.** Where the evidence supports a use for an item or class of items (collection, analysis, grouping, display), that use may be permitted for them, on that evidence. Headline-only collection, analysis, grouping and display is available *only* where the evidence supports each of those uses.
2. **Otherwise the item is excluded before it enters any prohibited path.** Exclusion happens ahead of analysis, grouping, storage and display, not after: an excluded item must not be stored, grouped or shown, and must not appear in a count.
3. **Unknown fails closed.** If an item's publishing organisation, or its own licence statement, cannot be determined, its permissions are unresolved and it is excluded.
4. **Held, unchanged.** GOV.UK **excerpts** and **images** remain held (excerpt `pending`, images `pending`). No right is upgraded by this decision.
5. **Narrow only.** An item-level rule can narrow a source-level right and can never broaden it.
6. **Not permanent.** Exclusion lifts, item class by item class, on evidence: a written statement from MOD's Crown copyright administrator that news-story and press-release text on GOV.UK is under the OGL for the use in question, or a per-item licence statement captured and reviewed. Neither exists today.

## What this means in practice (and does not)

- **Nothing is live.** No collection runs and nothing is published, so no MOD item has been stored or shown by a deployed system.
- **Today's register is unchanged.** `gov-uk` still records fetch, analyse, group and headline on the OGL for the feed as a whole. Until A4 can tell an item's organisation, the register entry is broader than this decision. The mismatch is recorded here and in the roadmap so that nothing treats the register entry as MOD clearance.
- **Provisional counts.** GOV.UK's contribution to section coverage and to the readiness report is provisional until A4: if MOD and unknown-organisation items are excluded, the GOV.UK contribution to sections (notably defence and aerospace) must be recomputed from the items that remain.
- **MOD is not a source of independent journalism.** Items that remain count only as government material, under the `hm-government` owner.
- **A4 is not started.** It needs, before design: whether the GOV.UK Atom feed carries the publishing organisation per item (unverified), and the tier-2 evidence pages in the first verification run (hash-only; evidence for a person to read, not permission).

## Related

`MOD-LICENCE-ANALYSIS.md` (evidence and the use-by-use table), `DEFENCE-COVERAGE-ROUTE.md` (how defence and aerospace coverage can be restored without overclaiming), `VERIFICATION-FIRST-RUN-PROPOSAL.md` (evidence pages in the proposed first run).
