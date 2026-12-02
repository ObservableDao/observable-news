# GOV.UK organisation metadata: alternative official routes (desk research, 2 December 2026)

**Status: research and recommendation only.** Nothing here was probed. No GOV.UK endpoint was requested for this note (the
documentation pages and search snippets below are public pages read through the research tools, not requests made by the
project's collector), no integration is implemented, no approval is created, and no permission, profile or register entry
changes. GOV.UK stays **unresolved and excluded** (`GOVUK-ATOM-INSPECTION-RECORD.md`).

**Why this is needed.** The inspected Atom feed has no item-level organisation field (one response, one day). A4 cannot
confirm which organisation an item belongs to without one, and the replacements ruled out by instruction are headline
keywords, URL naming conventions, the feed-level author element and inferred department names.

## What the official pages say

| Route | What the official pages establish | What they do not establish |
|---|---|---|
| **Public Search API** (`/api/search.json`) | It is public. It filters by organisation (`filter_organisations`, `filter_any_organisations`, `filter_all_organisations`, and `reject_` forms), aggregates by organisation, takes `count` up to 1,500 per request with a 0-based `start`, orders by a field such as `public_timestamp`, and returns a chosen subset of fields (`fields`, drawn from `field_definitions.json`). The reuse page calls it **"an unsupported API, which means the API may change without notice"**. Invalid parameters return HTTP 422. | Whether organisation data (and which kind) can be returned through `fields`. The using-the-search-api page does not mention `primary_publishing_organisation` or expanded organisations. A search-engine snippet of a public result shows `organisation_content_ids` and `expanded_organisations` among its keys; that is not documentation and was not verified. No rate limit, terms of use or restriction on automated use is stated on that page. |
| **Public Content API** (`/api/content/<path>`) | One request per page path, returning the content item "that is returned from the content store". The frontend schema lists `links.organisations` (an array in the example) and `links.primary_publishing_organisation`, described as "the organisation that published the page", empty for other publishing applications and corresponding to the first Whitehall lead organisation. `links.lead_organisations` is deprecated, and "all organisations specified here should also be part of the organisations array". The getting-started page shows caching for an hour in its example and refers to a rate limit. | The number, period, response and headers of any rate limit; any terms of use or key requirement. The link-expansion page does not say whether expanded links appear in public responses and does not mention `primary_publishing_organisation`; the schema page shows the frontend schema, but **the internal schema does not by itself prove what the public API returns for a given item**. |
| **Organisation-filtered Atom feeds** | The news and communications finder exists as a public search page with an Atom feed. The only evidence found for an organisation-filtered form (`...news-and-communications.atom?organisations[]=<slug>`) is a **third-party** feed directory, not a GOV.UK page. | That GOV.UK documents or supports it, how it treats items shared between organisations, or that the filter means responsibility rather than association. |
| **Organisations API** (`/api/organisations`) | A read-only list of organisations and single organisations by slug (organisation metadata, not articles). | Anything about which organisation an article belongs to. It could only help to build a closed list of organisation identifiers. |

**Terms and automated retrieval.** The GOV.UK "Reuse GOV.UK content" page says content can be scraped if `robots.txt` is
respected, that excessive requests lead to rate limiting until the request rate falls, and that content is under the Open
Government Licence v3.0 "except where otherwise stated". It states no numerical limit for either API. The terms pages
(OGL v3, GOV.UK terms and conditions) are the subject of the separate four-page reading notes and are not interpreted here.
**Not checked:** whether `robots.txt` permits the `/api/` paths (the inspection's `robots.txt` request covered the feed path
only, and its content is not in the record).

## The central limitation: association is not responsibility

In all three article-level routes an organisation filter or field reports **association**: the item is linked to that
organisation (a lead or supporting one). Jointly published items carry several organisations, and an organisation filter
returns an item for each organisation attached. Only `primary_publishing_organisation` is documented as a single publishing
organisation, and only in the Content API schema, and it is empty for content published by other applications. So:

* No route shows **exclusive responsibility**, and association must never be read as publishing responsibility. An item with
  several associated organisations is not automatically and permanently prohibited: A4 must resolve **every** applicable
  organisation, and the item may be used only where each one is covered by an allowing profile, under the **narrowest
  applicable rights** among them (the rule already used for grouped copies). If any organisation is unresolved, unrecognised
  or not covered, the item stays excluded.
* A reliable organisation field settles **which profile applies**. It does not grant anything: the rights themselves (OGL v3
  "except where otherwise stated", third-party material, non-OGL items) remain a separate, evidenced decision.

## Approaches compared

| | Request volume | Fit | Main limitation |
|---|---|---|---|
| **A. Search API, one batched call per collection cycle**, listing recent news items with their organisation fields | 1 request per cycle (up to 1,500 items) | Best: batch, explicit multi-organisation arrays, explicit counts | Officially unsupported and may change without notice; field names and meaning must be verified; robots rules for `/api/` unchecked |
| **B. Organisation-filtered Atom feeds**, one per allowed organisation | N requests per cycle, N = organisations admitted | Same feed type and parser as today; the organisation is stated by the query | Not documented by GOV.UK in what was read; each feed is a new register entry needing its own evidence; association not exclusivity; items shared between organisations arrive several times |
| **C. Content API, one request per new article** (`links.primary_publishing_organisation`, `links.organisations`) | About one request per new item (a third-party directory puts the feed at roughly 22 items a day; not verified) | The only route whose schema names a single publishing organisation | Per-article requests (batching preferred); rate limit undocumented; public output unverified |
| **D. Keep the exclusion** | 0 | Nothing GOV.UK is collected, nothing assumed | GOV.UK stays out of the briefing |

The request counts above are rough orders of magnitude, **not** a finding that any route fits a free tier or an acceptable
request budget. That depends on actual scheduling (cycle frequency, retries, backfill) and workload assumptions (items per
cycle, request size, the undocumented rate limit), none of which has been established or measured. No suitability judgement is
made here.

## Recommendation

1. **Do not implement or enable anything now.** GOV.UK stays excluded; **D is the current position.** Further endpoint
   inspection and any implementation are deferred to M2B. No new request, integration or approval is authorised.
2. **Retained as the preferred future research candidate: A (the public Search API)**, because it is the one batched route,
   with **C (the Content API) as a potential cross-check**, not a production design. The Search API's **unsupported status**
   and its **unverified metadata semantics** remain material limitations; neither route is established by documentation alone.
3. **Before any design** (in M2B), one separately approved, structure-only verification would be needed, written and reviewed the
   same way as the Atom inspection (named request list, plan-hash-bound approval, one run, closed report shape, no values):
   whether the batched response carries organisation fields and under what names; whether any item has more than one
   organisation; whether `primary_publishing_organisation` is present; whether `robots.txt` permits the path. That request
   is **not** made or proposed for approval here.
4. **If a value policy is later needed** (organisation identifiers are values), it would follow the closed-list rule already
   written in `GOVUK-ATOM-INSPECTION.md`: identifiers on a reviewed list are recorded, anything else only as "other" and a count.
5. **Fail closed.** Any adopted route must exclude an item whose organisation field is missing, unrecognised, multiple or
   changed in shape, and must not fall back to keywords, URL patterns, the feed-level author or inferred department names.
6. **If the verification shows no reliable field, or the route's support status is judged too weak for a production
   dependency, retain the exclusion.** That is an acceptable outcome; GOV.UK is not required for the launch gates.

## Sources

* Using the Search API (docs.publishing.service.gov.uk/repos/search-api/using-the-search-api.html) and Faceted search (…/search-api/public-api/faceted-search)
* Reuse GOV.UK content (www.gov.uk/help/reuse-govuk-content; the same text appears at www.gov.uk/api)
* Publication frontend schema (docs.publishing.service.gov.uk/content-schemas/publication.html) and Publishing API link expansion (…/repos/publishing-api/link-expansion.html)
* GOV.UK Content API getting started (content-api.publishing.service.gov.uk/getting-started.html) and reference
* GOV.UK Search manual (docs.publishing.service.gov.uk/manual/govuk-search.html) and Organisations API (…/manual/organisations-api.html)
* Third-party only, and marked as such above: feeder.co directory listing of an organisation-filtered Atom URL and of the feed's posting frequency
