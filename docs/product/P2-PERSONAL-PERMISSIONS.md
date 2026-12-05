# P2: Personal permission model (fictional material only)

Scope: a practical permission model for ordinary personal news reading, not a copy of the Public licensing process. Code is in `src/personal/`, the fictional starter pack in `fixtures/personal/starter-pack.json`, tests in `test/personal-permissions.test.mjs` (P2-1 to P2-18). No real source, feed, headline or person appears anywhere; no feed was requested; no Public permission, hold or evidence record was touched.

## 1. Purposes and features

Nine purposes, each recorded and assessed on its own (`src/personal/permissions.mjs`):

| Purpose | Meaning |
|---|---|
| `read-display` | Ordinary reading: headline and link in the person's own reader |
| `fetch` | Automated retrieval of the feed |
| `transient` | Necessary in-memory processing |
| `store` | Persistent local storage and retention |
| `excerpt` | Excerpt display |
| `categorise` | Categorisation |
| `group` | Grouping of related items |
| `analyse` | Other analysis |
| `images` | Images |

A purpose is **effective** only when it is `confirmed`, **evidenced** by the existing engine (`rightEvidenced` in `src/sources/eligibility.mjs`: a basis and either granted written permission or archived terms), and not withdrawn or expired on the explicit as-of date. `pending`, `not-permitted`, `absent`, confirmed-without-evidence, withdrawn and expired all leave the dependent feature unavailable. No user attestation grants anything (an `userAttested` field is a schema error).

A **feature** needs a set of effective purposes, and each feature is assessed separately, so a source can take part in a narrower use without every purpose being confirmed:

| Feature | Needs |
|---|---|
| read headlines and links | read-display |
| automatic refresh | read-display, fetch |
| keep on this computer | read-display, store |
| show excerpts | read-display, excerpt |
| categorise | read-display, transient, categorise |
| group | read-display, transient, group |
| other analysis | read-display, transient, analyse |
| show images | read-display, images |

A basic reading-only profile (read-display, fetch) enables nothing else.

## 2. Configuration (product-aware, fails closed)

`validatePersonalConfig` is strict: product must be `personal`, kind `personal-permissions`, version 1, no unknown field, a `fictional` flag, unique ids, known purposes and statuses, real dates, a basis and clause for anything `confirmed`. Missing, malformed, inconsistent or wrong-product configuration throws `PermissionRefused`; there is no default policy. Every function takes an explicit `asOf` date and refuses without one, so Personal cannot inherit Public defaults by leaving an argument out. Personal configuration is read only through a Personal context from inside the initialised home (`loadPersonalPermissions`); the fictional pack is refused there, and the Public intake refuses the pack's path (it is not in the explicit input allow-list).

**Scope and limits (per source `scope`).** Approved feed URLs, link hosts, minimum refresh interval, `maxRetentionDays`, `maxExcerptChars`, `analysisText` (`headline` unless the evidence names the summary), attribution and other conditions. A confirmed `store` purpose with no retention limit is **not effective** (`retention-limit-required`): the 14-day project default applies only where `defaultRetentionPermitted` records that the evidence allows it, and never exceeds a shorter source limit. A confirmed `excerpt` without `maxExcerptChars` is not effective, and excerpts are clipped to the limit. Headline-only analysis never receives the summary. V1 fetches no images, so the image feature is unavailable even where the purpose is recorded. Ordinary reading is recorded directly on `read-display` and `fetch`: the in-memory parsing needed to show a feed's items is part of those two permissions and needs no separate `transient` permission; `transient` is required only for the optional categorise, group and analyse features.

**Evidence structure.** Every confirmed permission carries a basis, a clause and a real `reviewedAt` date that is not in the future on the as-of date. A live source's evidence must be an archived terms record (hash, https address, retrieval date) or a granted written permission with its reference. The fictional pack declares `fictional: true` evidence, which can never back a live configuration or a source not itself marked fictional. A live configuration names the home it belongs to (`homeId`) and loads only into that home. The schema accepts real reviewed Public references (`evidenceRef`, `reviewedAt`); none are added.

**Public evidence reuse.** A Personal source may carry an explicit assessment per reused purpose (`reusePublicEvidence: [{purpose, publicRecord, basis, clause, scope, conditions, scopeResolved, reviewedAt, reviewedBy}]`) and be given the matching Public record (read only). The record must be the one named in `sharedWithPublic`; the assessment must be complete, dated and not in the future, and its scope resolved; and the corresponding Public right (headline→read-display, fetch→fetch, excerpt→excerpt, analyse→categorise/analyse, group→group, images→images) must itself be confirmed, evidenced, not held, withdrawn or expired. A Personal prohibition is final. `store` and `transient` are never inherited. Nothing flows the other way: no Personal permission is written to, or read by, the Public register.

## 3. Retention and withdrawal (`src/personal/retention.mjs`)

| Artefact | Needs |
|---|---|
| in-memory processing | read-display (plus transient for categorise, group, analyse) |
| stored headline, link, search-index terms | read-display + store |
| stored excerpt | + excerpt |
| fingerprint / group, category, analysis | + store + transient + the producing purpose |
| cached snapshot, news-state file | read-display + store, per item |
| bookmark: URL and the person's note and tags | nothing: they are the person's own |
| bookmark: publisher wording | read-display + store |

- `guardPersist` is the one gate every persistent writer calls; a transient-only source cannot reach a snapshot, search index or news-state file (test P2-11). The real writers arrive with P3 and must call it.
- Mixed-source derived data (groups): a group may be formed only where every contributing source permits grouping; when one contributing permission is withdrawn, that source's members are dropped and the group is recomputed, or dissolved below two members.
- Bookmarks take their source from the item's own provenance; a caller-supplied source that disagrees, or a URL outside the source's declared hosts, is refused.
- `sweep` re-assesses everything held on a date and removes what is no longer allowed: items, excerpts, derived data, index entries, snapshot and news-state references, and bookmark wording. Withdrawal and expiry both go through it. Withdrawing one purpose removes only what depends on it (P2-14).
- `deleteSource` removes a source's data on request; bookmarks keep the person's own URL and notes unless they ask otherwise.

## 4. Starter pack (fictional)

Eight sources, each one case: basic reading only; reading plus local retention; excerpt display; categorisation permitted with grouping prohibited; permitted grouping; withdrawn and expired permissions; a source shared with a (fictional) Public record where Public allows headline and fetch only and Personal adds local retention; a prohibited source. All titles start "Sample:", all addresses are on reserved `.example` names, and tests scan for real publisher names.

## 5. Readiness report

`scripts/personal-readiness.mjs --starter-pack` prints a report separate from the Public one: assessed for basic reading, eligible for automated retrieval, storage, excerpts, categorisation, grouping, other analysis and images, pending, prohibited, withdrawn or expired purposes, coverage gaps, and operational activity (reported as "not verified": no feed is ever requested). The Public five-independent-publisher gate does not apply. Fictional sources are listed separately and never counted as real ready publishers (generated output: `P2-READINESS-FICTIONAL.md`).

## 6. What is and is not enforced

The retention model is **in memory**. Removing a reference from it is not evidence that any HTML file, search index, cached page or browser copy has been deleted; P3 does the file-level deletion and index regeneration and tests it on disk.

Enforced and tested: the purpose and feature rules, fail-closed loading, reuse limits, retention and withdrawal sweeps on the in-memory model, the readiness figures, the Public files unchanged. Not yet integrated (P3): the real collection, snapshot and index writers, the Personal reader UI and the on-disk news-state file calling these functions; until then the retention model is a specification with tests, not a runtime. Withdrawal here is a date on a permission in the person's own configuration; the person (or a later tool) records it, and nothing in P2 learns of a publisher's withdrawal by itself.
