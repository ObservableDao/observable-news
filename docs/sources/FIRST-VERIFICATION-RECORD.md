# First verification run: record and retirement (1 December 2026)

**What happened.** Dream ran the approved first verification (approval `verify-2026-12-01-first-run`, plan hash `3b798a60a4d1522cb3920e42e35b94e54e31c33ecd043683748edea4b5c303ab`) **manually on their own Windows computer** on 1 December 2026, at the approval commit `63d4711c`, with Node v24.13.1. Claude did not run it, and it did not run in CI or in the sandbox. The result file `verify-verify-2026-12-01-first-run.json` was supplied by Dream with the SHA-256 `ed0cbca3…6af396`; the checksum was verified before use and matches.

**Validation** (`src/sources/verify-record.mjs`, tests `R-V1` to `R-V5`): the plan hash is unchanged and recomputes offline to the same value at the approval commit and on `main` (23 requests); approval id, window, request count (23), ids and order of the 6 feeds, 10 pages and 7 robots origins all match; no gate refusals; closed shape (no unexpected field, no URL, no long text). The file holds metadata only: status codes, counts, newest-item day, hashes and comparison states. It contains no title, link, summary or page text, and is preserved byte for byte in `docs/sources/verification-records/` with a provenance sidecar.

**What the validator is, and is not.** It checks the supplied file against the approved plan and the recorded provenance: plan hash, approval id and window, request count, ids and order, closed shape, no gate refusals. It does **not** independently authenticate the HTTP responses. Nothing in this repository can show that the servers answered as the file says; the file is Dream's own manual run, trusted as such, and the SHA-256 shows only that the preserved bytes are the bytes supplied.

**Currency of the evidence (distinct from the approval).** The approval was **consumed** by the run and is retired. That is a separate matter from how long the operational evidence stays current. Checked on 1 December 2026, the result counts as recently verified under the 7-day, inclusive whole-UTC-day rule through **8 December 2026**, and is historical from **9 December 2026**. Retiring the approval does not extend or shorten that, and no replacement approval is authorised: nothing is re-verified while the launch is blocked.

**Outcome (as recorded, nothing inferred):**

| Feed | Result | Newest item | Items |
|---|---|---|---|
| Global Voices | active | 2026-12-01 | 15 |
| Mongabay | active | 2026-12-01 | 32 |
| Liberty Investigates | **stale** (verified stale, not unverifiable; every item dated, newest 2020-01-21, 2,506 days) | 2020-01-21 | 4 |
| GOV.UK | active | 2026-12-01 | 20 |
| ONS | active | 2026-12-01 | 10 |
| NASA | active | 2026-12-01 | 10 |

Requests: 23 made, 0 refused, 0 network-gate refusals. All 6 feeds and all 10 terms and licence pages answered 200. Staleness of the Liberty feed does not show that the publisher stopped publishing.

**Terms pages (hash-only; not licence evidence).** Text unchanged (markup changed): Mongabay, Liberty Investigates, GOV.UK content reuse, ONS. Text changed: Global Voices, NASA (see `TERMS-REVIEW-2026-12-01.md`; a changed hash is not proof that the licensing changed, and an unchanged hash is not renewed permission). Four pages have no compatible archived baseline (the archived copy came from a different URL): National Archives OGL v3, MOD copyright licensing information, MOD News and Editorial Licence, GOV.UK terms and conditions. Their results show reachability only. The National Archives OGL page, previously inaccessible, answered 200.

**Retirement.** `config/verification-approval.json` now has `approval: null` and lists the approval under `retired` with its result checksum. Its id can never be approved again (`loadApproval` refuses it, test `R-V5`), and nothing can run. A further run needs a new approval with a new id bound to the plan hash it covers. No replacement approval is issued.

**What this does not do.** It changes no right, evidence record or permission and does not touch `config/sources.json`. Proposed operational records and the revised readiness report are in a separate pull request for review, not merged automatically.
