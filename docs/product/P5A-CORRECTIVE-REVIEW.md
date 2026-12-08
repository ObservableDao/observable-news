# P5A corrective review (pull request 50)

Scope: P5A only. No new runtime dependency, no real network request, nothing activated. Each item below was first written as a failing reproduction against the code as reviewed (commit 3bfffff), then corrected, and the reproduction was kept as the test of the correction. The numbers are test numbers in `test/p5a-offline.test.mjs`.

## Reproduction results against the reviewed code

| Item | Reproduction | Result before the correction |
|---|---|---|
| A1 | Permission withdrawn while the robots.txt request is in flight | A feed request was sent afterwards |
| A2 | Permission withdrawn during the global spacing wait | The feed was requested after the wait |
| A3 | Permission withdrawn between the robots.txt answer and the feed request, and a second source after a first | Every request after the first check ran unchecked |
| B1 | Conditional validators and a redirect to the other approved feed | The redirect was followed (two requests to it) and the validators were sent to the destination |
| B2 | Redirect counted after the fact, with a limit of zero | Not reproduced: exactly one feed request was sent. Kept as a test |
| C1 | Valid Retry-After of 30 days | The source was requested again after 8 days |
| C2 | Connection refused with no HTTP response, robots.txt already read | A second attempt was made at once |
| C3 | Timeout with no response, robots.txt already read | The source was contacted again straight after |
| D1 | A caller-supplied time given to the real entry | Accepted |
| E1 | Layout script changed after the kept stories were deleted | Served with the old wording (status 200) |
| E2 | One extra, unlisted file in the shell | Served (status 200) |
| E3 | Template changed after the kept stories were deleted | Pages were built from it and showed the old wording |
| F | Reading-only source, two runs with a restart between | The validator was kept; the second run sent `If-None-Match`, received 304 and showed nothing (fetched 0, transient 0) |
| G | Subscriptions page | 11 buttons sent a delete request on a single click |

Raw output: the A to D results and the E, F and G results were captured from the reviewed commit and are summarised here. C2 and C3 only reproduce once robots.txt is cached: the first request of a run sets the status that masked them, so the reproduction reads robots.txt first and then makes a second get.

## Corrections

**A. Permission at the network boundary.** Every actual request, robots.txt included, passes through one gate. Immediately before sending it, and after any spacing wait, the gate rechecks identifier activity, plan expiry, approval expiry, eligibility, subscription, automatic-refresh availability on the date of the request, the exact endpoint (the reviewed configuration must still name the plan's feed address, and the request must be that feed or its own origin's robots.txt) and the conditions (the plan's interval may not be below the configuration's minimum). A refusal sets a code (`identifier-inactive`, `plan-expired`, `approval-expired`, `permission-withdrawn`, `endpoint-no-longer-approved`, `conditions-changed`) and no request is sent. Outdated configuration or an expired approval never enables a further request.

**B. Redirects.** The plan must say `maxRedirects: 0` or it is refused. No redirect is followed. A 3xx answer stops the source and holds it for manual review; the destination is not requested and not recorded, and no validator is ever sent to it. `clearHold` lets a person release the hold after review. A 304 answer to a request that carried no conditions is treated as unexpected, not as a result.

**C. Retry-After.** The period is never shortened. A valid value beyond seven days sets a manual-review state for the origin (`retry-after-beyond-supported-bound`) rather than being cut to seven days. Malformed values use the plan's conservative back-off. A connection failure or timeout with no response starts the attempt interval, the same as an HTTP answer.

**D. Clock.** `runApprovedRefresh` takes only the plan and the approval, and refuses a time option. It uses the real clock. Simulated time exists only through `__executeWithTransportFactory`, which is for isolated offline tests. Approval and plan validity and permission are rechecked during the run (P5A-46).

**E. Persistent shell.** The shell is cut with a manifest (`shell.json`: name, size and SHA-256 of the template and every layout file). It is used only when the files on disk are exactly the manifest, of layout types only, within size bounds, free of a data block or long data attribute, and free of everything the program holds, now including each source's name and address. Anything else (changed, added, removed, unreadable, no manifest) invalidates the whole shell, which is removed; the pages then use the first-run layout and assets are not served. Assets are re-hashed at the moment they are served. The old path-based serving (`safeShellFile`) is gone. Because the manifest is checked, deleting the content first does not make a changed file acceptable (P5A-54 to 60).

**F. 304 and reading-only sources.** Validators are sent only for a source that keeps its stories and holds some, and are kept only after the body was read and stored. A reading-only source never has validators kept, so it is not left empty after a restart (P5A-49). Withdrawal, expiry of keeping, deletion of kept stories and a malformed answer all lead to an unconditional next request with no validator left behind (P5A-51, 52). A deletion made while a request is in flight is not undone by the transport saving an older copy of the state (P5A-53).

**G. Destructive deletion.** Each Delete control (per source, and all) opens a confirmation region (`aria-expanded`, `aria-controls`, `role="group"`, labelled by its heading, hidden until opened). It says that the kept copies cannot be recovered, that it does not unsubscribe and does not remove saved links, and that it does not stop a later refresh from fetching again if the rules allow. The confirm button is the only control carrying the request. Cancel and Escape close the region and return focus to the opener; opening moves focus to Cancel. Cancelling changes nothing (P5A-61, 62, and a browser scenario in `personal-interactions.test.mjs`, which runs in CI).

**H. Version.** `0.5.0` is accepted as the pre-release development version. The root `package.json` is the only place it is held (there is no root lockfile; the site has its own, with no version). It is the version the identifier carries. It does not mean that Personal V1 or real collection is ready (P5A-63).

## Not changed, noted for the reviewer

- The explanation wording "Selected each morning, the same for every reader" in the shared menu is a Public-site matter; see pull request 49.
- `server.mjs` dereferences `currentGeneration(ctx).id` in the build-failure message when there is no generation; this turns a build failure into an unhandled rejection. Outside P5A, left as is.
- The browser scenario for the confirmation, and any change to the Subscriptions page fingerprints, can only be shown by CI (the browsers are not available in the working environment).

## Decisions for the reviewer

1. Whether a held redirect should ever be releasable from the interface, or only by a person editing the home (today: `clearHold`, not exposed).
2. Whether the confirmation should require a second step for "delete all" beyond the explanation (today: one confirm button, labelled with the scope).
3. Merge approval for this pull request, once the CI evidence below is reported.
