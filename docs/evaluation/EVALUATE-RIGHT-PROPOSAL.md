# Proposal: an `evaluate` right in the source register

Prepared 30 November 2026. **A proposal only. Nothing in the register, its schema, its validator or any script is changed by this pull request.** It is separate from the evaluation-set documentation (PR #15) so that approving the design of the evaluation set does not approve a schema change, and the reverse.

Dream approved the `evaluate` permission **in principle**. This document specifies what it would be, what evidence it would need, and how it fails closed, so the approval can be made on the detail.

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
  "purpose": "grouping-evaluation"
}
```

| Field | Rule |
| --- | --- |
| `status` | Only `confirmed` counts. `pending`, `not-permitted` and **absent** are all "not permitted". The readiness report keeps the four states distinct (confirmed, pending, not-permitted, absent) and never merges them |
| `basis` | `open-licence`: the archived licence text itself grants this use (see "Open licences" below). `written-permission`: a granted, referenced permission whose scope names `evaluate`. `none` is invalid with `confirmed` |
| `clause` | Required with `confirmed`; the words relied on, not a summary |
| `scope` | `headline` must be `true` to store headlines. `summary` is `false` unless the clause covers feed summaries. Article bodies, images and embeds are never in scope and are not a field |
| `retentionDays` | Required with `confirmed`; integer, 1 to 365. Each stored item carries its end date; nothing is kept past it |
| `purpose` | Fixed to `grouping-evaluation`. Any other value is invalid |

## Evidence requirements

`confirmed` is accepted by the validator only when all of these hold:

1. **A recorded basis with evidence that names `evaluate`:**
   - `written-permission`: `evidence.writtenPermission.status` is `granted`, has a reference id, **and** a new field `covers` that includes `"evaluate"`. A permission that covers display, grouping or fetching does **not** satisfy `evaluate`.
   - `open-licence`: `evidence.termsArchive.status` is `archived` with its hash, **and** `licence.id` is on a short **allow-list** of licences that grant any lawful use including internal copying (proposed: `OGL-UK-3.0`, `CC0-1.0`, `CC-BY-4.0`, `CC-BY-3.0`, `CC-BY-SA-4.0`). The list is part of the validator, so extending it is a reviewed code change. Licences with a non-commercial or no-derivatives term (`CC-BY-NC-*`, `CC-BY-ND-*`) are **not** on it: they need written permission, because whether internal evaluation is within their terms is a legal reading this project should not make for itself.
2. **The prerequisite rights are themselves confirmed and evidenced:** `fetch`, `analyse` and `group`. A source cannot be evaluation-eligible while its grouping right is pending.
3. **The review is current.** `nextReviewAt` is in the future. After that date the right counts as not permitted in the readiness report and in the store's pre-write check, until a review updates it.
4. **The archived terms still match.** If a later check finds the archived page's `textSha256` has changed, the right is treated as unconfirmed until reviewed.

## Fail-closed behaviour

| Situation | Behaviour |
| --- | --- |
| No `evaluate` entry | Not permitted. No item from this source may enter an evaluation set |
| `pending` or `not-permitted` | Not permitted |
| `confirmed` but any evidence rule above fails | The **validator rejects the register** (it does not warn), so such a state cannot be committed |
| `confirmed` but `nextReviewAt` has passed, or the terms hash changed | Treated as not permitted by readiness and by the store check; the register itself is not edited by anything automatic |
| `scope.summary` false | Summary text is dropped before storage; only the headline is kept |
| Permission withdrawn, refused, expired or terms change | Status becomes `not-permitted`; text is deleted from the evaluation store at the next run and within 7 days of Dream becoming aware; labels (ours) may remain without text |
| Any unknown field under `evaluate` | Rejected, as everywhere else in the register |
| An item arrives from a source whose right is missing at write time | **Refused**, and the refusal is logged. Nothing is stored "to be cleaned later", not even a hash |
| Retention date reached | The item's text is deleted. Nothing is retained past its end date |

Each stored item records a **rights snapshot**: register version, the evidence reference, the clause id and the retention end date, so any item can be audited and deleted without guesswork (`DATASET-POLICY.md`).

## Where each source stands if this is approved as written

Nothing changes on day one. Every source has no `evaluate` entry, so none is permitted, and the readiness report already shows `evaluate: absent` for all of them. A source acquires the right only by a reviewed register change that carries its evidence. For example, GOV.UK and ONS rest on the Open Government Licence, which is on the allow-list, so their `evaluate` could be recorded from the archived licence text. Sources with a Creative Commons licence carrying NC or ND terms (such as Liberty Investigates) would need written permission. Neither is proposed here.

## What implementing it would involve (not done)

- `src/sources/register.mjs`: an optional `evaluate` entry in the `rights` schema, a validator rule for each evidence requirement above, the `covers` field on `evidence.writtenPermission`, and the licence allow-list.
- `src/sources/readiness.mjs`: treat `evaluate` by the same rules (the report already reports it as absent and requires all four prerequisites for the evaluation purpose).
- A pre-write check in the future evaluation store, so no item enters it without a current, evidenced right.
- Tests: absent, pending and not-permitted all refuse; confirmed with each missing piece of evidence is rejected; NC and ND licences refuse; a permission covering only display refuses; an expired review refuses; a changed terms hash refuses; summaries are dropped unless in scope; an unknown field is rejected; existing sources still validate unchanged.
- Documentation: the permission request template already lists evaluation as a separate ask.

## Risks and open questions for Dream

1. **The licence allow-list.** It is deliberately short. A longer list would be convenient and is a legal judgement; each addition should be a reviewed change.
2. **Retention maximum.** 365 days is a proposal. A shorter limit is safer; a longer one makes the dataset more useful.
3. **Summaries.** Defaulting to headline-only keeps the right smaller. Summaries are useful to the grouper and are a stronger ask of a publisher.
4. **Open licences and "internal use".** The allow-list assumes these licences permit internal copying for any purpose. That is how they read, and it is not legal advice.
5. **Not retroactive.** Items collected before the right exists cannot be added. No real item has been collected.

## Approval gates

Dream decides: whether to adopt the right as specified; the licence allow-list; the retention maximum; whether summaries may ever be in scope. The implementation is a separate pull request after that decision, and is not authorised by this one.
