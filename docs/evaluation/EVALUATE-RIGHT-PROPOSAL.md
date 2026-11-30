# Proposal: an `evaluate` right in the source register

Prepared 30 November 2026. **A proposal only. Nothing in the register, its schema, its validator or any script is changed by this pull request.** It is separate from the evaluation-set documentation (PR #15) so that approving the design of the evaluation set does not approve a schema change, and the reverse.

Dream approved the `evaluate` permission **in principle** on 30 November 2026, with the parameters below. This document records them and specifies what the right would be, what evidence it would need, and how it fails closed. **It does not implement the schema and does not grant `evaluate` to any source.** Every source stays "absent", which means not permitted.

## Approved parameters (Dream, 30 November 2026)

1. An absent or unconfirmed `evaluate` right means **not permitted**.
2. `fetch`, `analyse` and `group` are evidenced prerequisites.
3. **Headlines only by default.** Feed summaries only where the permission's scope explicitly establishes them. Article bodies, images and embeds are excluded and have no field.
4. No AI training. No redistribution of the dataset.
5. Retention at most **365 days**; shorter is preferred and should be chosen wherever the work allows.
6. **Expiry or withdrawal stops use immediately.** Physical deletion follows promptly under a documented policy that covers backups, derived datasets and affected benchmark versions.
7. Initial licence allow-list for evidence review: OGL UK 3.0, CC0 1.0, CC BY 3.0, CC BY 4.0, CC BY-SA 4.0. **An allow-listed licence does not by itself grant `evaluate`.** Each source and each material scope needs review, licence evidence and compliance. Third-party exclusions in the licence are respected. Licences with an NC or ND term need additional written permission.

## What the right is

Permission to **keep a private, time-limited copy of a source's headline text (and, only where stated, its feed summary) for the sole purpose of measuring the accuracy of automated story grouping**, and to read that copy for that purpose.

It is a right of its own. It is **not implied by**, and **does not imply**, any of these:

| Other right or use | Relationship |
| --- | --- |
| `fetch` | Needed, but does not confer `evaluate` |
| `analyse` and `group` | Needed (the grouper under test reads the text), but do not confer `evaluate` |
| `headline`, `excerpt` (public display) | Unrelated. Evaluation text is never shown publicly |
| Summarisation | Not covered. The register has no summarisation right today and `evaluate` does not create one |
| AI or model training | **Never covered.** Stored items are not used to train, tune or fine-tune any model |
| Redistribution of the dataset | **Never covered.** Items are not shared, published or handed to anyone outside the evaluation store |
| Retention beyond the stated period | Never covered |

## Proposed schema

An optional entry under `rights`, with the same outer shape as the others plus fields that make the scope explicit. It is **optional** so that no existing source needs editing: **absent means not permitted.**

```json
"evaluate": {
  "status": "pending | confirmed | not-permitted",
  "basis": "none | open-licence | written-permission",
  "clause": "the words that grant it (max 400 characters)",
  "scope": { "headline": true, "summary": false },
  "retentionDays": 365,
  "purpose": "grouping-evaluation",
  "review": {
    "reviewedAt": "YYYY-MM-DD",
    "nextReviewAt": "YYYY-MM-DD",
    "materialScope": "which published material this covers, e.g. headlines in the news feed",
    "thirdPartyExclusionsChecked": true,
    "complianceNote": "how the licence conditions (attribution, notices, share-alike) are met for this use"
  }
}
```

| Field | Rule |
| --- | --- |
| `status` | Only `confirmed` counts. `pending`, `not-permitted` and **absent** are all "not permitted". The readiness report keeps the four states distinct (confirmed, pending, not-permitted, absent) and never merges them |
| `basis` | `open-licence`: the archived licence text supports this use **and** a recorded review confirms it for this source and scope (see "Licence-supported review" below). The licence alone never suffices. `written-permission`: a granted, referenced permission whose scope names `evaluate`. `none` is invalid with `confirmed` |
| `clause` | Required with `confirmed`; the words relied on, not a summary |
| `scope` | `headline` must be `true` to store headlines. `summary` is `false` unless the clause **explicitly** names feed summaries (or the equivalent description text); a clause that covers "content" generally, or only headlines, does not establish it. Article bodies, images and embeds are never in scope and are not a field |
| `review` | Required with `confirmed`. A record of the human review the licence or permission was checked in: material scope, third-party exclusions checked, how conditions are met, and when the next review is due |
| `retentionDays` | Required with `confirmed`; integer, 1 to 365. Shorter is preferred: the value should be the shortest period the work needs, not the cap. Each stored item carries its end date; nothing is kept past it |
| `purpose` | Fixed to `grouping-evaluation`. Any other value is invalid |

## Evidence requirements

`confirmed` is accepted by the validator only when all of these hold:

1. **A recorded basis with evidence that names `evaluate`:**
   - `written-permission`: `evidence.writtenPermission.status` is `granted`, has a reference id, **and** a new field `covers` that includes `"evaluate"`. A permission that covers display, grouping or fetching does **not** satisfy `evaluate`.
   - `open-licence`: `evidence.termsArchive.status` is `archived` with its hash, **and** `licence.id` is on the **initial allow-list** (`OGL-UK-3.0`, `CC0-1.0`, `CC-BY-3.0`, `CC-BY-4.0`, `CC-BY-SA-4.0`), **and** the `review` record above is complete for this source and material scope. The allow-list only says which licences are worth reviewing; being on it grants nothing. It is part of the validator, so extending it is a reviewed code change. Licences with a non-commercial or no-derivatives term (`CC-BY-NC-*`, `CC-BY-ND-*`) are not on it and need **additional written permission** naming `evaluate`; whether internal evaluation falls within those terms is a legal reading this project should not make for itself.
2. **The prerequisite rights are themselves confirmed and evidenced:** `fetch`, `analyse` and `group`. A source cannot be evaluation-eligible while its grouping right is pending.
3. **The review is current.** `nextReviewAt` is in the future. After that date the right counts as not permitted in the readiness report and in the store's pre-write check, until a review updates it. (This is a temporal condition, not a structural one: see "Invalid entries and expired rights".)
4. **Third-party exclusions are respected.** The licences carve out third-party material (OGL excludes third-party rights, personal data and logos; Creative Commons licences cover only what the licensor can license). The `review` record states what was checked, and an item-level restriction or marked third-party content removes that item from the set.
5. **The archived terms still match.** If a later check finds the archived page's `textSha256` has changed, the right is treated as expired (ineligible) until reviewed.

## Fail-closed behaviour

| Situation | Behaviour |
| --- | --- |
| No `evaluate` entry | Not permitted. No item from this source may enter an evaluation set |
| `pending` or `not-permitted` | Not permitted |
| `confirmed` but a **structural** evidence rule fails (missing basis, evidence, `covers`, `review`, clause, out-of-range retention, off-list licence, prerequisite right unconfirmed) | The **validator rejects the register** (it does not warn), so such an entry cannot be committed |
| `confirmed`, structurally valid, but **expired** (`nextReviewAt` has passed, a permission end date has passed, or the terms hash changed) | **Not an invalid register.** The entry is valid and its record is kept; the source is **ineligible** for evaluation. Readiness reports it as `expired`, the store's pre-write check refuses it, and use stops immediately. Nothing edits the register automatically |
| `scope.summary` false | Summary text is dropped before storage; only the headline is kept |
| Permission withdrawn or refused | Status becomes `not-permitted`. **Use stops immediately**: the store refuses reads and writes for the source from that point. Physical deletion follows promptly under the documented deletion policy (below). Labels (ours) may remain without text |
| Permission expires, or terms change | Use stops immediately (ineligible, as above). The same deletion policy applies once the right is not renewed |
| Any unknown field under `evaluate` | Rejected, as everywhere else in the register |
| An item arrives from a source whose right is missing at write time | **Refused**, and the refusal is logged. Nothing is stored "to be cleaned later", not even a hash |
| Retention date reached | The item's text is deleted. Nothing is retained past its end date |

Each stored item records a **rights snapshot**: register version, the evidence reference, the clause id and the retention end date, so any item can be audited and deleted without guesswork (`DATASET-POLICY.md`).

## Invalid entries and expired rights

Two different things, handled differently so neither is confused with the other:

| | Structurally invalid `confirmed` entry | Valid but expired right |
| --- | --- | --- |
| Meaning | The record could never have been a lawful confirmation: evidence missing, wrong shape, prerequisites not confirmed, off-list licence, bad retention | The record was valid and its time or terms have run out: review overdue, permission end date passed, archived terms changed |
| Consequence | The validator **rejects the register**; it cannot be committed or merged | The register still validates. The source is **ineligible** from the moment of expiry |
| Reporting | A validation error | Readiness `expired`, distinct from `pending`, `not-permitted` and `absent` |
| Stored text | Never stored (nothing could have been permitted) | Use stops at once; deleted under the deletion policy |
| Repair | Fix the record in a reviewed change | Re-review and update the record, or let it lapse to `not-permitted` |

## Deletion policy (to be written into `DATASET-POLICY.md`)

On withdrawal, refusal, expiry or lapse, **use stops immediately**, and physical deletion then happens promptly and is documented. The policy covers:

- the evaluation store itself;
- **backups** of it, including any copy on Dream's computer, a synced folder or removable media;
- **derived datasets**: any file built from the text (tokenised, hashed-with-text, joined, sampled or cached forms), so a derived copy cannot outlive its source;
- **affected benchmark versions**: dataset versions that included an item are reissued without it; the earlier version is marked withdrawn in the ledger and its text deleted; recorded scores stay on record with a note, as in `DATASET-POLICY.md`.

The proposed deletion deadline is **7 days after Dream becomes aware** (or after the right expires), with use stopped at once. The deadline, the list above, and the record of what was deleted and when are the documented policy. The 7-day figure is a proposal for Dream to confirm; this pull request updates the policy text but implements no deletion tooling.

## Frozen-candidate testing and tuning

Acceptance scoring is **testing of a frozen candidate**. It is not tuning, and the two must never share data.

- A **frozen candidate** is a grouper identified by the hash of its whole code tree and parameters, recorded in the ledger **before** it is scored. It cannot change afterwards.
- **Tuning** is any change to code, parameters, thresholds, features, or the choice among candidates that is informed by sealed material. **No sealed acceptance material may be used for tuning.** That includes items, labels, per-case results, per-stratum figures, aggregate scores, error counts, and anything discussed from a sealed run.
- Tuning uses **development data only**. A sealed version scored once is spent (`ACCESS-ISOLATION.md`, "Preventing adaptive tuning").
- **Selecting among several candidates by their sealed scores is tuning.** If several candidates are to be compared on a sealed set, their number is fixed in advance and the multiplicity correction applies; otherwise the choice is made on development data before scoring.
- A candidate that fails on a sealed version is not adjusted and rescored on it; the next attempt needs a fresh sealed version.

## Licence-supported review

A licence on the allow-list is a reason to look closely, not a grant. For each source and each material scope (for example "headlines in the news feed") a reviewer records, in the `review` field: the archived licence text and its hash; whether the licensed material is the material to be stored; third-party and personal-data exclusions; how attribution and any share-alike or notice condition is met for a private evaluation copy; and the next review date. If any of that cannot be recorded, the right stays `pending` and the source is not eligible.

## How scope, source-level rights and item-level restrictions combine

Evaluation eligibility is the **narrowest** of every layer:

1. **Source-level `evaluate` right** (this proposal): `fetch`, `analyse` and `group` confirmed and evidenced, `evaluate` confirmed and current. Without it, nothing from the source is stored.
2. **Material scope**: headlines by default. A feed summary is stored only if `scope.summary` is true **and** the clause explicitly establishes it, and only where the source's own grouping scope also covers summaries (`DATASET-POLICY.md`). Headline-only scope never implies summaries.
3. **Item-level restrictions** (future per-item permissions, M2A step A4): an item restriction can only **narrow**. It can exclude an item or a field from the set; it can never broaden a source-level scope. An item with unknown permission fails closed and is excluded.
4. **Retention**: the shorter of the source's `retentionDays` and any item-level end date.

If any layer says no, the item is not stored. If a layer is unknown, it says no.

## Where each source stands if this is approved as written

Nothing changes on day one. Every source has no `evaluate` entry, so none is permitted, and the readiness report already shows `evaluate: absent` for all of them. A source acquires the right only by a reviewed register change that carries its evidence. For example, GOV.UK and ONS rest on the Open Government Licence, which is on the allow-list, so a review could be started for them; it would still need the source and material-scope review, the third-party exclusion check and a compliance note, and GOV.UK's "except where otherwise stated" caveat would have to be resolved first. Sources with a Creative Commons licence carrying NC or ND terms (such as Liberty Investigates) would need written permission. Neither is proposed here.

## What implementing it would involve (not done)

- `src/sources/register.mjs`: an optional `evaluate` entry in the `rights` schema, a validator rule for each evidence requirement above, the `covers` field on `evidence.writtenPermission`, and the licence allow-list.
- `src/sources/readiness.mjs`: treat `evaluate` by the same rules, add the distinct `expired` state (the report already reports it as absent and requires all four prerequisites for the evaluation purpose).
- A pre-write check in the future evaluation store, so no item enters it without a current, evidenced right.
- Tests: absent, pending and not-permitted all refuse; confirmed with each missing piece of evidence is rejected; NC and ND licences refuse; a permission covering only display refuses; an expired review refuses; a changed terms hash refuses; summaries are dropped unless in scope; an unknown field is rejected; existing sources still validate unchanged.
- Documentation: the permission request template already lists evaluation as a separate ask.

## Risks and open questions for Dream

1. **The licence allow-list.** Adopted as the initial evidence-review policy. It is deliberately short, and each addition is a reviewed change.
2. **Retention.** The cap is 365 days (decided). Each source's `retentionDays` should be the shortest period the work needs.
3. **Summaries.** Headline-only by default (decided). Summaries need an explicit clause.
4. **Open licences and "internal use".** The review, not the allow-list, decides this per source. It is not legal advice.
5. **Not retroactive.** Items collected before the right exists cannot be added. No real item has been collected.

## Approval gates

Decided (30 November 2026): the right in principle, the parameters above, the allow-list as initial policy, the 365-day cap, headline-only default. **Still for Dream:** the 7-day deletion deadline; the exact `review` fields; whether to authorise the implementation. The implementation is a separate pull request and is **not authorised by this one**; no source is granted `evaluate` by it.
