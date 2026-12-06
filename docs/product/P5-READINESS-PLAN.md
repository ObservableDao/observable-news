# P5 readiness and integration plan (6 December 2026)

**Status: a plan for Dream's review. P5 is not started. No real collection, feed probe, automated archiving, publisher contact, permission upgrade, real Personal home initialisation, deployment, remote access, credential, account or paid service is authorised by this document or has happened.**

P5 is defined in `docs/proposals/DUAL-PRODUCT-PROPOSAL.md` (section 7): the first real Personal collection, after evidence exists, as one manual run on Dream's laptop, under a separate approval, with the evidence archived and the run record kept in the Personal home and not in the repository.

## 1. Where things stand

| Item | State |
|---|---|
| P1 product context and isolation; P2 permission model; P3 local app; P4 personalisation | merged (P4 as `ec7c1bc`, after two manual Windows sessions; see `P4-ACCEPTANCE-RECORD.md`) |
| Personal runtime data | fictional only; outbound collection is disabled; the fetcher is an injected transport that serves fixtures |
| Real Personal home | not initialised |
| Source evidence | desk research only (layer A) in PR #47 (draft, unmerged); nothing archived; no Personal configuration; every purpose absent and every feature unavailable for every source at runtime |
| Operator identifier | proposed, undecided (`P5-OPERATOR-IDENTIFIER.md`) |
| Laptop timing of the 60-second refresh-to-readable figure | not measured; the 5.2 to 8.7 s figures are CI-runner measurements on fictional data |

## 2. Readiness criteria

P5 is ready to be proposed for approval only when every row is met. Each is separate; none is met by another.

| # | Criterion | Needed from | Status |
|---|---|---|---|
| 1 | P1 to P4 merged with green isolation, permission and Windows checks | done | met |
| 2 | Evidence for the first source group archived by Dream, one session (`PERSONAL-ARCHIVING-CHECKLIST.md`) | Dream | not met |
| 3 | Each source assessed per purpose from its archived clauses, with licence conditions kept apart from project-imposed limits | Claude, on the archives | not met |
| 4 | Operator identifier decided and its contact route existing and accurate | Dream | not met |
| 5 | ONS requirements satisfiable (identifier, `Retry-After` handling, a recorded project refresh policy) or ONS left out of the first run | Dream | not met |
| 6 | A real fetcher built and tested against fictional servers only, with every guard below | Claude | not started |
| 7 | A real-home initialisation that cannot place data inside the repository, with its removal procedure tested | Claude | not started |
| 8 | A bound approval for the first run (a plan of exactly which hosts and addresses, with its hash), in the pattern the Public verification run used | Dream and Claude | not started |
| 9 | The persistent application shell shown to be content-free against actual generated Astro output | Claude | see section 4 |
| 10 | Laptop timing recorded for a refresh on fictional data on the actual laptop, and the budget decision for the real corpus | Dream's laptop | not met |
| 11 | BBC and Guardian terms read by hand, if either is wanted in the first run | Dream | not met (optional) |

## 3. Integration plan (what P5 would add, in order, each small)

1. **Evidence to configuration.** For each source, one written assessment per purpose (`read-display`, `fetch`, `transient`, `store`, `excerpt`, `categorise`, `group`, `analyse`, `images`) with the clause, the archive hash and date, and a status. Licence or terms conditions are recorded as such. **Project-imposed limits** (retention days, refresh interval, excerpt length, no images) are recorded in a separate column as the project's own policy, never presented as something the publisher said. A purpose with no clear clause stays `pending`.
2. **Real fetcher** (`src/personal/app/feeds.mjs` today serves fixtures): one transport that sends the single identifier, fetches only the feed addresses in the approved plan, over HTTPS, with a timeout, a response-size cap and no redirects to other hosts; conditional requests; robots honoured; stops on HTTP 429 for the `Retry-After` period; never retries sooner; sends nothing from the person's data. It is switched on only for a run named by the approved plan and refuses everything else (fail closed). Tested against local fictional servers, including 429, redirects, oversized bodies and slow responses.
3. **Real home initialisation.** A separate command from the preview, refusing any location inside the repository or a synced folder, writing the configuration from step 1 and an empty store, and recording the application version and the identifier. Removal is one documented command, tested.
4. **The first-run approval.** A plan file listing every host and address, the identifier, the intervals and the expected request count, with a hash; the run is refused unless the plan Dream approved has the same hash (the Public verification run's pattern).
5. **Run record.** Counts, status codes and error classes per source, the plan hash and the application version, kept in the home; no headlines, summaries or feed addresses of the person's own subscriptions in logs.
6. **Source health and the explanations from P4's follow-up** (`P4-ACCEPTANCE-RECORD.md`, "Future usability improvement"): why a source was skipped, what is kept, deletion versus unsubscribing. Small, and they reduce confusion on a real run.
7. **Laptop measurement** of refresh-to-readable with the real corpus size, recorded as a laptop figure with its provenance.

Not in P5: remote or phone access, scheduled background runs, accounts, deployment, watchlists, notes, notifications, any model processing of publisher content, any Public permission change.

## 4. Verifying the shell is content-free against actual Astro output

The persistent shell (`build/shell`) is cut from a generation's 404 page with its body removed and carries only layout files. The earlier tests checked it with a stand-in builder. The check against **real** Astro and Pagefind output is added to the real-build test (`test/personal-build.test.mjs`, P3-B1) in the pull request that carries this plan, and runs in CI only because Astro and Pagefind build only there. After the real build and refresh it asserts, on the real captured shell:

- the template body is exactly one marker and contains no `main` element, and the per-build date, build and edition attributes are blank;
- every stored file is under `files/`, has a layout extension, is not a search index, fragment or data page, is within the file and total caps, and is **byte-identical** to the layout file of the generation it was cut from;
- none of the retained headlines, excerpts (first 30 characters), item addresses, feed headlines and addresses of the fixture feeds, source names or feed addresses appears anywhere in the shell, searched as raw bytes and as text;
- the check is not vacuous: it fails if it has fewer than ten distinct strings to look for.

What it proves: for this build, no story or source text reached the shell. What it does not prove: that no future page would embed content in a layout file (hence the byte-identical rule and the extension allowlist), nor anything about real publisher data, which does not exist. For P5 it is proposed that the capture also refuse to keep a shell that contains any currently retained headline or address (a runtime self-check, cheap and fail closed).

## 5. Proposed small first source group

The aim is a few sources that between them exercise the homepage, search, categorisation and the briefing, chosen from what the layer A reading supports. This is a proposal from desk research; nothing is permitted until the archives are assessed.

| Source | Why it is useful | What limits it (layer A) |
|---|---|---|
| ONS | UK and economy; official; Open Government Licence | needs the identifier and a recorded refresh policy before any request; `store` and `transient` silent |
| Mongabay | environment and world; feeds listed; CC BY-ND appears compatible with private categorisation | text must not be altered; images restricted; `store` silent; one sentence to re-check |
| EASA | aerospace and aviation safety; reproduction authorised with acknowledgement | feed terms not stated; third-party items need care |
| RUSI | defence analysis | reading and fetching only; nothing found on storage or analysis, so it would be reading-only in practice |

Honest limits: no source here covers Business, and World is thin, so the briefing would report shortfalls on those sections rather than fill them; BBC and the Guardian would help but are unread. ESA, NASA, Dstl and World Nuclear News are not proposed for the first run (restricted, silent or unclear scope).

## 6. When Dream supplies the archives

Claude will read each archived page, assess every clause per purpose, and write the assessment in the form of section 3 step 1, keeping three things apart: what the licence or terms say, what the project chooses (retention, interval, excerpt length) and what the application can do as a result (layer C). No publisher is contacted, nothing is fetched and nothing is archived by software.

## 7. Approvals needed before P5 work begins

Dream's decision on the operator identifier; Dream's archives; Dream's approval of this plan; and, separately, Dream's approval of the first-run plan and hash before any real request. All current restrictions remain in force until then.
