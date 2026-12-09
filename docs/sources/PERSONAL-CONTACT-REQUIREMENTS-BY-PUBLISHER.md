# Operator identification and contact: requirements assessed per publisher (9 December 2026)

**Status: assessment only.** The operator identifier stays **inactive**. No account, mailbox, domain or infrastructure is created, and no contact route is assumed to satisfy any publisher. Dream's position: the repository Issues page remains the preferred route in principle; monitoring arrangements are **not** confirmed.

## 1. Why one contact method is not assumed to fit all

The archived documents and the layer A readings ask for different things, and some ask for nothing. A single route could satisfy one publisher and fail another, so each is assessed on its own text. "Not stated" below means not stated in what was archived or read, which for ONS and BBC is incomplete (their bot and RSS pages are not archived).

| Publisher | What its archived or read text says about identification, contact or stopping | Not known | What would satisfy it |
|---|---|---|---|
| **EASA** | Nothing about a user agent, bot policy, rate limit or contact in the archived copyright and RSS pages. | `robots.txt` (unread). Any bot guidance elsewhere. | No contact form is demanded. The project's own rule still applies: no request goes out unidentified. A reachable route is prudent because the copyright page reserves item-specific permissions. |
| **RUSI** | RUSI may discontinue the service, and may **ask for any specific use to stop immediately**. Attribution to RUSI is required. Nothing about a user agent. | `robots.txt` (unread). How RUSI would send a request to stop. | A route RUSI could actually use, and someone who will see it and act promptly: a **monitored** route is the condition that matters here, because cessation on request is a stated condition. |
| **ONS** | Per the layer A reading of the bots guidance (a stored-copy summary; the page itself is not archived): a user agent that identifies the bot and gives a means of contact, best a URL to a page saying who owns it, what it is for and how to reach them; no personal names or personal email addresses; stop on HTTP 429 and honour `Retry-After`. The fair use policy says a user agent that identifies the bot **and provides a contact** must be set. | The exact current wording (not archived). Whether a repository page counts as "a page saying who owns the bot". | A URL-form contact that the guidance accepts, on a page that names the project and purpose and gives a way to reach it, containing no personal name. Needs the guidance archived and read before any claim of fit. **ONS stays pending.** |
| **BBC** | The terms' own text says nothing about a user agent. A business-enquiries email address appears in the capture, for business use of feeds. | The RSS page and metadata guidance (not archived), including any rules on request identification. | Unknown until those pages are read. The archived business address is **not** to be used. |
| **Guardian** | The open licence covers articles, not feeds; nothing archived on bots or contact. | Any feed terms. | Not assessable; stays pending its evidence. |
| **Mongabay** | Site terms archived; no user-agent or contact requirement found. Public already holds a separate record. | Item-level licences (not a contact matter). | Not assessable beyond the project's own rule. |
| **ESA** | Terms and conditions archived; nothing about a user agent or contact found. Secondary candidate. | Image terms; `robots.txt`. | Not assessable beyond the project's own rule. |

## 2. What this means for the first two sources

* **RUSI** is the one where the contact route is a *condition of use* (cessation on request), not just a courtesy. The Issues page is a plausible route in principle, but **it is not confirmed to be monitored**, and that is the open point. Nothing technical blocks it; only Dream's confirmation does.
* **EASA** has no stated requirement; the open point is the project's own rule that requests are identified, and that someone can be reached if EASA objects.
* **ONS** is the only publisher that makes the *form* of the identification a requirement. Its fit cannot be asserted until its guidance is archived. It is not on the route to the first collection.

## 3. What is proposed, and what is not

* **Proposed:** the identifier stays inactive; its form is decided per publisher only after each publisher's text is in hand; the fetcher information page (`docs/project/OBSERVABLE-PERSONAL-FETCHER.md`) remains the place that says who runs the software, what it is for and how to reach the project, with **no personal name, personal email address or home address**.
* **Decisions for Dream:** whether the repository Issues page is monitored and by whom; whether a monitored Issues page is enough for RUSI's cessation condition; and, later, whether it can serve as the "page saying who owns the bot" ONS wants.
* **Not proposed and not done:** no mailbox, domain, account, hosted page or other infrastructure; no use of any publisher's own contact address; no correspondence.
