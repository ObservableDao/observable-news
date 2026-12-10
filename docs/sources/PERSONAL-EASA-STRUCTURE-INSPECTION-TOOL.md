# EASA structure-only inspection tool (Personal), 9 December 2026

**Status: the tool exists; nothing is approved and it has never run against EASA.** The approval file `config/personal-easa-inspection-approval.json` holds `null`, no operator identifier is active, and nothing in the repository (no npm script, no workflow) starts it. Every test uses fictional local responses. The reviewed plan and its hash are in `PERSONAL-EASA-STRUCTURE-INSPECTION-PLAN.md` (pull request 47).

Code: `src/personal/inspect/easa-structure.mjs`; command: `scripts/inspect-easa-structure-personal.mjs --home <Personal home>` (plans by default; `--run` only with everything below; a fictional preview home is refused); tests: `test/personal-easa-inspection.test.mjs` (E1 to E10).

**Review finding, reproduced and corrected (9 December, 21:43 review).** At the first reviewed head (`9381301`), single use was enforced only by creating the result file exclusively inside the chosen output folder. Offline, with one approval and two different new, empty folders, the tool ran twice: three requests each, six in all. It now spends the approval in the home's ledger before the first request. The plan is unchanged and keeps its hash `e23713ebe25de57b0daa2c6d6ea478d23c023a6175baa768a7a4fefab171a91c`.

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
| Single use | **corrected after review:** the approval is spent in the Personal home's single-use approval ledger (`state/approvals.json`, the same ledger and lock as run approvals, `consumeNamedApproval`) **before the first request**, whatever output folder is used; a second run with the same approval and any other folder is refused before any request (E8, E9). The result file is still created exclusively in a new, empty folder outside the repository (E6) |
| Operator identification | per-source policy (pull request 58): EASA is reviewed as `product-only`, fixed in the tool outside the hashed plan, so requests carry `ObservablePersonal/<version>` only; the home's identifier record must be active (it is not), so the tool cannot run (E2, E3, E4) |
| Home binding | **added 10 December:** an approval names the Personal home it is for (`homeId`); the command refuses it in any other home before any request, so one approval cannot be spent once per home (E3, E11). The plan and its hash are unchanged |
| Existing restrictions | the home's own fetch state for `https://www.easa.europa.eu`: a suspension or review, or a back-off still running, refuses the inspection before its first request and stops it before any later one (E12). The inspection never clears or shortens a restriction |
| Rechecks | immediately before every request, after the spacing wait: the approval's validity window, the identifier (a withdrawn record stops the run) and the origin's restrictions (E10, E12; confirmed again 10 December) |
| Stop conditions | robots disallow (by `*` or by the product token), robots redirect, server error or any non-200, over-size, timeout, DTD, malformed, unsafe destination, host other than `www.easa.europa.eu` (E5) |

**A finding about the reused inspector.** The Public inspector (`src/sources/feed-structure.mjs`) matches candidate carriers by full element name, so a namespaced carrier such as `dc:creator` appears in its path list but is summarised as absent. The Personal tool recomputes the summary from the same per-entry paths by local name. The Public tool is not changed here; its one GOV.UK record was an Atom feed, whose carriers (`author`, `category`) carry no prefix.

The absence of a restriction field in a feed is not evidence that the articles are unrestricted; the result says so.
