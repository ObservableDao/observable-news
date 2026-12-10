# Observable Personal is a low-maintenance individual reader (requirement recorded 9 December 2026)

**Dream's requirement (9 December 2026, 20:58).** Observable Personal is self-contained, private and low-maintenance. Dream does not intend to routinely monitor GitHub Issues, publisher communications, administrative dashboards or a dedicated mailbox. The intended use is: open Observable, refresh permitted sources, read, save stories, close it, with no separate administrative workflow. Where a publisher requires administration Dream is unwilling to undertake, that source stays unavailable. No contact route is represented as monitored when it is not.

This note sorts each requirement Observable currently applies into three kinds, so that genuine publisher conditions and real safeguards stay intact and only project-imposed administration is reconsidered. **It changes no code and activates nothing**; the one code consequence (section 4) is a proposal for a separate reviewed change.

## 1. Three kinds of requirement

| Kind | Meaning | Treatment for Personal |
|---|---|---|
| **Express publisher condition** | Stated in the publisher's archived terms | Kept, always. If Observable cannot meet it without administration Dream will not do, the source stays unavailable |
| **Safeguard** | Protects the person, the publisher or the network regardless of who asks: permission enforcement, withdrawal, cessation, robots.txt, rate limits, Retry-After, the network guard, HTTPS only, no retention beyond permission, fail-closed | Kept, always. Most are automatic and need no attention |
| **Project-imposed administration** | A rule Observable chose, usually modelled on a public service: a monitored contact route, a dedicated mailbox, a published operator page with a monitoring promise, routine checking of channels | Reviewed for proportion. Kept for Observable Public; for Personal, applied only where a publisher's condition calls for it |

## 2. Individual reader versus Observable Public

| | Observable Personal (one person's reader) | Observable Public (a published service) |
|---|---|---|
| Who sees the content | Only Dream, on Dream's computer | Anyone |
| Requests | A few feeds, when Dream presses Refresh, at most hourly per feed | Scheduled collection across many sources |
| What publishers are owed | Their stated conditions; honest identification of the software; prompt cessation when a stop is signalled | The same, plus the obligations of publishing: a monitored contact address, correction and removal deadlines, outreach records |
| Contact | An available route stated honestly ("available, not routinely monitored") is proportionate **unless** a publisher's terms require more | A **monitored** contact address remains a launch gate (unchanged) |
| Administration | None routinely. Changes happen when Dream decides | Ongoing (unchanged, future) |

## 3. Cessation without monitoring

A cessation condition (RUSI) is a condition to **stop when asked**. It does not, on its text, require a monitored mailbox. Some of the signals a publisher can send are acted on without anyone watching a channel; **these automatic signals do not satisfy every possible removal request** (a request made only by email, letter or a message elsewhere is not detected automatically):

* robots.txt checked before every run; a disallow for the product or for all agents stops the source (**automatic today**, in the shared fetcher's verification mode);
* an HTTP 401, 403, 410 or 451 answer on the feed, or a removed feed: today the source is reported as failing and tried again at the next refresh. **Implemented in draft #58:** 401, 403 and 451 suspend the source and put its origin under review; 410 suspends the source; the suspension persists, is shown, and is cleared only on a recorded reviewed basis;
* a change of the publisher's terms is acted on when Dream reads it; the source's switch turns it off and clears what is held at once;
* the Issues page stays available, recorded as **available but not routinely monitored**, so a request sent there is seen when Dream next looks, not promptly.

The residual limitation is stated plainly: a publisher that asks only by writing to the Issues page, or by any channel other than its own server's answers, may wait until Dream next looks; detection of such a request is not guaranteed. A known request is acted on immediately. For hourly, private headline-and-link reading this is Dream's decision to accept or not, per source.

## 4. The one code consequence (approved 9 December; draft #58)

Before #58, the Personal operator identifier (`src/personal/app/operator-id.mjs`) was active only if a record stated `routeExists`, `routeMonitored` and `meetsArchivedRequirements` all true. With the Issues page recorded honestly as not routinely monitored, **no real run of any source could start** under that rule, which was project-imposed, not a publisher's.

Approved on 9 December 2026 (21:43) and implemented in draft pull request 58 (the identifier stays inactive): the identifier record states the route and whether it is monitored, truthfully; each source declares the identification it needs (`product-only`, `contact-url`, or `monitored-contact`), from its own evidence; a run refuses any source whose need is not met. Under that model:

| Source | Need, from its evidence | Met by "available, not monitored"? |
|---|---|---|
| RUSI | Stop on request; nothing about identification | Yes, with the automatic cessation signals above, if Dream accepts the residual risk |
| EASA | Nothing stated | Yes (project baseline: identified software with a contact URL) |
| BBC | Nothing stated for individual reading | Yes |
| ONS | An identifying user agent with a means of contact (layer A reading; not archived) | Unknown until archived; stays pending |

The user agent would stay `ObservablePersonal/<version> (+<project fetcher page>)`, and that page would say who runs it, what it is for, that requests to stop are honoured, and that the Issues page is not routinely monitored. No personal name, email or address; no mailbox, account, domain or infrastructure.

## 5. Source preference

Prefer sources whose terms support ordinary personal RSS reading without ongoing obligations: RUSI (narrow reading), BBC (pass-through reading, once an HTTPS address is evidenced), EASA (after the structure inspection, if a policy is possible). ONS stays pending its identification text. A source whose terms require monitored administration stays unavailable.
