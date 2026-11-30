# Feed verification: a safe, read-only method (proposal)

Prepared 30 November 2026 for PR #16; status updated after Dream's review the same evening. **Approved (30 Nov):** the read-only method for **tiers 1 and 2**, subject to review of its implementation and explicit source and page allow-lists; and the **7-day verification limit**, alongside the 30-day newest-item requirement. **Not authorised:** tier 3, any live run before its first run is approved, any schedule, credential or write-capable token. **Nothing has been run.** The tool is a separate small PR (`scripts/verify-feeds.mjs`, `src/sources/verify.mjs`), opened for review and not merged; the proposed first list is in `VERIFICATION-FIRST-RUN-PROPOSAL.md`. Implementation notes: the tool plans by default and needs `--run` plus a recorded approval in `config/verification-allowlist.json`; it sends no conditional requests, so a 304 is always `unverifiable`; redirects are not followed (the fetcher gained a `follow: false` option); it refuses tier 3 sources even if listed.

## Why

The desk's fetch tool can read only pages that a web search has surfaced, and it cannot fetch feed URLs. That is a limit of the tool. It says nothing about whether a feed is alive, so no feed has been recorded as inactive on that basis. The approved launch requirement is five independent organisations with confirmed rights **and active feeds**, where active means at least one item in the last 30 days. The readiness report now enforces that, so the register needs dated, repeatable evidence instead of recorded status words.

## What already protects a live check

These exist in the repository today (`src/ingest/netguard.mjs`, `src/ingest/fetcher.mjs`, `.github/workflows/benchmark.yml`) and the method reuses them unchanged:

- Every request and every redirect hop is checked against a public-address allowlist, and the connection is made to the address that was checked, so internal addresses and DNS rebinding are refused.
- `robots.txt` is read before every request and redirect, per origin, under RFC 9309 rules. A server error or timeout on `robots.txt` means no access.
- One identified user agent, a size cap, a timeout, no redirects followed automatically, conditional requests.
- The existing live workflow is manual-dispatch only, runs on a GitHub-hosted runner with `contents: read`, holds no secrets, writes nothing back and has no schedule.

## Method

A new script, `scripts/verify-feeds.mjs`, built on that fetcher. It does only these things:

1. **Read the register and the candidates file; contact nobody not on an explicit list.** The list is a command-line argument naming source ids. There is no "all" mode.
2. **One request per feed URL** (plus `robots.txt`), conditional where the server supports it. No crawling, no discovery by following links, no article pages, no images.
3. **Keep only metadata.** From the response it records the HTTP status, content type, the count of items, and the newest item date. It discards every title, link and text body when it exits. It never writes content to disk, to an artifact, or to the register.
4. **Emit a proposed `operational` record** per source, in the register's own shape:
   `{ status, checkedAt, newestItemAt, note }`, where `status` is `active` only if the feed parsed and its newest item is within the policy window, and otherwise `stale`, `blocked`, `moved` or `not-found` with the reason in `note`. A parse failure or a robots refusal is `blocked` or `unchecked`, never `active`.
5. **Never change rights, evidence or conditions.** The output is an artifact of proposed records only.

## Isolation

- The workflow has `permissions: contents: read`, no secrets, no deploy step, no schedule, and cannot push. It uploads its result as an artifact.
- A human reviews the artifact. Records enter `config/sources.json` through an ordinary pull request that the usual tests (the register validator and the readiness tests) check. Public-repository code is never run with a write-capable token, and nothing is pushed to the private desk repository's `main`.
- `newestItemAt` must not be later than `checkedAt`; the validator already rejects that.

## Three tiers, because the right to fetch differs

| Tier | Who may be contacted | What is requested | Approval |
| --- | --- | --- | --- |
| 1 | Registered sources whose **fetch** right is confirmed AND which are on an explicit allow-list (six today: Global Voices, Mongabay, Liberty Investigates, GOV.UK, ONS and NASA) | The feed URL, once, plus `robots.txt` | Approved in principle; the first run's list needs Dream's approval |
| 2 | An explicit allow-list of official terms and licensing evidence pages | The page, once, plus `robots.txt`, to store its hash as evidence. No feed | Approved in principle; the page list needs Dream's approval |
| 3 | Sources whose fetch right is **pending** or **absent**, to learn only whether a feed is alive | The published feed URL, once, metadata discarded | **Needs an explicit decision.** Fetching a feed is the act whose permission is pending, so this tier is held until Dream decides it is acceptable as a one-request liveness check, or until permission is granted |

Tier 3 is the only tier that would touch a source before its fetch right is confirmed, and it is not authorised. Such sources stay `unchecked`, which the readiness report counts as unchecked, never as inactive.

## Cadence and the 7-day limit

The readiness report treats a recorded check older than `verificationMaxAgeDays` (proposed: **7 days**) as historical, and a recorded newest item older than 30 days as not active. A weekly manual run keeps the five-organisation target measurable. Scheduling it would be unattended collection, so it is **not** proposed until Dream approves it. Raising or lowering the limit is a one-line change in `src/sources/coverage-policy.mjs`.

## What this does not do

- It does not change any right, and finding a feed alive is never treated as permission.
- It does not collect, store or show any article content.
- It does not contact any publisher by email or form; it is a technical request an ordinary feed reader makes.
- It does not use a paid service, a new credential or a new repository.

## Approval gates

Still to approve: the implementation (after review), the first run's source list and page list (proposed in the verification PR), and the run itself. Tier 3 stays unauthorised. Nothing has been run.

## How a result is classified (revised)

A failed check is never evidence of inactivity. Only a check that fetched and parsed the feed can say it is stale.

| Outcome | Recorded as | Counts as |
| --- | --- | --- |
| Fetched, parsed, newest item inside the window | `active` with `newestItemAt` | Active, while the check is within 7 days |
| Fetched, parsed, newest item older than the window | `stale` | Inactive (the only inactive outcome) |
| robots.txt disallows, or 401/403 | `blocked` | Blocked; says nothing about activity |
| 404 or 410 | `not-found` | Unreachable |
| A redirect to another URL (not followed) | `moved` | Unreachable at the registered URL |
| Timeout, DNS or TLS error, 5xx, size cap | `unreachable` | Unreachable |
| Parsed to nothing usable, or no dated items | `unverifiable` | Unreachable; no evidence either way |
| **304 Not Modified** | The earlier record is kept unchanged; no new `newestItemAt` | A 304 proves the feed did not change since a prior response, not that it has a recent item. It may be recorded as active only if the **same** run holds a reliable earlier record of that feed's newest-item date; otherwise it is `unverifiable`. The first run sends no conditional headers, so this arises only on a repeat run |
