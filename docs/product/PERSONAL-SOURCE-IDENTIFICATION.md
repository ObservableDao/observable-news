# Personal: per-source operator identification and automatic cessation (9 December 2026)

Approved by Dream on 9 December 2026 (21:43) to replace the blanket monitored-contact rule for Observable Personal. Observable Public is unchanged: its monitored contact address and launch requirements stay as they are. **The identifier stays inactive: no activation record exists, so no real request can be made.** Nothing is collected or requested.

## Identification

Each source's reviewed configuration states `scope.identification = { requirement, basis, reviewedAt }` (`src/personal/identification.mjs`, validated in `src/personal/config.mjs`):

| Requirement | Identifier sent | Needs in the activation record |
|---|---|---|
| `product-only` | `ObservablePersonal/<version>` | an activation date and a truthful statement of whether a contact route is monitored |
| `contact-url` | `ObservablePersonal/<version> (+<contact URL>)` | as above, plus a contact URL (HTTPS, public host, no query) |
| `monitored-contact` | as `contact-url` | as above, and `contactRouteMonitored: true` |
| `unresolved` or absent | none: the source is not requested | |

* The requirement comes only from the reviewed configuration: never from publisher content, never from a runtime option.
* A run identifies itself one way: every source in a plan must share one requirement, or the plan is refused before any request.
* Before every request, the identifier is decided again from the current record and configuration; a change stops the run.
* A product-only source is sent the product identifier only, even when a contact URL is recorded (no contact URL is required merely to satisfy the implementation).
* The activation record states the route truthfully. The GitHub Issues page is available but not routinely monitored, so a `monitored-contact` source stays unavailable.

Proposed source decisions (to be recorded in the real configuration, not activated): RUSI product-only, subject to its express cessation-on-request condition; EASA product-only; BBC product-only; ONS unresolved.

## Automatic cessation

| Signal | Effect |
|---|---|
| robots.txt disallows the feed (for the product or all agents) | that request is not made (shared fetcher, unchanged) |
| HTTP 401, 403 or 451 | the source is **suspended** and its **origin** put under review: no reviewed feed at that origin is requested again |
| HTTP 410 | the source is **suspended** |
| HTTP 429 or 503, Retry-After | back-off as before (not a suspension) |
| a redirect | the source is held for review (as before) |

A suspension is kept in the home (`state/fetch-state.json`), survives restarts, is shown on the Sources page ("Suspended since ..."), removes from Reading now anything the source gave earlier, and is never cleared by a refresh. Only `clearHold` clears it, with a stated reviewed basis and a review date, and the clearance is recorded. Nothing in the application calls it.

## The residual limitation

Automatic cessation covers only what the publisher's own server says. It cannot detect an objection sent separately (an email, a letter, a message on another channel), and the Issues page is not routinely monitored. A known cessation request is acted on immediately (the source's switch, or removal from the configuration), but detection of a separately communicated request is not guaranteed. This is recorded, not hidden, and it is why a source whose terms require a monitored route is left unavailable.

## Tests

`test/p5a-offline.test.mjs` P5A-2 (rewritten), P5A-93 to P5A-97, plus the existing transport, hold and identifier tests updated for the new record.
