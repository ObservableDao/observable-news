# Proposal: inspecting which GOV.UK Atom field names an item's organisation

Status, 1 December 2026: **a proposal for Dream's decision. Not approved, not built, not run.** It is **not** part of the approved
23-request verification plan (hash `3b798a60…`) and must not be added to it. Doing so would change that plan's hash and void its approval.

## The question

The production item policy (`config/item-policy.json`) leaves GOV.UK's organisation field **unresolved**, so every GOV.UK item is excluded.
To write evidenced profiles, a person must first know **whether the real feed carries the publishing organisation per item, and in which
element**. Today that is unverified.

## What would be inspected, and nothing more

One read of the feed already registered for GOV.UK (`https://www.gov.uk/search/news-and-communications.atom`), by the same read-only tool
and safeguards as the verification run: robots.txt first, an identified user agent, no redirects followed, a size cap, one request, no
retry, no credentials, output only to a dedicated directory.

**Recorded** (structure and a small closed vocabulary, never article content):

1. The set of element and attribute **names** used in feed entries (for example `author/name`, `category@term`), with how many entries carry each.
2. For any field that looks like it names an organisation (a short value repeated across entries), its **distinct values with counts**
   (for example "Ministry of Defence: 12"). Organisation names are publisher metadata, not article content. A field with many distinct
   values (more than 40, or values longer than 80 characters) is recorded as "free text" with **no values kept**.
3. Whether any entry carries more than one organisation (joint publications), as a count.

**Not recorded, not logged, not printed, not kept:** headlines, article links, summaries, content, entry ids, dates, or any other
entry text. The tool would discard each entry after counting. Tests would plant canary text in fictional entries and assert it never
reaches the result file or any log.

## What it would NOT do

It would not change the register, any right, or the item policy. It would not archive terms, or grant or imply permission. A person
reads the result and, if a field is found, writes an **evidenced** profile through a reviewed pull request. If no field is found, GOV.UK
remains fully excluded (the fail-closed outcome).

## Approval mechanics (the same discipline as the first run)

- A new, separate plan with its own exact request list (robots.txt, one feed read) and its own SHA-256 plan hash.
- A bound approval record: exact URLs, hash, validity window of at most 7 days, a single run id.
- Built only after Dream approves the proposal; run only after a further approval of the exact plan; results presented separately.
- It reuses the approved feed URL but is a **different purpose** (structure inspection), which is why it needs its own approval.

## Alternatives, for the decision

| Option | What it gives | Cost |
| --- | --- | --- |
| **A. This inspection** (recommended) | Answers the question with one request and no content kept | Tool change, tests, one more approval cycle |
| **B. Per-organisation GOV.UK feeds** (one feed per department) | The organisation is known from the feed itself, with no item field needed | Each becomes its own register entry needing its own evidence and permission; many more requests; does not by itself resolve MOD's licence question |
| **C. Do nothing** | GOV.UK stays fully excluded; the section figures in `A4-ITEM-PERMISSIONS.md` stand | None, but GOV.UK contributes nothing |

Even under A or B, MOD items stay excluded until the evidence the decision record requires exists (a written statement from MOD's
Crown copyright administrator, or a per-item licence statement). The inspection only shows which items belong to which department.
