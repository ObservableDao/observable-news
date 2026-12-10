# BBC News UK feed: proposed two-request HTTPS structure inspection (plan only, 10 December 2026)

**Status: a plan for separate review. Not approved, not implemented as a run, never executed. No BBC request has been made.** Dream asked (10 December, 01:24) for no further manual PDF captures, and noted that the BBC home page's HTML feed-discovery metadata may not appear in a printed PDF's link annotations; that route is not relied on. This plan replaces section 4.1 of `PERSONAL-BBC-PASS-THROUGH-PROPOSAL.md` as the proposed route.

## 1. What it is for, and what it is not

It would establish two facts: whether the HTTPS form of the archived UK-edition feed address answers as a feed, and the feed's **structure** (element and attribute names and counts). It does **not** create permission evidence: the permission basis stays the archived BBC guidance, and nothing about the result changes a permission, a readiness state or the HTTPS-only rule automatically. Any configuration change after it is a separate reviewed decision.

## 2. The exact plan

It reuses the corrected structure-inspection approach (pull request 56): the same tool shape, closed-shape report and safeguards, with a different fixed plan.

```json
{"tool":"inspect-feed-structure-personal/1","schema":"feed-structure-report/1","valueSelection":null,"redirects":"none","limits":{"maxRequests":2,"minSpacingMs":2000,"timeoutMs":20000,"robotsMaxBytes":65536,"feedMaxBytes":2097152,"retries":0,"runs":1},"requests":[{"seq":1,"kind":"robots","id":"bbc-feeds-robots","url":"https://feeds.bbci.co.uk/robots.txt"},{"seq":2,"kind":"feed","id":"bbc-news-uk","url":"https://feeds.bbci.co.uk/news/rss.xml?edition=uk"}]}
```

**Plan hash (objectSha256): `5bfddecc72b00cb3ba554bf91b2bbabb8ab25b430226bb5b389694fcfaa4e832`.**

* **Requests:** `robots.txt` of the feed origin `https://feeds.bbci.co.uk`, then one request to `https://feeds.bbci.co.uk/news/rss.xml?edition=uk`. Two at most, one run.
* **The HTTPS address is a proposal, not a substitution:** it is the archived HTTP address with the scheme changed. The inspection would show whether it answers; it is not recorded as the feed's address by anything automatic.
* **Safeguards, as for EASA:** no redirect followed (a redirect, including to HTTP, stops the run and is recorded as the result); no retry; 2 s between requests; 64 KiB and 2 MiB limits; 20 s per request; the guarded transport (public destinations only, certificate validation); the safe XML reader (no DTD or entity); product-only identification (`ObservablePersonal/<version>`); the home's existing suspension and back-off for that origin respected before each request; the approval's validity and the identifier rechecked before each request.
* **Approval:** one approval, bound to the Personal home (`homeId`) and this plan hash, spent in the home's single-use ledger before the first request, valid for at most three days, never reusable.
* **Stop conditions:** robots.txt disallowing the feed for the product or all agents; robots.txt or the feed answering anything but 200 (a refusal of 401, 403 or 451 is also recorded as a suspension of the origin, as in #58); a redirect; an over-limit, malformed or DTD-bearing response; a timeout; an unsafe destination; a host other than `feeds.bbci.co.uk`.
* **Output:** the closed-shape structure report only: element names, attribute names and counts, the HTTP status of each request, and the TLS outcome. **No value is kept**: no headline, description, link, image address, GUID, date, category or channel text.

## 3. Is structure-only output enough to tell embedded branding from ordinary images?

Partly, and the limit matters.

* **What it can show:** whether the channel carries an `image` element (in RSS, the channel-level image is the publisher's own image for the feed), and whether items carry their own images (for example `media:thumbnail` or `enclosure`), with how many items carry them. It can also show whether the channel carries text such as `title` and `copyright` elements, but not what they say.
* **What it cannot show:** what an image depicts (a logo or something else), whether the channel title reads "BBC News", or whether the BBC regards any of it as "branding" in the sense of its content-use guidance. Field names alone do not establish a publisher's branding requirements, and this report is not read as if they did.
* **Consequence:** if the report shows **no channel image**, the remaining embedded branding can only be text, which the lane shows unchanged without any remote request. If it shows a **channel image**, the question stays open and returns to Dream: show it (a deliberate exception to the no-remote-assets rule and the Content-Security-Policy for that one image), or keep BBC unavailable. Required branding is never silently omitted.

## 4. What it would take to run it (not started)

Generalising the inspection tool of #56 to accept one of a fixed set of reviewed plans, each pinned by hash (the EASA plan unchanged, this plan added), with the same tests; an approval file entry for this plan (null today); P5C or a separate explicit execution approval. The BBC presentation direction is unchanged: conventional private RSS reading of the UK edition, original wording and order, prominent "BBC News" attribution with a link, no remote images initially, markup never executed, no analytical processing and no persistent publisher wording.
