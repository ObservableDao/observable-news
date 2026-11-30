# Dataset versioning and rights policy

How the evaluation sets are identified, what may be stored in them, and how
rights are tracked and withdrawn. Applies to the development-labelled set and the
sealed set. Design only; nothing here is implemented.

## What may be stored

Content is limited to what the source register permits **for evaluation**. Today
the register has no evaluation permission for any source (see "Evaluation permission"),
so **no real text may be stored yet**.

| Field | Stored? | Condition |
| --- | --- | --- |
| Source id, owner group | Yes | Always |
| Report URL | Yes | Always (a link, not content) |
| Published time | Yes | Always |
| Event label, family, tags, confidence, guide version | Yes | The labels are ours |
| Headline text | Only with permission | Source has a confirmed `group` right **and** a confirmed evaluation permission whose clause covers retention for this purpose |
| Feed summary | Only with permission | Additionally the source's grouping scope covers summaries and the evaluation clause covers storing them |
| Article body, images, embeds | **Never** | Not needed; not permitted anywhere |
| Anything from a source without both permissions | **Never** | The item is excluded, not stored as a hash or a stub |

A hash of a headline is not a safe substitute: it cannot be scored by a text
grouper, and it still records content from an unpermitted source.

## Evaluation permission (separate proposal)

An `evaluate` permission is approved **in principle** and is a right of its own. It is distinct from fetch, analyse, group, headline display, excerpts, summarisation, AI training and dataset redistribution: it is not implied by any of them, and it implies none of them. In particular it does not allow a stored item to be used to train a model or to be shared outside the evaluation store.

The schema, the evidence it requires, and the fail-closed behaviour are set out in a **separate proposal**, `EVALUATE-RIGHT-PROPOSAL.md`, in its own pull request. This documentation does not implement it. Until it is approved and implemented, **no source has an evaluation permission, and no real text may be stored.**

## Rights per item

Every stored item carries a rights snapshot: the register version, the clause
ids that permitted it, the evidence hash, and the permitted retention end date.
That makes any item auditable and deletable without guesswork.

## Withdrawal and lapse

- A source's permission is withdrawn, expires, or its terms change: **use stops immediately** (the item is not read, scored or written from that moment). Its text is then physically deleted promptly, and no later than 7 days after Dream is aware or the right expires (the 7 days is a proposal for Dream to confirm). Labels (which are ours) may remain, with the text gone, as record only.
- Deletion covers the evaluation store, **backups** of it (including any copy on Dream's computer, a synced folder or removable media), and **derived datasets** (any file built from the text, in tokenised, cached, sampled or joined form). What was deleted, and when, is recorded without recording the text.
- No sealed acceptance material may be used for tuning (`ACCESS-ISOLATION.md`; `EVALUATE-RIGHT-PROPOSAL.md`, "Frozen-candidate testing and tuning").
- Dataset versions that included the item (**affected benchmark versions**) are reissued without it and the earlier version is marked withdrawn in the ledger with its text deleted. The item is excluded from future versions. Recorded scores stay on record with a note that they included a source whose permission was later withdrawn.
- A source asks to be removed: done, no questions, same timing.
- No item is retained past its retention end date.

## Storage and access

- Text lives only in the evaluation store, never in the public repository, never in logs, workflow summaries or pull-request text, and never in `state.json` for the live site.
- Anything public about a set is limited to counts, the commitments below and aggregate scores. No headline, URL or per-item result is published.
- Where the sealed store sits, and who can read it, is in ACCESS-ISOLATION.md. The preferred design keeps it on Dream's own computer with no additional connected repository.

## Versioning

- Dataset ids: `dev-N.M.P` and `sealed-N.M.P`.
- **Major** changes when the labelling guide changes the meaning of past labels or the set is rebuilt on new sources or days. **Minor** adds items. **Patch** corrects a label (with the adjudication logged).
- Each version has a manifest: item count, event count, owners, sections, guide version, labelling dates, and the rights snapshot summary. Sealed manifests contain no item ids.
- **Commitment:** when a sealed version is created, its SHA-256 (of the sorted item ids plus the label file) is published as an entry in a public, append-only `docs/evaluation/ledger.json`, with counts only. That lets anyone later check the set was not changed after the fact without revealing it.
- **Scoring budget (per sealed set, not per grouper).** The ledger entry for each sealed version records, before the set exists, how many acceptance scorings it allows. The proposed default is **one**. Every scoring draws on that budget whatever the grouper is called. A grouper is identified by the hash of its whole grouping code and frozen parameters, so renaming or renumbering it neither creates a new grouper nor a new budget. A failed grouper may not be adjusted and rescored on the same sealed version; the next attempt needs a fresh one. If more than one scoring is wanted, the number is fixed in advance and the acceptance bounds are computed at confidence 1 - 0.05/k. See ACCESS-ISOLATION.md, "Preventing adaptive tuning".
- **Score ledger:** each scoring, including refusals and aborted runs, appends `{grouper tree hash and public commit, dataset version, date, totals, budget used}`. Re-scoring is refused by the scorer once the budget is used.
- **Burning:** once any case-level information from a sealed version is revealed or discussed, that version becomes development data and is marked so in the ledger. A new sealed version is needed for the next acceptance score.

## Review

Dream approves, in writing: each source's inclusion (with its evaluation
evidence), each dataset version's creation, and each scoring run. The
grouper's author approves none of these.
