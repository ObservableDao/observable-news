# GOV.UK Atom structure inspection: record, finding and retirement (2 December 2026)

**What happened.** Dream ran the approved inspection (approval `inspect-govuk-atom-2026-12-02`, plan hash
`8b8a4757f0d33d2ca92f585436711c4ff5848aedb3eed8b0dd0f2201c517b22b`) **manually on their own Windows computer** on 2 December
2026, at merge commit `fc0c5773` (PR #34). Claude did not run it, and it did not run in CI or in the sandbox. The result file
`verify-inspect-govuk-atom-2026-12-02.json` was supplied with the SHA-256 `1f317545…7605`. Claude checked the checksum against
the one Dream stated and it matches. Dream also said the file had been independently checked elsewhere; Claude did not see that
check and does not rely on it.

**Validation** (`src/sources/inspection-record.mjs`, tests `R-I1` to `R-I5`): the plan hash is unchanged and recomputes offline
to the same value (two requests: `robots.txt`, then the Atom feed); approval id, window (2 to 4 December), tool, source
`gov-uk`, request count (2), HTTP 200 and outcome `inspected` all match; the report passes the tool's own closed-shape check
(names, paths and counts only); it is not truncated; no URL, text or value appears anywhere. Claude also read the whole file
before committing it, as the design requires: every name in it is an ordinary XML element or attribute name.

**What the validator is, and is not.** It checks the supplied file against the approved plan and the recorded provenance. It
does **not** independently authenticate the HTTP response. Nothing in this repository can show that the server answered as the
file says; the file is Dream's own manual run, trusted as such, and the SHA-256 shows only that the preserved bytes are the
bytes supplied. The file is preserved byte for byte in `docs/sources/inspection-records/` with a provenance sidecar.

## Finding (negative; scoped to the one response inspected)

In the single response inspected on 2 December 2026 (20 `entry` elements, report not truncated):

* every entry has exactly one each of five child elements: `id`, `link`, `summary`, `title`, `updated`, and nothing else;
* **none** of the six candidate organisation carriers (`author`, `category`, `contributor`, `source`, `creator`, `publisher`)
  appears inside any entry, and none appears more than once;
* there is **one feed-level `author` element** (with a `name` child) and **no entry-level `author`**.

So **this feed, in this sample, carries no dedicated item-level organisation metadata** that the current A4
organisation-resolution approach could use. The report records structure only, so it says nothing about what the feed-level
author element contains, and it is not a basis for anything.

**What this does not establish.** It does not show that GOV.UK holds no organisation data elsewhere, that other GOV.UK feeds
(for example organisation-filtered ones) lack it, that the same feed never carries it on another day or for other kinds of
content, or that the feed has no organisation field outside the six candidate names. It is one response on one day.

**What follows, and what does not.**

* The GOV.UK production profile stays **unresolved and excluded**. Nothing changes in `config/sources.json`, in any item
  policy profile or in any permission. No allowing GOV.UK profile is created.
* **No substitute is used:** not headline keywords, not URL naming conventions, not the feed-level author element, not
  inferred department names.
* Alternative official routes are assessed separately, by desk research only, in
  `GOVUK-ORGANISATION-METADATA-ROUTES.md`.

## Retirement

`config/inspection-approval.json` now has `approval: null` and lists the approval under `retired` with its result checksum.
Its id can never be approved again (`loadInspectionApproval` refuses it, test `R-I5`, and `F7`), and nothing can run. This
mirrors the retirement of the first verification approval. **No replacement approval is created**, and the inspection is not
repeated. A further inspection of anything would need a new approval with a new id bound to the plan hash it covers,
recorded by a separate reviewed change.
