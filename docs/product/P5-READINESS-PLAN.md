# P5 readiness and integration plan (revised 8 December 2026: three stages)

**Status: a plan for Dream's final review. P5A has been approved to start as its own draft pull request, using local fictional servers and temporary test homes only. P5B and P5C are not started and each needs its own separate approval. No real collection, publisher feed probe, publisher contact, automated archiving, permission upgrade, real Personal home initialisation, deployment, remote access, credential, account or paid service is authorised by this document or has happened.**

P5 is defined in `docs/proposals/DUAL-PRODUCT-PROPOSAL.md` (section 7): the first real Personal collection, after evidence exists, as one manual run on Dream's laptop, under a separate approval, with the evidence archived and the run record kept in the Personal home and not in the repository. This revision splits that work into three stages so that the engineering can be finished and tested offline before any evidence is assessed, and so that nothing real happens until it is separately authorised.

| Stage | What it is | Real outbound requests | Approval |
|---|---|---|---|
| **P5A** | Offline integration and hardening, tested with local fictional servers and temporary test homes | none, by construction | approved to start (separate draft PR) |
| **P5B** | Source evidence, per-purpose assessment and configuration | none | separate approval; permission activation needs its own |
| **P5C** | Real Personal home initialisation and first real news collection | the approved plan only | separate authorisation |

## 1. Where things stand

| Item | State |
|---|---|
| P1 product context and isolation; P2 permission model; P3 local app; P4 personalisation | merged (P4 as `ec7c1bc`, after two manual Windows sessions; see `P4-ACCEPTANCE-RECORD.md`; not reopened) |
| Personal runtime data | fictional only; outbound collection is disabled; the fetcher is an injected transport that serves fixtures |
| Real Personal home | not initialised |
| Source evidence | desk research only (layer A) in PR #47 (draft, unmerged, at `eb99d4f`); nothing archived; no Personal configuration; every purpose absent and every feature unavailable for every source at runtime |
| Operator identifier | format accepted in principle, **inactive** (`P5-OPERATOR-IDENTIFIER.md`; draft information page in `docs/project/OBSERVABLE-PERSONAL-FETCHER.md`) |
| Laptop timing of the 60-second refresh-to-readable figure | not measured; the 5.2 to 8.7 s figures are CI-runner measurements on fictional data |

## 2. Four things that stay separate

Throughout P5A, P5B and P5C, these are four different records and none stands in for another:

1. **Publisher conditions**: what the licence or terms actually say, with the clause, the archive hash and date.
2. **Project-imposed limits**: the project's own policy (retention days, refresh interval, excerpt length, no images). Never presented as something the publisher said.
3. **Runtime eligibility**: what the application will allow as a result (permissions per purpose, features available or unavailable). A purpose with no clear clause stays pending and the feature unavailable.
4. **Collection authorisation**: Dream's separate, per-run approval of an exact plan (hosts, addresses, identifier, intervals, request count) bound to its hash.

## 3. P5A: offline integration and hardening

Scope: local fictional servers and temporary test homes only. No publisher address, real host name, real feed or real Personal home appears in any test, fixture or default. It is a separate, narrowly scoped draft pull request, not merged automatically.

**A1. A permission-gated transport.** The fixture transport stays the default. A second transport exists that can reach a network address, but it is constructed only from an explicit, validated plan and refuses every request that the plan does not name.

**A2. Exact approved-endpoint restrictions.** Only the exact addresses (scheme, host, port, path and query) listed in an approved plan can be requested. Any other address, including a different path on the same host, is refused before any connection is made.

**A3. HTTPS validation for real mode.** Real mode accepts only HTTPS with certificate and host name validation on. Certificate checks cannot be switched off by configuration. Plain HTTP and downgrade redirects are refused.

**A4. Redirects, DNS and private addresses.** Redirects are followed only within the plan, only to an exact approved address, and only up to a small limit. The resolved address is checked after resolution and again at connection, and loopback, link-local, private, multicast, unspecified and metadata-service ranges are refused, so a name that resolves to a private address, or a redirect to one, fails.

*Updated by the corrective review (`P5A-CORRECTIVE-REVIEW.md`): the implementation follows no redirect at all (the plan must state a limit of zero); a redirect holds the source for manual review. The paragraph above is kept as the original plan.*

**A5. Timeouts and response-size limits.** Connection, first-byte and total timeouts; a body-size cap enforced while streaming (not after buffering); a decompressed-size cap; a cap on header size and count.

**A6. Conditional requests, retrieval intervals, rate limiting and Retry-After.** `If-None-Match` and `If-Modified-Since` from stored validators; a minimum retrieval interval per source from the plan (never invented here; tests use fictional intervals); a global request rate limit; on HTTP 429 or 503 with `Retry-After` the source is not requested again before that time, and a missing or malformed `Retry-After` falls back to a conservative project value.

**A7. Fail closed.** If the identifier, the approval, the permission or the configuration is absent, invalid, expired, altered or for a different plan hash, the real transport is not constructed and no request is attempted. Each refusal is reported in plain language.

**A8. Malformed, oversized and malicious feed responses.** Wrong content types, truncated or malformed XML, entity-expansion and other XML bombs, extreme nesting, enormous item counts, control characters, script and markup injection in titles and summaries, hostile or relative links, and oversize fields. Each is rejected or neutralised, the source is marked as failed with an explanation, and no other source is affected.

**A9. Tests of concurrent refreshes, permission withdrawal and approval replay.** Two refreshes at once do not duplicate requests or corrupt the store; withdrawing a permission during a refresh stops further requests and discards uncommitted items for that purpose; an approval cannot be used twice, used after expiry, or used with an edited plan.

**A10. Temporary-home initialisation and removal tests.** Initialisation of a temporary home that cannot be placed inside the repository or a synchronised folder, and a documented removal that is tested end to end. This is the real initialisation code exercised against temporary directories only; it is not run against Dream's real home.

**A11. Clearer explanations.** Plain-language text for what the application keeps, the difference between a retained story and a subscription, and what destructive deletion removes, with a confirmation before any destructive deletion (this is the follow-up recorded in `P4-ACCEPTANCE-RECORD.md`).

**A12. Runtime safeguards for the persistent content-free shell**, with tests against actual generated output. The capture refuses to keep a shell that contains any currently retained headline, excerpt or address (a cheap, fail-closed self-check), in addition to the real-Astro test already in PR #48.

**No test-only transport mode in real collection.** The fixture and fake-server transports are selected only by test code that constructs them directly. There is no configuration value, environment variable, command-line flag or default that selects a test transport in the real run path, and no path by which a test transport can be activated accidentally in real collection. The real run path refuses to start if any test hook is present. A test asserts this by inspecting the real run path and trying every configuration route. The reverse also holds: the real-fetch capability is designed and tested without authorising any real outbound publisher request.

**P5A exit criteria:** every item above has automated tests against local fictional servers and temporary homes; the full suite and CI are green; the isolation and permission checks are unchanged; a short written account separates what is automated from what is manual; and no real address appears anywhere. Laptop timing is part of P5A only in the sense that the measurement procedure is written and tested; the measurement itself is taken in P5C preparation on Dream's laptop with fictional data.

## 4. P5B: source evidence, per-purpose assessment and configuration

Nothing here is activated without Dream's separate approval. No publisher is contacted, nothing is fetched and nothing is archived by software.

**B1. Candidates, not a register.** ONS, Mongabay, EASA and RUSI are an initial research and integration candidate group. They are not an approved collection register. BBC and the Guardian remain high-priority general-news candidates (their terms are unread by hand).

| Source | Why it is a candidate | What limits it (layer A) |
|---|---|---|
| ONS | UK and economy; official; Open Government Licence | Fair use and bots guidance read at layer A; needs the identifier and a recorded project refresh policy before any request; `store` and `transient` silent |
| Mongabay | environment and world; feeds listed; CC BY-ND appears compatible with private categorisation | text must not be altered; images restricted; `store` silent; one sentence to re-check |
| EASA | aerospace and aviation safety; reproduction authorised with acknowledgement | feed terms not stated; third-party items need care; substitutions settled in the checklist |
| RUSI | defence analysis | reading and fetching only; nothing found on storage or analysis |
| BBC, Guardian | general UK and world news (high priority) | terms not yet read by hand |

Honest limits: no candidate here covers Business, and World is thin, so a briefing would report shortfalls on those sections rather than fill them. ESA, NASA, Dstl and World Nuclear News are not proposed for a first run (restricted, silent or unclear scope).

**B2. Per-purpose assessment against all nine purposes** (`read-display`, `fetch`, `transient`, `store`, `excerpt`, `categorise`, `group`, `analyse`, `images`). When the manual archives arrive, Claude assesses the actual licence scope against each purpose. A sufficiently broad licence may support several internal purposes without using our exact terminology; the assessment records the clause and why it covers the purpose, rather than waiting for a phrase. Each written assessment carries the clause, the archive hash and date, and a status. A purpose with no clear clause stays `pending`.

**B3. Configuration, not activation.** The assessments become a proposed Personal configuration in the four-record form of section 2. Proposing it changes nothing; no source permission is upgraded and no real configuration is activated in this stage without Dream's separate approval.

**B4. Identifier and contact route.** The contact route is created or confirmed, shown to be monitored and shown to satisfy the archived requirements before the identifier is activated (`P5-OPERATOR-IDENTIFIER.md`).

**B5. Archives.** Dream archives the first group in one session using `PERSONAL-ARCHIVING-CHECKLIST.md` (eight proposed captures at present). BBC and Guardian terms read by hand if wanted.

## 5. P5C: separately authorised real-home initialisation and first real collection

Needs its own explicit authorisation after P5A is merged and P5B is complete. A single manual run on Dream's laptop.

1. **Real home initialisation**: a separate command from the preview, writing the approved configuration and an empty store, recording the application version and the identifier. Removal is the documented, tested command from P5A.
2. **The first-run approval**: a plan file listing every host and address, the identifier, the intervals and the expected request count, with a hash; the run is refused unless the plan Dream approved has the same hash (the Public verification run's pattern).
3. **Run record**: counts, status codes and error classes per source, the plan hash and the application version, kept in the home; no headlines, summaries or personal subscription addresses in logs.
4. **Source health**, using the explanations from P5A.
5. **Laptop measurement** of refresh-to-readable with the real corpus size, recorded as a laptop figure with its provenance.

## 6. Readiness criteria

P5C is ready to be proposed for approval only when every row is met. Each is separate; none is met by another.

| # | Criterion | Stage | Needed from | Status |
|---|---|---|---|---|
| 1 | P1 to P4 merged with green isolation, permission and Windows checks | done | | met |
| 2 | P5A merged (items A1 to A12 and the exit criteria) | P5A | Claude, Dream's review | not started |
| 3 | Evidence for the first source group archived by Dream, one session | P5B | Dream | not met |
| 4 | Each source assessed per purpose from its archived clauses, the four records kept apart | P5B | Claude, on the archives | not met |
| 5 | Dream's separate approval of the proposed configuration | P5B | Dream | not met |
| 6 | Operator identifier active: contact route exists, is monitored, and satisfies the archived requirements | P5B | Dream | not met |
| 7 | ONS requirements satisfiable (identifier, `Retry-After` handling, a recorded project refresh policy) or ONS left out of the first run | P5B | Dream | not met |
| 8 | A bound approval for the first run (plan and hash) | P5C | Dream and Claude | not started |
| 9 | The persistent application shell shown to be content-free against actual generated Astro output | P5A | Claude | in PR #48 (CI) |
| 10 | Laptop timing on fictional data on the actual laptop, and the budget decision for the real corpus | P5C | Dream's laptop | not met |

## 7. Verifying the shell is content-free against actual Astro output

The persistent shell (`build/shell`) is cut from a generation's 404 page with its body removed and carries only layout files. The earlier tests checked it with a stand-in builder. The check against **real** Astro and Pagefind output is in the real-build test (`test/personal-build.test.mjs`, P3-B1) in PR #48, and runs in CI only because Astro and Pagefind build only there. After the real build and refresh it asserts, on the real captured shell:

- the template body is exactly one marker and contains no `main` element, and the per-build date, build and edition attributes are blank;
- every stored file is under `files/`, has a layout extension, is not a search index, fragment or data page, is within the file and total caps, and is **byte-identical** to the layout file of the generation it was cut from;
- none of the retained headlines, excerpts (first 30 characters), item addresses, feed headlines and addresses of the fixture feeds, source names or feed addresses appears anywhere in the shell, searched as raw bytes and as text;
- the check is not vacuous: it fails if it has fewer than ten distinct strings to look for.

What it proves: for this build, no story or source text reached the shell. What it does not prove: that no future page would embed content in a layout file (hence the byte-identical rule and the extension allowlist), nor anything about real publisher data, which does not exist. P5A item A12 adds the runtime self-check.

## 8. Not in P5

Remote or phone access, scheduled background runs, accounts, deployment, watchlists, notes, notifications, any model processing of publisher content, any Public permission change. The existing Public safeguards, launch gates and frozen experimental grouping remain unchanged.

## 9. Approvals

- P5A: approved to start as a separate draft PR, local fictional servers and temporary test homes only. Merge needs Dream's later decision.
- P5B: separate approval; permission activation needs its own approval again.
- P5C: separate authorisation; the first-run plan and hash are approved separately again before any real request.

All current restrictions remain in force until each approval is given.
