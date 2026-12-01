# Proposed operational register update and revised readiness (1 December 2026)

**Proposal for review. Not merged automatically.** It changes the `operational` record of six sources in `config/sources.json` and nothing else: no right, evidence, licence, condition or permission changes. Operational activity (is the feed live?) is kept separate from permission eligibility (may we display or group it?). Source: the first verification run, a manual run by Dream on a Windows computer, validated and preserved in PR #30 (`docs/sources/verification-records/`). Each new record says so in its note.

## Proposed records (all checked 1 December 2026)

| Source | Proposed status | Newest item | Entries | Previous record |
|---|---|---|---|---|
| Global Voices | active | 2026-12-01 | 15 | active, checked 2026-11-28 |
| Mongabay | active | 2026-12-01 | 32 | active, checked 2026-11-28 |
| Liberty Investigates | **stale** | 2020-01-21 | 4 | unverifiable, 2026-11-30 |
| GOV.UK | active | 2026-12-01 | 20 | active, no newest date |
| ONS | active | 2026-12-01 | 10 | active, checked 2026-11-28 |
| NASA | active | 2026-12-01 | 10 | active, checked 2026-11-28 |

Liberty Investigates is **verified stale** by a completed check (every item dated, newest 2,506 days old against a 30-day window), which replaces "unverifiable". That does not show the publisher stopped publishing: the registered feed is stale, nothing more. The earlier unverifiable record and its site evidence are kept in the note. **GOV.UK is active but stays excluded** under A4: its profile is unresolved, so none of its items is usable.

## Revised readiness (`node scripts/source-readiness.mjs --as-of 2026-12-01`)

| | Before | After |
|---|---|---|
| Candidates in the register | 23 | 23 |
| Technically accessible | 6 | 7 |
| Recently verified active | 4 | 5 |
| Display-eligible and active | 4 | 4 |
| Independent organisations, display-eligible | 3 of 5 | 3 of 5 |
| Independent organisations, display-eligible and active | 2 of 5 | 2 of 5 |
| Launch gate (fetch and headline, evidenced) | not met | not met |

The independent count is unchanged: Global Voices and Mongabay are display-eligible and recently verified active; Liberty Investigates is display-eligible but its feed is stale. ONS and NASA are active and rights-confirmed, but they are government and institutional sources and **do not count as independent journalism**; GOV.UK is active but unresolved and excluded, so it is not usable coverage. Section-coverage requirements are unchanged and unmet. The Global Voices terms review (PR #29) is still open, so its display-right count is "subject to review".

Five of the six feeds were checked on 1 December 2026 and are recorded active. The policy treats a verification as current for 7 days, counted in inclusive whole UTC days: these records are **recently verified active through 8 December 2026** and become **historical from 9 December 2026** unless a new verification is made under a new approval (`node scripts/source-readiness.mjs --as-of 2026-12-08` counts five, `--as-of 2026-12-09` counts none). That is a statement about how long the operational evidence stays current. It is separate from the approval, which was **consumed** by the single run and is retired (PR #30). No replacement approval is authorised, and no routine re-verification is arranged while the launch remains blocked.

## Liberty Investigates: replacement feed (permitted desk research only)

No endpoint was requested and no feed URL was guessed. Searching the public web and reading the publisher's contact page found no RSS or Atom link, no syndication or republishing terms, and only an email newsletter signup run by Liberty. Search results show a live organisation (staff pages mention joining in 2026), which is about the organisation, not the feed. **No replacement feed was identified.** Options that need Dream's decision: ask the publisher whether a feed exists (contact is not authorised), or keep the source registered with a stale feed and excluded from the active count.

## Not done

No permission upgraded, renewed or withdrawn; no right or evidence changed; no feed probed; verification not repeated.
