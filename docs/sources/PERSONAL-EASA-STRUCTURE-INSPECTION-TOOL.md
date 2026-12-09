# EASA structure-only inspection tool (Personal), 9 December 2026

**Status: the tool exists; nothing is approved and it has never run against EASA.** The approval file `config/personal-easa-inspection-approval.json` holds `null`, no operator identifier is active, and nothing in the repository (no npm script, no workflow) starts it. Every test uses fictional local responses. The reviewed plan and its hash are in `PERSONAL-EASA-STRUCTURE-INSPECTION-PLAN.md` (pull request 47).

Code: `src/personal/inspect/easa-structure.mjs`; command: `scripts/inspect-easa-structure-personal.mjs` (plans by default; `--run` only with everything below); tests: `test/personal-easa-inspection.test.mjs` (E1 to E7).

| Plan requirement | How the tool meets it |
|---|---|
| Exact plan, pinned | The plan object is fixed and frozen in the module; its `objectSha256` must equal `e23713ebe25de57b0daa2c6d6ea478d23c023a6175baa768a7a4fefab171a91c` before anything else (E1) |
| Three requests, one run | robots.txt, then the two archived feed destinations, in order, each once; a request limit of three |
| Spacing | at least 2,000 ms between requests (E4) |
| No retries, no redirects | a failed request stops the run; a 3xx is the result and stops it (E5) |
| Size and time | robots.txt 64 KiB, each feed 2 MiB, 20 s per request; over the limit stops with nothing parsed (E5) |
| Safe parsing | the existing safe XML reader (no DTD or entity, depth and node limits); a DTD or malformed XML stops the run (E5) |
| No values | the reviewed Public structure inspector (names and counts only), the reviewed closed-shape validator, and a result-level closed shape (E4) |
| Approval | exact id, this tool, the plan hash, the three addresses in order, a window of at most 3 days, not retired; refused before any request otherwise (E3) |
| Single use | the result file is created exclusively in a new, empty folder outside the repository; a used approval is retired by a reviewed change (E6) |
| Operator identification | the existing Personal identifier must be active; it is not, so the tool cannot run (E2, E3) |
| Stop conditions | robots disallow (by `*` or by the product token), robots redirect, server error or any non-200, over-size, timeout, DTD, malformed, unsafe destination, host other than `www.easa.europa.eu` (E5) |

**A finding about the reused inspector.** The Public inspector (`src/sources/feed-structure.mjs`) matches candidate carriers by full element name, so a namespaced carrier such as `dc:creator` appears in its path list but is summarised as absent. The Personal tool recomputes the summary from the same per-entry paths by local name. The Public tool is not changed here; its one GOV.UK record was an Atom feed, whose carriers (`author`, `category`) carry no prefix.

The absence of a restriction field in a feed is not evidence that the articles are unrestricted; the result says so.
