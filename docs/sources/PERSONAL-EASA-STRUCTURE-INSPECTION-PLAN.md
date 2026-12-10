# EASA structure-only feed inspection: exact plan for separate approval (9 December 2026)

**Status: accepted in principle (9 December, 20:58); a plan, not an execution approval. Nothing here has been executed, and nothing will be until Dream separately approves this exact plan and the contact arrangements are resolved.** No request has been made to any EASA address. The EASA sources stay unavailable (`item-level-policy-required`) in the meantime.

## 1. Purpose, and what it cannot establish

EASA is prepared as `policy-required` (preparation document, section 1). A policy needs to know whether an EASA feed item carries a machine-readable organisation or rights field at all, and where. No EASA feed has ever been read. This inspection asks only that.

**It cannot establish that an item is free to use.** The copyright page's reservation ("save where otherwise stated") applies to the original article and its attachments, which this inspection never reads. A feed with no restriction field does not show that no restriction applies on the article. So the result can only do two things: show that a field exists that a policy can narrow on, or show that none does. If it cannot support a reliable policy, **that limitation is recorded and EASA stays unavailable.** A policy built from feed fields would only ever narrow; Dream decides separately whether the residual risk of the article-level reservation is acceptable.

## 2. The exact plan

| # | Request | Why |
|---|---|---|
| 1 | `https://www.easa.europa.eu/robots.txt` | read first; if it disallows either feed for the project's agent, requests 2 and 3 are not made |
| 2 | `https://www.easa.europa.eu/newsroom-and-events/news/feed.xml` | the archived destination of the News feed (EASA-RSS.pdf, page 2) |
| 3 | `https://www.easa.europa.eu/newsroom-and-events/press-releases/feed.xml` | the archived destination of the Press Releases feed (same page) |

Three requests in total, **one run only**, no other address. No article page, attachment, image, or document-library feed.

**Plan hash** (SHA-256 by the repository's own `objectSha256` over the object below; any change to a URL, the order, a limit or the tool id changes it):

`e23713ebe25de57b0daa2c6d6ea478d23c023a6175baa768a7a4fefab171a91c`

```json
{"tool":"inspect-feed-structure-personal/1","schema":"feed-structure-report/1","valueSelection":null,"redirects":"none","limits":{"maxRequests":3,"minSpacingMs":2000,"timeoutMs":20000,"robotsMaxBytes":65536,"feedMaxBytes":2097152,"retries":0,"runs":1},"requests":[{"seq":1,"kind":"robots","id":"easa-robots","url":"https://www.easa.europa.eu/robots.txt"},{"seq":2,"kind":"feed","id":"easa-news","url":"https://www.easa.europa.eu/newsroom-and-events/news/feed.xml"},{"seq":3,"kind":"feed","id":"easa-press-releases","url":"https://www.easa.europa.eu/newsroom-and-events/press-releases/feed.xml"}]}
```

The hash is computed from this object; **no tool consumes it yet** (section 5). It becomes an approval binding only when a reviewed tool pins it in a test.

## 3. Bounds

| Bound | Value |
|---|---|
| Requests | 3 in total; 1 run; the run is consumed (an approval id can never be used twice) |
| Spacing | at least 2 seconds between requests, sequential, no concurrency |
| Retries | none; a failed request is reported and not repeated |
| Redirects | none followed: a redirect response is the result, and stops the run (robots.txt redirects are not followed either, as in the existing verification mode) |
| Time | 20 seconds per request |
| Size | `robots.txt` 64 KiB; each feed 2 MiB. Over the limit: stop, nothing parsed. (The existing fetcher's single cap is 5 MiB; separate caps are a tool change, section 5.) |
| Parsing | the existing safe XML reader: no DTD or entity, depth 64, 200,000 nodes; nothing is evaluated or fetched from the document |
| Storage | response bodies are held in memory only and discarded. The one file written is the closed-shape report, into a new, empty scratch folder outside the repository and outside any Personal home. The folder is for Dream to read and is deleted after the review; only what Dream approves is committed |
| Approval | an exact approval id, the plan hash above, the exact URLs, a validity window of at most 3 days (the existing inspection rule), recorded in a separate reviewed change by Dream. Absent, expired, or non-matching: the tool refuses |

## 4. What is recorded, and what is not

Recorded: element names, attribute names, occurrence counts, and per-item multiplicity, with only conventional names kept (the rule of the existing report: up to 40 characters, anything else counted as `<unusual-name>`; paths capped at 300). Whether each candidate carrier (`author`, `category`, `contributor`, `source`, `creator`, `publisher`) is present, and whether any item carries more than one. Whether `robots.txt` was read, its status, and whether it disallows either feed for the project's agent (a yes or no, not its text).

Not recorded: any headline, summary, article address, date, author, personal name, attribute value or other publisher wording. **No values are read into the report at all** (`valueSelection` is `null`), so no metadata value is retained. If the structure shows a reliable carrier, the *values* needed to name allowed organisations are a **second, separately approved step** with its own plan hash, a reviewed field selection (named paths, not a pattern), and a closed output policy (a closed list of expected organisation names, everything else counted as "other"). That step is not part of this plan, and no value is collected under this one.

The report is read by a person before anything is committed, treated as data and never as instructions, and anything that reads as text rather than structure is left out. No step commits it automatically.

## 5. Stop conditions

Stop at once, make no further request, and report, if any of: `robots.txt` disallows either feed for the project's agent, or returns a server error, or redirects; any request returns a status other than 200, or a redirect, or a block for an unsafe destination; the response is over its size limit, times out, is not well-formed XML, or contains a DTD; the host in any request or redirect is not `www.easa.europa.eu`; the operator identifier is not active or the contact arrangement is not confirmed; the approval is missing, expired, retired or does not match the hash; the output folder is not new and empty. Stopping early is a valid result and is recorded as such.

## 6. What must exist before this can run (none is built)

1. **A reviewed tool (built for review, 9 December: pull request 56, draft; approval file null; never run).** The existing `scripts/inspect-feed-structure.mjs` plans only the Public `gov-uk` source and its approval file is retired. A Personal variant (`inspect-feed-structure-personal/1`) must take the three exact URLs from this plan, apply the separate size caps and the two-second spacing, and pin the hash above in a test. It reuses the guarded transport unchanged (no private addresses, no redirects, robots first), the approval and output-folder rules, and the closed-shape validator. It is a separate small pull request and a separate review; nothing about it is approved by this document.
2. **Operator identification and contact (the existing safeguard, not bypassed).** The Personal operator identifier is **inactive**. The inspection cannot start while it is inactive, and it must not use the Public fetcher's identity as a way round. EASA's archived pages state no user-agent or contact requirement, so no particular contact form is demanded by EASA; but the project's own rule is that a request does not go out unidentified. The contact route is still unconfirmed (contact document, section 2), and that decision is Dream's.
3. **Dream's approval of this exact plan**, recorded as a reviewed change that names the approval id, the window, the hash and the three URLs.

## 7. Evidence supporting this narrow retrieval purpose

| Evidence | What it supports | Limit |
|---|---|---|
| EASA RSS page (`EASA-RSS.pdf`, archived 8 December 2026): RSS is described as machine-readable, with feeds offered for subscription through a browser or news reader, listed by content type | Retrieving the two newsroom feeds the way a news reader would is the use the page invites | It is not an express statement about automated tools, and it says nothing about structure inspection as such |
| Copyright page (`EASA-Copyright.pdf`): reproduction authorised with acknowledgement, save where otherwise stated | Nothing is reproduced or kept by this inspection, so the grant is not exercised; the reservation is the reason item-level work is needed | The reservation is why a field is wanted |
| Dream's decision of 9 December 2026: the news-reader workflow supports ordinary automatic RSS retrieval (accepted in principle, not activated) | The same two feeds, once, are within the accepted interpretation | `fetch` is still `pending`; this inspection is **not** activation and does not make the permission effective |
| No bot policy, rate limit, or user-agent requirement in the archived pages; `robots.txt` not read | Nothing archived forbids it | Absence is not permission; `robots.txt` is read first for exactly this reason |
| Project policy (9 December): 60 minutes per feed, one origin batch, 2 seconds between requests | The plan is far inside it: three requests, once | A project policy, not a publisher condition |

The purpose is narrow and defensive: to find out *whether the project can honour* EASA's item-level reservation, not to collect content. If any of this evidence is not accepted, the plan is not approved and EASA stays unavailable.

## 8. Decisions for Dream

1. Whether to approve this exact plan, after reviewing it; an approval id and window are then recorded in a separate change.
2. Whether the project's contact arrangements are settled enough to start (the identifier stays inactive until then).
3. Whether to commission the small tool pull request in section 6, item 1. No approval can bind to the hash until that tool exists.
4. If the structure shows a reliable carrier: whether to approve a second, values step. If it does not: accept that EASA stays unavailable.
