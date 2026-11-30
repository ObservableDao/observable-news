# Feed verification: a safe, read-only method (proposal)

Prepared 30 November 2026 for PR #16. **A proposal. Nothing here has been run, and nothing in it is authorised yet.** It needs Dream's approval, and the 7-day limit in it is a proposed figure, not an approved one.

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
| 1 | Registered sources whose **fetch** right is confirmed (six today: Global Voices, Mongabay, Liberty Investigates, GOV.UK, ONS and NASA; the readiness report lists the current set) | The feed URL, once, plus `robots.txt` | Covered by the existing manual live workflow; run on Dream's go-ahead |
| 2 | Any source whose **terms page** needs archiving for evidence (candidates marked terms-found) | The publisher's own terms page, once, plus `robots.txt`, to store its hash as evidence. No feed | Dream approves the list of pages |
| 3 | Sources whose fetch right is **pending** or **absent**, to learn only whether a feed is alive | The published feed URL, once, metadata discarded | **Needs an explicit decision.** Fetching a feed is the act whose permission is pending, so this tier is held until Dream decides it is acceptable as a one-request liveness check, or until permission is granted |

Tier 3 is the real policy question. It is the only tier that touches a source before its fetch right is confirmed. Until it is decided, such sources stay `unchecked`, which the readiness report counts honestly as unchecked rather than inactive.

## Cadence and the 7-day limit

The readiness report treats a recorded check older than `verificationMaxAgeDays` (proposed: **7 days**) as historical, and a recorded newest item older than 30 days as not active. A weekly manual run keeps the five-organisation target measurable. Scheduling it would be unattended collection, so it is **not** proposed until Dream approves it. Raising or lowering the limit is a one-line change in `src/sources/coverage-policy.mjs`.

## What this does not do

- It does not change any right, and finding a feed alive is never treated as permission.
- It does not collect, store or show any article content.
- It does not contact any publisher by email or form; it is a technical request an ordinary feed reader makes.
- It does not use a paid service, a new credential or a new repository.

## Approval gates

Dream decides: whether to adopt the method; the 7-day verification limit; whether tier 3 is acceptable; the first run's source list. Nothing has been run.
