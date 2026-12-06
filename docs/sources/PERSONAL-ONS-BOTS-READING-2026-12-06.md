# Observable Personal: ONS bot guidance, tool-assisted reading (6 December 2026)

**Status: research record, layer A only (a preliminary reading).** Nothing here is a permission, nothing is archived or hashed, and no configuration changes. It was approved by Dream as method T (tool-assisted reading) on 6 December 2026. No ONS page was requested by this project's software, no feed was probed, no one was contacted. Real collection stays separately gated.

## 1. What was read, and how far to trust it

| Page | Address | How it was obtained | Date shown on the page |
|---|---|---|---|
| ONS developer hub: Guide to rate limiting and bot development | `https://developer.ons.gov.uk/bots/` | Found by web search (the address in Dream's message was refused by the fetch tool's allowlist until a search returned it, as with the EASA pages), then opened with the page-reading tool, which returns a **summary written by a small model from a stored copy** (`retrieved_at: unknown`) | **None shown** |
| ONS Fair use policy | `https://www.ons.gov.uk/help/fair-use-policy` | The search result's own page excerpt only (stored copy, shown as "page age 220 days", consistent with "last updated 30 April 2026" in the batch-2 record). Not opened again | 30 April 2026 (batch-2 record) |

**Limitations.** The bots page was read through a summary, not as raw text, and the retrieval date of the stored copy is unknown. Quotations below are short phrases as the tool reported them and should be checked against the page when it is archived. "The page does not address X" means "not found in that reading". This record does not replace archiving (section 5).

## 2. What the bots page says (layer A)

**Mandatory conditions** (the page never uses "must" or "required" itself; the obligations below come from what it says will happen, and from the Fair use policy that points to it, section 3):

* Limits are enforced: the API returns HTTP 429 Too Many Requests when a limit is exceeded, with a `Retry-After` header in seconds. A tool that does not pause for that time may be blocked, for up to an hour; the block length is set dynamically. Limits can change without prior notice.
* The User-Agent must not contain personal information (names, usernames, personal email addresses) or HTML tags, and should use only letters, numbers and basic symbols (brackets, hyphens, slashes), no emoji or non-ASCII text. These are written as "do not" instructions.

**Recommendations** (the page's own wording is "best practice" or "should"):

* Name the bot and give a version, for example in the form `botName/Version1.0.0`.
* Include a means of contact: best a URL to a page saying who owns the bot, what it is for and how to reach them; alternatively a company email address. The page says contact details given are kept in logs under the site's terms.
* Respect `Retry-After`; keep the User-Agent simple; "please read the following guidance" opens the page.

**Rate limits (all three are enforcement thresholds, not a recommended polling interval):**

| Limit | Applies to |
|---|---|
| 120 requests per 10 seconds | all site and API assets |
| 200 requests per 1 minute | all site and API assets |
| 15 requests per 10 seconds | "high demand" site assets (website only) |

**Not addressed in this reading:** `robots.txt`, caching, conditional requests, advice to use APIs or bulk downloads instead of scraping, RSS feeds or feed readers, low-volume personal use.

## 3. Reading the two ONS pages together

* **Fair use policy (stored search excerpt).** If you use a bot, crawler or scraper to download ONS content, you **must adhere to ONS's technical guidance**, which includes **setting a user agent that clearly identifies you and provides a contact**. If no user agent is provided ONS reserves the right to block access **without notice**; ONS may restrict anyone who affects others (large-volume scraping is its example) and may contact an operator directly.
* **Correction to the batch-2 record, section 3.6.** That record paraphrased this as "should set a user agent". The wording in this excerpt is a **"must adhere"** to the technical guidance, which then lists the user agent. For design purposes the identifying user agent and a contact are therefore treated as **required**, even though the bots page itself calls the contact "best practice". (Both readings came through tools that summarise; the archived page settles it.)
* **Does this apply to an RSS reader?** Neither page mentions feeds or readers. The ONS terms page (read 6 December) says ONS makes much of its content available through feeds. Whether a reader that polls an ONS feed counts as a "bot, crawler or scraper" is **not stated and not established**. A cautious design treats an automatic fetcher as covered; that is a project choice, not an ONS statement.
* **Refresh interval.** **No interval is given and none is invented here.** The three limits above are far above anything a personal reader would reach, but they are thresholds for blocking, not guidance for feed polling. `minRefreshMinutes` for ONS has no evidence-based value; any value is a project policy to be set deliberately and recorded as such.

## 4. Consequences for a future Personal configuration (design notes, not decisions)

1. **Operator identification is a real constraint.** The guidance forbids personal names and personal email addresses in the User-Agent and prefers a URL to a page describing the owner and purpose, or a company address. An individual hobby project has no company. How the Personal fetcher identifies itself (a project page and a role mailbox, for instance) is an **open decision for Dream**; no identifier has been created or chosen. This also bears on every other source, so it is better decided once.
2. **A conforming fetcher** would send a name and version plus the contact form chosen, stop on HTTP 429 for the `Retry-After` period, and keep its own refresh interval far below the thresholds. None of this is implemented; today's Personal fetcher uses fixtures only.
3. **Layer A per purpose for ONS (adds to the batch-2 and 6 December records):** `fetch` supported only with the conditions above; the bots page adds no licence and grants no purpose; every other purpose is unchanged.

## 5. What remains manual

Archive the bots page and the Fair use policy (see `PERSONAL-ARCHIVING-CHECKLIST.md`). Layer B (recorded evidence) for ONS Personal fetching does not exist until they are archived, assessed per purpose and recorded in a Personal configuration.
