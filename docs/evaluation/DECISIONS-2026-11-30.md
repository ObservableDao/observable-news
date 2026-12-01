# Evaluation decisions (Dream, 30 November 2026)

Recorded 1 December 2026 after review of PR #15 and the evaluation protocol documents. These are **decisions and approvals in principle only. Nothing is implemented, and no real evaluation data exists.**

## Approved

- **Deletion deadline.** Material affected by a withdrawal or an expiry is physically deleted **within seven days at most** of the project becoming aware of it, or sooner where any other requirement is earlier. This covers backups, derived datasets and affected benchmark versions as set out in `EVALUATE-RIGHT-PROPOSAL.md`.
- **Use stops immediately.** From the moment of awareness the affected material is not used. **Seven days is not a grace period for use**; it is the outer limit for deletion.
- **Review fields, in principle.** A `confirmed` evaluate right carries an explicit evidence reference, a review date and a next-review date, handles expiry (a lapsed review means "not permitted" until renewed), and **never upgrades automatically**: a changed or unchanged terms hash cannot confirm or renew a permission, only a person's recorded review can.
- **Already approved, unchanged:** scoring is offline; **one acceptance attempt per sealed dataset**; tuning on development data only.

## Undecided (waiting for the fictional pilot)

- Who labels, and how many labellers.
- Dataset sizes.

## Deferred and not authorised

- **Evaluate schema implementation** is deferred. The `evaluate` right proposal is approved as a design direction only; nothing is added to the register schema.
- No real evaluation data or material is collected.
- No new evaluation infrastructure.
- No tuning on the second development group (group 2).
- No use of group 3.

## Consistency note

A material change to an archived terms page (`textSha256`) already makes an `open-licence` evaluate right ineligible until reviewed (proposal rule 5). That is a one-way safeguard: it can lapse a permission and can never grant or renew one, which matches the "no automatic upgrades" decision above and the feed-verification tool's rule that a hash-only check changes no permission.
