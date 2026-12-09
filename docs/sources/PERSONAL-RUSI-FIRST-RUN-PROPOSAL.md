# RUSI first collection: final proposed real configuration and single-use run plan (9 December 2026)

**Status: proposed and inactive. Nothing is activated or executed.** RUSI remains the preferred independent first collection (Dream, 9 December, 21:43). The configuration and plan are in `proposed-inactive/personal-rusi-real-configuration.json` (a kind the loader refuses). P5C needs its own explicit approval.

## 1. The configuration (two reviewed feeds)

| | `rusi-latest-publications` | `rusi-latest-commentary` |
|---|---|---|
| Feed | `https://www.rusi.org/rss/latest-publications.xml` | `https://www.rusi.org/rss/latest-commentary.xml` |
| Link host | `www.rusi.org` | `www.rusi.org` |
| read-display | confirmed (published guidelines: headline and a working link, non-commercial, attribution) | same |
| fetch | confirmed (reader retrieval for an individual user; interpretation accepted 9 December) | same |
| store, excerpt, transient, categorise, group, analyse, images | pending: not granted | same |
| Identification | `product-only` (no archived identification or contact requirement; cessation on request honoured) | same |
| Item restrictions | `none-declared` on the express feed-wide permission | same |
| Refresh | at least 60 minutes per feed | same |
| Evidence | `RUSI-RSS-Terms.pdf`, SHA-256 `6144196e…413a`, owner-confirmed address `https://rusi.org/rusi-rss-feeds`, archived 8 December 2026 | same |

Effective features: **Read headlines and links** and **Retrieve the feed automatically**; not "Keep headlines on this computer". The source is reading-only: its stories reach Reading now in memory and are never kept. Attribution: "Source: Royal United Services Institute (RUSI)". Section labels show `Defence source`, never a claim that each item concerns defence.

## 2. The single-use first-run plan

* Requests: `robots.txt` of `www.rusi.org`, then the two feeds. **Three requests, one run, one origin batch.**
* Limits: 2 MiB and 20 s per response; no redirect followed (a redirect holds the source for review); at most 3 requests; back-off 60 minutes by default; at least 2 s between requests; one origin batch per 60 minutes; Retry-After never shortened.
* Approval: the plan is bound to the real home's id and a window of at most 7 days; Dream types its hash to approve it (`recordApproval`), the approval lasts at most 24 hours, and it is spent before the first request.
* **The hash cannot be fixed yet**: it covers the home id and the window, and the real home does not exist. With a placeholder home id and an example window the plan validates, satisfies the project policy, and hashes to `960b26760bdc98fa7ac7107270de5c30f19e3cd34beca5b0cd200a56f145d18a` (an illustration only, not an approval).

## 3. Offline check (fictional responses, nothing sent)

With this exact configuration in a temporary real home, the product-only identifier record, the plan, and a local fictional responder answering at the two RUSI addresses (every connection went to 127.0.0.1), the real session (#59) made exactly `www.rusi.org/robots.txt`, then the two feeds, with the user agent `ObservablePersonal/0.5.0`; adopted four fictional stories into Reading now with RUSI attribution; showed no description; and kept **no** story. (Run locally on 9 December; the RUSI-shaped feed content was invented.)

## 4. Every condition still outstanding before the first real RUSI collection

1. **Merges:** #58 (per-source identification and cessation) and #59 (real session), reviewed and merged; #47 reviewed.
2. **A real Personal home** created, with this configuration recorded (separate approval; not done).
3. **The identifier activation record** in that home: an activation date and the truthful statement that the contact route is not routinely monitored. No contact URL is needed for a product-only source.
4. **The exact plan** with the real home id and window, its hash typed by Dream, and the approval recorded.
5. **P5C approval** for the controlled trial.
6. **Accepted limitations:** a stop request sent to RUSI's channels other than its own server's answers (or to the unmonitored Issues page) is not detected automatically; it is acted on immediately once known. robots.txt, 401, 403, 410 and 451 stop the source automatically.
7. The feeds' availability is untested; a redirect, a refusal or a disallow stops the run for that source rather than adapting.

After the controlled trial and the V1 readiness review, ordinary Refresh would use the standing per-source approval (`docs/product/PERSONAL-ORDINARY-REFRESH-DESIGN-NOTE.md`) rather than a new plan each time. No background retrieval.
