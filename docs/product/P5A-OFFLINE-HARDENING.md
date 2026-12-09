# P5A: offline integration and hardening of the future Personal fetcher

Status: draft, for review. Nothing here authorises, performs or can perform a real outbound request. Fictional servers on this machine's loopback and temporary Personal homes only.

## What P5A is, and is not

P5A builds and tests the capability a later stage would use, so that stage can be reviewed as a decision rather than as new code. It is the first of three stages: P5A (this), P5B (source evidence, per-purpose assessment and configuration), P5C (separately authorised real-home initialisation and first real collection). P5B and P5C each need their own approval.

Not in P5A: any real collection, any probe of a publisher, any contact with a publisher, any automated archiving, any real Personal home, any deployment, any remote access, any account, domain, mailbox, credential or paid service, any permission upgrade, any activation of real configuration. The Public safeguards, launch gates and frozen experimental grouping are unchanged. Nothing in `src/` or `fixtures/` names a real publisher address for Personal, and a test pins that.

## What was added

| Piece | File | What it does |
|---|---|---|
| Operator identifier | `src/personal/app/operator-id.mjs` | The one format `ObservablePersonal/<version> (+<project-contact-URL>)`, built only from the program's own version and a contact page address. Inactive until a record in the Personal home says the contact route exists, is monitored and meets the archived requirements. With no record (today) nothing can be constructed. No contact address is built into the program. |
| Run plan and approval | `run-plan.mjs` | A plan lists exactly the feed addresses a run may request, the limits and a stated interval per source. Its SHA-256 is what a person approves by typing it. An approval is bound to that hash and to one home, expires, and is consumed once, under a lock. |
| Transport | `real-transport.mjs` | The permission-gated transport described below. |
| Validators and back-off | `fetch-state.mjs` | `state/fetch-state.json` in the home: ETag and Last-Modified per source, the time of the last request, a blocked-until time per origin. |
| Real entry | `real-run.mjs` | `runApprovedRefresh(ctx, { plan, nonce, now })`: those three options and nothing else. |
| Shell safeguard | `shell.mjs` | The persistent application shell carries a manifest of exactly what it holds, and is verified against it and against what the program holds every time a page or asset uses it. A changed, added, removed or unreadable file invalidates the whole shell, which is then removed. |
| Explanations | `server.mjs` | Plain statements on the Saved, Subscriptions and Sources pages. |

## What the transport enforces, in order

1. Exact approved endpoints. Only a feed address named by the approved plan, and the robots.txt of those exact origins, can be requested. No redirect is followed (the plan's limit must be zero). A redirect answer stops that source and is held for manual review; its destination is neither requested nor recorded, and no validator is ever sent to it. A value that is not a string is refused (a test found that an object converting to an approved address was accepted; fixed in this PR).
2. HTTPS only, with certificate and host validation. The one environment variable the module reads is `NODE_TLS_REJECT_UNAUTHORIZED`, and only to refuse to start if it is `0`. Nothing switches validation off.
3. Public destinations only. The shared guard checks the address and every DNS answer at connect time (private, loopback, link-local, metadata and other special ranges are refused).
4. The plan's request budget, each source's minimum interval, spacing between requests, and Retry-After (seconds or HTTP date; a malformed value falls back to the plan's conservative back-off; a valid period is never shortened, and one beyond seven days holds the origin for manual review instead of being cut to seven). A failure of any kind, including a refused connection or a timeout with no response, still starts the interval.
5. A timeout, a size cap applied while streaming and to decompressed bytes (a compression bomb is stopped), and an XML content-type allowlist.
6. Conditional requests from validators in the home, only for a source that keeps its stories and holds some. A reading-only source never has validators kept (a "not modified" answer would leave it empty after a restart), and validators from an answer that could not be read are not kept. Deleting a source's kept stories clears that source's validators, and a deletion made while a request is in flight is not undone. The back-off is not cleared: it is the publisher's request.
7. Eligibility, subscription, the exact endpoint, the conditions and the validity of the approval and plan are checked again immediately before every actual request (robots.txt included), after any wait. The production entry uses the real clock; simulated time exists only in isolated offline tests.
8. robots.txt is honoured for every origin in the shared fetcher's verification mode: a disallow, a redirect, a 401, 403 or 429, or an unreachable file means stop; only 404 and 410 mean "no robots.txt".

The request identifier is the only identifying header. No cookie, referer, origin or authorisation header is sent (tested).

## Fail closed

A run is refused before its first request if any of these is not true: the identifier is active and valid; the plan is valid (https, public host names, no port or credentials, normal form, no duplicates, limits in range, a stated interval, a request budget that covers the plan, at most seven days); an approval exists for exactly this plan and home, is unexpired and unused; every source in the plan is still subscribed, permitted to refresh, at the address the reviewed configuration names, and no more often than its reviewed interval. A refused run does not spend its approval. A run that starts spends it first, so a replay cannot run. Two runs racing on one approval admit one.

## No test transport in the real run path

`runApprovedRefresh` builds the production transport itself. It takes no transport, fetch function, mode or flag, and refuses any other key. `createTransportCore` (which accepts a connection function so tests can reach a local server) and `__executeWithTransportFactory` are used only by tests; `real-run.mjs` is imported by nothing in `src/`, so the command line, the server and the builder cannot start a run. A test reads the source and pins all of this, including that the command line still installs the network guard. The CI-only real-build test is unchanged in what it fetches.

## Runtime safeguard for the content-free shell

The shell is cut from a "page not found" page with its body removed. `assertShellContentFree` is a check that does not rely on that being right: the template has exactly one page-body marker, no main or article element, no per-build facts, and the layout files are only layout types; and neither the template nor any layout file holds a kept headline, excerpt, story address, saved note, or source feed address (raw, HTML-escaped, JSON-escaped or URL-encoded). It runs when the shell is cut (a failing shell is never written; the stored one stays), whenever the template is read for a page (a failing shell is not used, and the page falls back to the plain first-run layout), and at server start (a failing stored shell is removed). Tested against synthetic output locally and against the actual Astro output in the CI-only build test (a copy of the real site with a kept headline planted in its layout page, and in its stylesheet, is refused).

## Explanations

Saved, Subscriptions and Sources now say, in plain words: what a saved story is and how it differs from the stories kept for the news pages; what subscribing and unsubscribing do and do not do; exactly what the Delete buttons remove, that they cannot be undone and ask nothing further, that they are not a block, and what they leave alone; what "Keeps: yes" means. A test reads the pages and checks the statements, and checks that deleting does what the text says.

## What the tests cover (`test/p5a-offline.test.mjs`, 36 tests)

Identifier format and refusals; inactive without a record; plan validation, including hostile address forms; stable plan hash; approval binding, expiry, replay and a race; Retry-After forms; request headers; approved endpoints only; conditional requests; redirect limits and unapproved redirects; 429 and 503 back-off; interval after failure; robots.txt cases; request budget and spacing; permission withdrawal before and during a run; oversized, compressed, wrong-type, slow, dropped and half-sent responses; a whole approved run over a fictional publisher with a content-free run record; refusal before any request for every precondition; concurrent runs; hostile feeds through the whole run; the production binding refusing with validation off, using only https to approved origins (the https client replaced by a refusing spy) and refusing private destinations; static pins on the absence of any test route; no real address anywhere in configuration; temporary-home initialisation, use and removal; a real-type home with no reviewed configuration; validators cleared by deletion; the shell safeguard; the explanations.

## What cannot be tested offline

- TLS validation against a live hostile server. Offline, the tests show that validation cannot be switched off by this program, that the environment variable that would is refused, and that the connection is the shared guarded one. Behaviour against a real certificate chain, expiry or name mismatch is the platform's, and is first exercised in P5C.
- DNS behaviour against real resolvers (the guard is tested on addresses, not on a live rebinding resolver).
- Real publishers' behaviour: their robots.txt, their rate limits, their conditional-request support, their feeds.
- Windows behaviour of the new files (the Windows workflows run the Personal tests, which now include these files; their result is reported on the PR).

## Decisions for the reviewer

1. The contact route. The identifier format is accepted in principle; no identifier is active. The project information page route (the repository's issues page is the candidate) must be confirmed as existing, monitored and meeting the archived requirements by a person, and recorded in the home, before an identifier can be used. P5A creates none.
2. The package version `0.5.0` is accepted as the pre-release development version. It does not mean that Personal V1 or real collection is ready.
3. Destructive deletion now asks for confirmation (added in the corrective review; see P5A-CORRECTIVE-REVIEW.md). Cancelling changes nothing.
4. The plan's per-source interval is taken from the plan, bounded below by the reviewed configuration's interval; there is no default interval, so a plan that omits one is refused.

## Second-review additions (9 December 2026)

See "Second review" in `P5A-CORRECTIVE-REVIEW.md`. In short: feed-level sources with a shared organisation; the project policy floors and a persisted per-origin batch interval (`project-policy.mjs`, `real-transport.mjs`); a reviewed `scope.itemRestrictions` declaration with the A4 item policy for sources that need one (`item-restrictions.mjs`); the one-time, in-memory hand-over of reading-only stories (`transient-handoff.mjs`); a recoverable interface after a failed build; and the boundary corrections (oversize Retry-After, commit decided at commit time, validators, shell template re-hash). 83 offline tests (P5A-1 to P5A-83). The real server path stays inactive and P5C is not started.
