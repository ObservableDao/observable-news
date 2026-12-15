# Ordinary refreshes after V1 without a run plan each time (design note, 9 December 2026)

**Status: a future design note, retained by Dream (9 December, 21:43) as the intended next step after the initial controlled trial and V1 readiness review. Nothing here is implemented or authorised.** The single-use trial approval is not to become a permanent administrative requirement for every refresh. **Sequencing (Dream, 10 December 2026, 01:24): after the controlled RUSI trial is accepted, this is the immediate development priority, before completing every other Personal V1 source or feature,** subject to its own review. Ordinary use: open, Refresh, read, save, close, with no plan, hash or nonce for each ordinary refresh once standing approvals exist. No background collection. The single-use approved run (plan, hash, nonce, expiry) stays the mechanism for the first real-world trial (P5C, separately gated). No automatic background retrieval is authorised.

## The problem

Today a real request needs a run plan written by hand, its hash typed into an approval, and a nonce spent by one run. That is right for a first trial. For ordinary use after V1 acceptance, it would mean preparing a plan before every press of Refresh, which defeats the purpose of a personal reader.

## The idea: approve a source's standing terms once, then let Refresh use them

Replace "approve each run" with "approve each source's standing refresh terms", reviewed once, and let a person-initiated Refresh run within them.

| Element | What is approved once, per source | Checked at every Refresh, before any request |
|---|---|---|
| Endpoint | The exact feed address(es) and link hosts from the reviewed configuration | The request URL equals an approved address; no redirect followed |
| Permissions | The source's effective purposes, with their evidence and expiry | Permissions are still in force today; item policy (if any) current |
| Rate | The reviewed minimum interval (at least 60 minutes per feed, one batch per origin, 2 s spacing) | Not sooner than allowed; Retry-After honoured and never shortened |
| Identification | The identification the source needs (see `docs/sources/PERSONAL-LOW-MAINTENANCE-REQUIREMENT.md`) | The identifier meets that need |
| Validity | A standing approval with an expiry (for example 90 days) and a hash of the source's reviewed terms | In date, and the hash still matches the configuration; any change to the source's terms, address or permissions voids it |
| Cessation | A switch per source and a global stop | robots.txt read first each time; 401/403/410/451, a removed feed or a disallow stops that source until reviewed |

**Initiation stays with the person.** A refresh happens only when Dream presses Refresh (or opens the program, if Dream chooses that as "pressing Refresh"). Nothing runs in the background, on a timer, or when the program is closed. (15 December 2026: the "opens the program" choice is Refresh on open, off by default and turned on only by Dream at the command line; `PERSONAL-REFRESH-ON-OPEN.md`.)

**Audit.** Each refresh writes the same content-free run record as today: time, standing-approval hash, request count, per-source status, the identifier used. No wording.

**Fail closed.** Missing, expired or mismatched standing approval, an inactive identifier, a changed configuration, a withdrawn permission, an unreadable home: no request is made for that source, and the page says why.

**Withdrawal.** Unchanged: re-decided per request in the interface, swept from the store, generations retired.

## What changes in code, later

A standing-approval record (per source, hashed, expiring), replacing the per-run nonce for ordinary refreshes after V1; the run entry accepts either a single-use plan approval (trial) or a standing source approval (ordinary use). The transport, guards, policy floors and hand-over stay as they are. A separate pull request after P5C and V1 acceptance, and only with Dream's explicit approval.
