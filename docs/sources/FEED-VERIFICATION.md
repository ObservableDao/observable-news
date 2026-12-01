# Feed verification: a safe, read-only method

Status, 1 December 2026. **Approved by Dream (30 Nov):** the read-only method for tiers 1 and 2, subject to review of the implementation and explicit lists; the 7-day verification limit beside the 30-day newest-item requirement; the six registered feeds and six registered terms pages in principle, subject to the final reviewed request list. **Not authorised:** tier 3; any live run; any schedule, credential or write-capable token. **Nothing has been run.** The tool is `scripts/verify-feeds.mjs` with `src/sources/verify.mjs`, `src/sources/verify-output.mjs` and `src/util/entrypoint.mjs`, in PR #19, **not merged**. The exact first request list and its hash are in `VERIFICATION-FIRST-RUN-PROPOSAL.md`.

## Why

The desk's fetch tool cannot fetch feed URLs, so no feed has been recorded as inactive on that basis. The launch requirement is five independent organisations with confirmed rights and **active** feeds (at least one item in the last 30 days). The register therefore needs dated, repeatable evidence instead of status words.

## What already protects a live check (reused unchanged)

`src/ingest/netguard.mjs` and `src/ingest/fetcher.mjs`: every request and hop must go to a public address, and the connection is made to the address that was checked; one identified user agent; a size cap and a timeout; robots.txt checked per origin before every request. The existing live workflow is manual-dispatch, `contents: read`, no secrets, no schedule. The production collector's behaviour is **unchanged** by this PR: the fetcher gained two opt-in options that default off (below).

## How the tool works

1. **Plan (default, no network).** `node scripts/verify-feeds.mjs` prints the exact request list, including every robots.txt request, in order, with a SHA-256 **plan hash**. With no names on the command line it plans the approved selection and says whether a run would be allowed now and, if not, why not. There is no "all" mode.
2. **Approve (a person).** Dream records an approval in `config/verification-approval.json` in a reviewed pull request. It is bound to the exact plan:

   | Field | Meaning |
   | --- | --- |
   | `id` | One run id. One approval is one run |
   | `by`, `at` | Who approved, and when |
   | `validFrom`, `validUntil` | Dates (UTC), at most 7 days in total |
   | `sourceIds`, `pageIds` | The exact ids, in order |
   | `feedUrls`, `pageUrls`, `robotsUrls` | The exact URLs, in order |
   | `planHash` | Hash of the policy, the ordered requests, each feed source's owner and fetch-right state, and every page's marker phrases |

   The allow-list (`config/verification-allowlist.json`) only names what could be asked; it approves nothing. Editing it can never edit an approval.
3. **Run (a person, by hand).** `node scripts/verify-feeds.mjs --run --out-dir <dir>`. Nothing may be named on the command line with `--run`: the approved selection is the only selection.

### Everything is checked before the first request

The register must validate; the allow-list must validate; the approval must be complete, real-dated and inside its window; the plan must contain no refused item; and the source ids, page ids, feed URLs, page URLs, robots.txt URLs **and** plan hash must equal the approval's. Any difference stops the run with the reasons and **contacts nothing**. This is the answer to "an approval silently extending": a changed URL, a feed moved to another host (a new robots.txt destination), an edited marker phrase, a source whose fetch right changed, or a later or shorter list all change what is compared, and a run refuses.

### Even after approval, the fetcher can only ask for approved URLs

The run builds its fetcher with two opt-in options, both off by default everywhere else:

- `requestGate(url)`: called before **every** request, robots.txt included. A URL not in the approved list is not sent.
- `robotsMode: 'verification'`: robots.txt redirects are **not followed** (production follows up to five, per RFC 9309, and could end on a host nobody approved).

### robots.txt: conservative handling in verification mode

| robots.txt answer | Production (unchanged) | Verification |
| --- | --- | --- |
| 2xx | rules applied | rules applied |
| 404, 410 | no restrictions | no restrictions |
| 401, 403, 429 and every other 4xx | no restrictions | **disallowed**: run stops for that origin |
| 3xx | followed (max 5) | **disallowed**: not followed, reason recorded |
| 5xx, timeout, network error | disallowed | disallowed |

Why stricter: RFC 9309 lets a crawler treat "unavailable" 4xx answers as no restrictions, which is right for ordinary polite collection. But a 401 or 403 on robots.txt usually means a bot-blocking layer, and 429 means we are being rate-limited. Neither tells us the site welcomes a request, and a verification run can stop and ask a person at no cost. A feed refused this way is recorded `blocked` with the reason; it says nothing about activity. (The National Archives page returned 403 when Dream opened it by hand; if its robots.txt behaves the same, it will be reported `blocked`, not retried.)

### Where results go

A run writes **one new file** with a name the tool chooses (`verify-<run id>.json`) into a dedicated directory. Paths are resolved first (a string check on `config/` was not enough). The directory must be either `verification-runs/` (git-ignored) or one folder under it, or a directory **outside** the repository that does not contain it; it must contain no symbolic link anywhere in its path; and it must be empty or hold only earlier results. The file is created exclusively and without following links, so nothing is overwritten and a planted link is refused. The tool cannot write to source, config, credentials, workflows or repository metadata, and it never edits the register. Checked on Linux; on macOS give real paths (`/private/tmp`, not `/tmp`).

### Limits of the single-use rule (stated plainly)

The tool creates the result file **before** any request, so a second run with the same approval id in the same output directory stops before contacting anyone, even if the first run failed part-way. That is **all** it enforces. It cannot know about another clone, another machine, a different output directory or a deleted results file, and a test records that a different directory is not stopped. The real controls are the 7-day window and process: after a run, a reviewed pull request should record the result and retire the approval (set `approval` back to `null`). This repository makes no claim of technical enforcement beyond the one directory.

## What a result means

A failed or incomplete check is never evidence of inactivity.

| Outcome | Recorded as | Notes |
| --- | --- | --- |
| Fetched, parsed, newest dated item inside 30 days | `active` | Positive evidence even if some items are undated (the note says how many) |
| Fetched, parsed, **every** item dated, newest older than 30 days | `stale` | The only inactive outcome |
| Some items undated and the newest dated item is old | `unverifiable` | An undated item could be newer; inactivity is not established |
| Parsed, no usable dates; HTML or unparseable body; 304; a newest date after the check | `unverifiable` | No evidence either way |
| robots.txt disallows or is unresolved (see table); 401, 403, 429 | `blocked` | Says nothing about activity |
| 404, 410 | `not-found` | |
| A redirect (not followed) | `moved` | |
| Timeout, DNS or TLS error, 5xx, size cap, unapproved URL | `unreachable` | |

### Terms and licence pages (tier 2): hash-only checks

A page is fetched once. Only sizes, two hashes, a marker count and a comparison state are kept; no text. **A hash-only check is not licensing evidence** and the output says so (`evidence: "none"`). A 200 response counts only if it passes all of: an HTML content type; no password field; at least 200 characters of text; not a short login, challenge or access-denied page; and every marker phrase for that page present. Otherwise the outcome is `content-not-as-expected` with a reason (no hashes are then compared). Marker phrases are chosen from each page's URL and title, not its text (nothing has been fetched); a live page lacking them gets that safe outcome and a person looks.

**Comparison with the archived copy.** The register's archived hashes were made by `scripts/bench-live.mjs` as the SHA-256 of the body bytes and of `htmlToText(body)`. The tool makes both hashes the same way (method id `htmlToText-v1`, pinned by a test, so a change that would make hashes incomparable fails a test). The comparison reports `unchanged`, `markup-changed-text-same`, `text-changed`, `no-archive`, or `incompatible` (the archive was taken from a different URL, or lacks one of the two hashes; the archive records no method id, so this cannot be verified beyond the URL and hashes). **No hash result confirms, renews, narrows or withdraws any permission.** A changed text hash means a person re-reads the page.

## Three tiers

| Tier | Who may be contacted | What is requested | Approval |
| --- | --- | --- | --- |
| 1 | Registered sources whose **fetch** right is confirmed and evidenced, and which are on the allow-list | The feed URL once, plus the origin's robots.txt once | Approved in principle; the final list is bound by the approval record |
| 2 | An explicit allow-list of official terms and licence pages | The page once (robots.txt once per origin) | Same |
| 3 | Sources whose fetch right is pending or absent | Nothing | **Prohibited.** Refused by the tool even if listed |

## Cadence

Checks older than 7 days are historical and a newest item older than 30 days is not active. A weekly manual run would keep the target measurable; scheduling it would be unattended collection and is **not** proposed.

## What this does not do

Change any right (finding a feed alive is never permission); collect, store or show article content; contact any publisher by email or form; use a paid service, a new credential or a new repository.
