# GOV.UK Atom metadata inspection (tool merged; not run; not approved)

Status, 1 December 2026 (this change): the tool is merged (PR #26, `6b42f4c3`) and **has not been run**. This change records **one approval**
(`config/inspection-approval.json`, id `inspect-govuk-atom-2026-12-02`, valid 2, 3 and 4 December 2026 UTC), bound to the plan hash
`8b8a4757f0d33d2ca92f585436711c4ff5848aedb3eed8b0dd0f2201c517b22b` and to exactly two URLs: `https://www.gov.uk/robots.txt` and
`https://www.gov.uk/search/news-and-communications.atom`. **The approval exists only if Dream merges this change.** Until then
`main` holds a `null` approval and the tool refuses to run. How to run it on Windows after approval:
`GOVUK-ATOM-INSPECTION-RUNBOOK-WINDOWS.md`.
This is separate from the 23-request verification plan, which is already consumed.

## Why

The GOV.UK item-level policy (A4) cannot confirm which organisation an item belongs to unless the feed says so in a
reliable, machine-readable field. The production GOV.UK profile is unresolved and excluded. This inspection asks one
question: **does the Atom feed carry an organisation field, where, and can an entry carry more than one?** It does not
need any value to answer that.

## What is requested (exactly two requests)

| # | Request | Why |
|---|---|---|
| 1 | `https://www.gov.uk/robots.txt` | robots.txt is read before any request to the host; redirects are not followed |
| 2 | `https://www.gov.uk/search/news-and-communications.atom` | the registered GOV.UK feed, once |

Plan hash (SHA-256 of the tool id, report schema, redirect policy and the two ordered requests):
`8b8a4757f0d33d2ca92f585436711c4ff5848aedb3eed8b0dd0f2201c517b22b`. A test pins it, so a changed URL, order or tool
changes the hash and the approval stops matching.

Existing safeguards are reused unchanged: the guarded network layer (no private addresses, no redirects followed), the
request gate that stops any URL not on the approved list, the project user agent, the robots.txt rules of the verification
mode, sequential requests, no conditional requests, no crawling. Only `gov-uk` can be planned; its fetch right must be
confirmed and evidenced, as for any tier-1 feed. This is a one-off read, not a schedule.

## What is recorded (and what is not)

Recorded, and nothing else: element names, attribute **names**, occurrence counts, per-entry multiplicity (entries having
the element, entries having more than one, the maximum in one entry), and whether each candidate organisation carrier
(`author`, `category`, `contributor`, `source`, `creator`, `publisher`) is present and whether any entry has more than
one of it.

Not recorded: any text node, any attribute value, titles, links, summaries, bodies, personal names, lengths, or samples.
There is **no heuristic** that treats short or frequently repeated text as an organisation, because no text is read into
the report. Element and attribute names come from an untrusted document, so only conventional XML names (up to 40
characters) are kept; anything else is counted under one label (`<unusual-name>`), and the number of recorded paths is
capped at 300 with a `truncated` flag. The report is then checked against a closed shape (only the permitted keys, only
names, paths and counts) before anything is written; a report that fails the check is not written, and the result says only
that it failed.

**Names are still untrusted text.** An XML element or attribute name comes from the publisher's document, so the person
or system who controls that document controls the names. A hostile or mistaken feed could, in principle, spell out a
sentence, a name, a link fragment or an instruction as a (valid-looking) element name. The tool therefore keeps only
conventional names of up to 40 characters, counts everything else under `<unusual-name>`, and caps the paths at 300. These
limits bound the risk; they do not remove it, because a short word is still a legal name. **The report must be read by a person
before it is committed**, treated as data and never as instructions, and anything that reads as text rather than structure is
left out of the commit. A report is not committed automatically by any step.

If the feed shows no reliable field, **the exclusion stays**. If a field is present, the inspection does not read it: it
only says where to look.

## If values would be needed

Not part of this proposal and not implemented (`VALUE_SELECTION` is `null`, and a test checks that the module never reads
node text or attribute values). A later step would first need, in a reviewed change: an explicit field selection (named
paths, not a pattern), a safe output policy (for example, a closed list of organisation names the register already holds,
with anything else recorded only as "other" and a count), tests with misleading short text, repeated headlines, links and
personal names, and a new approval bound to the new plan hash.

## Approval and running

* The tool plans by default and makes no request: `node scripts/inspect-feed-structure.mjs`.
* A run needs `--run`, a recorded approval (`config/inspection-approval.json`) bound to the plan hash, a window of at most
  3 days, and an output directory that passes the same dedicated-directory, no-symlink, exclusive-create checks as the
  verification tool (so one approval is one run). With the committed `null` approval the tool refuses.
* The approval is recorded by a separate reviewed change, by Dream, after reviewing the plan and this document.
* Started by hand only; not wired into any workflow; no schedule; no credential.

## Tests

`test/feed-structure.test.mjs` (F1 to F11): canary values, repeated headlines, links, a personal name and short
organisation-like text (`MOD`, `HMRC`) never reach the report or the written file; odd element names and a path flood are
contained; the output check rejects values; no value-selection path; the plan is two requests with a pinned hash;
`null` approval refuses; an approval is bound to the plan, the URLs and the dates; an approved run makes only the two
requests, writes one file and cannot be repeated; a non-200 answer or a broken body records nothing about content; not
wired into any workflow.

## Limits

* Element names are structure by definition, but a hostile feed could encode text as element names. The name shape check
  and the path cap bound this; a name that passes the shape check could still be a short word. Reviewing the report
  before anything is committed remains a human step.
* The inspection says nothing about permissions. A present field is not proof that its values are reliable, complete or
  stable; the register and A4 profiles decide, in a separate reviewed change.
