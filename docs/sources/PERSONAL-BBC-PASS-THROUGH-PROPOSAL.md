# Observable Personal: BBC News pass-through reading lane (design and inactive proposal, revised 9 December 2026)

**Status: design and an inactive configuration proposal only. Nothing is implemented, activated or collected, and no request is made to the BBC.** Evidence: `PERSONAL-BBC-EVIDENCE-2026-12-09.md` (RSS guidance and content-use guidance, archived 9 December) with the Terms of Use archived on 8 December. This revision replaces the earlier proposal, which waited for that evidence; the earlier version is in the history of pull request 47.

## 1. What the evidence supports, and what it does not

* **Supports:** conventional private RSS reading of BBC News in a reader on the person's own computer, with the feed shown as supplied, items linking to the BBC, BBC News credited with a link nearby, no BBC logo added and no embedded branding removed. Individual and non-commercial.
* **Does not support:** keeping BBC wording, putting BBC items into Observable's own news pages, search, briefing or history, categorising, grouping, ranking, deduplicating, extracting metadata, any computer analysis, or any AI use. Business use needs a licence.

So BBC is a **reading lane**, not a source in Observable's analytical pipeline.

## 2. The lane, as designed

| Concern | Design |
|---|---|
| Where it appears | Inside **Reading now**, as its own clearly headed block ("BBC News, from its feed"; see the 17 December note in section 6), never mixed with other stories, never on the homepage, Latest, sections, briefing, search or Saved wording |
| Feed | **UK edition first.** One feed, `http://feeds.bbci.co.uk/news/rss.xml?edition=uk` as archived (see section 4 on HTTP) |
| Order | The feed's own order. No sorting by date, no reordering by preference, no merging with other feeds, no deduplication |
| Items | Each item's title, description and link **as supplied**, unmodified: no trimming, rewriting, translation or summarising. Plain text is shown as text; markup is never executed (section 3) |
| Links | The item's own link, unchanged, opening the BBC page. No redirect through Observable, no tracking parameter added |
| Attribution | "BBC News", linked to `https://www.bbc.co.uk/news`, in the block's heading line, directly above the items, on every view of the block. Not a footer or tooltip |
| Branding | No BBC logo, mark or typography added. Nothing embedded in the feed is removed (section 3 on embedded images) |
| Metadata | Read only to display the item. No date, category, identifier or GUID is extracted, indexed, stored, filtered or sorted on |
| Retention | **Memory only**, through the existing reading-only hand-over (one-shot, re-decided per request, never written, gone at shutdown). Nothing in the store, run record (counts only), health file, snapshot, search index, log or reading history |
| Saved | Saving keeps the link and the person's own note only, never BBC wording |
| Privacy | One request from the person's own computer to the feed address. No cookies, credentials or personal data. The browser loads nothing from the BBC until the person opens a link |
| Separation | The build refuses to read the lane; grouping, categorisation, ranking, briefing, topic preferences, publisher counts, compare coverage and search never see a BBC item (to be pinned by tests when built) |
| Refresh | Only when the person presses Refresh, at most hourly (project policy); see `docs/product/PERSONAL-ORDINARY-REFRESH-DESIGN-NOTE.md` for refreshes after V1 |
| Stop | One switch turns the lane off and clears it. A 403, 410 or 451 answer, a robots.txt disallow, or a changed BBC condition closes the lane rather than relaxing a rule |

## 3. Feed preservation, embedded branding and safe presentation (revised after the 21:43 review)

Dream's decisions (9 December, 21:43): UK edition first; a conventional pass-through lane as in section 2; **no automatic remote image requests initially**; nothing activated. Two questions are assessed here rather than assumed.

**3.1 Embedded branding.** The content-use guidance asks that the feed is not changed and that branding or logos are not removed, and that no BBC branding is added "except for any branding that's already embedded" in the feed. Read together, this protects BBC branding the feed carries; it does not require a reader to add any. What a BBC News feed embeds is not in the archive (no feed was ever read), so it is **not known** whether the feed carries a channel image or logo, item images, or text branding. Assessment:

* If the only embedded branding is **text** (the channel title, such as "BBC News"), the lane shows it unchanged in the block's heading, and the requirement is met without any remote request.
* If the feed embeds a **channel image or logo**, not showing it may count as removing embedded branding. That is **not assumed to be permitted**. The lane would then either show it (one request to the BBC's image host per session, no referrer, no cookies: a deliberate exception to Observable's no-remote-assets rule and to the page's Content-Security-Policy, which allows images only from Observable itself, needing Dream's decision), or stay unavailable. Copying the image locally is ruled out (it would store BBC content).
* **Item images** (thumbnails) are not branding in the guidance's sense, but omitting them still changes what the feed supplies. Not loading them is the initial decision; whether the guidance tolerates it for individual reading is **unresolved**, and the lane is not activated on the assumption that it does.

So the embedded-branding question cannot be closed from the archive. It is settled by seeing the feed's structure, which needs either an official BBC statement or a separately approved structure-only look at the feed (section 4.2).

**3.2 Descriptions that contain markup.** A description is shown so that **no script, style, frame, form, image or link inside it can run or load**, and **no word of it is changed or dropped**:

* the description's text is rendered as text (the page never interprets it as HTML), under the existing Content-Security-Policy that already forbids inline script and remote loads;
* where the feed supplies markup, the text between tags is shown exactly as supplied, and the markup itself is not acted on; nothing is summarised, trimmed or reworded;
* where a description holds markup that cannot be rendered as text without losing what it says (for example an image whose only content is the image), the lane shows the title and link and the line "Part of this description cannot be shown safely here; read it at BBC News", linked to the item. That line is Observable's, visibly separate, and changes no BBC wording.

Whether showing markup-bearing descriptions as text counts as "changing the feed" is **not assumed**; if the feed's structure shows markup in descriptions, this is a decision for Dream before activation.

## 4. HTTPS: the shortest evidence route to the official endpoint

The archived feed addresses are **HTTP** (`http://feeds.bbci.co.uk/news/rss.xml?edition=uk`). Observable refuses non-HTTPS feed addresses (`feed-address-not-https`), and that safeguard stays. The scheme is not substituted, and no request is made to test either form.

> **Superseded on 10 December 2026:** Dream asked for no further manual captures and noted that a page's HTML feed-discovery metadata may not survive into a printed PDF. The proposed route is now the two-request HTTPS structure inspection in `PERSONAL-BBC-HTTPS-INSPECTION-PLAN.md` (plan only). Sections 4.1 and 4.2 are kept as the earlier record.

**4.1 Preferred at the time: an official BBC reference, archived by Dream by hand.** Any current official BBC page that names the HTTPS address of the UK Top Stories feed. Candidates, in order of directness (to open and save as PDF from the original address, as before):

1. `https://www.bbc.co.uk/news` (the BBC News home page): its page source usually declares its feed in a `<link rel="alternate" type="application/rss+xml">` element; the saved page's link annotations would show the scheme the BBC itself publishes. Question: what exact address does the BBC News page give for its RSS feed?
2. `https://www.bbc.co.uk/news/10628494` re-saved today, if its links now point to HTTPS (the archived copy points to HTTP). Question: does the current RSS guidance give HTTPS addresses?
3. Any BBC help or developer page that lists the feed addresses. Question: is `https://feeds.bbci.co.uk/news/rss.xml?edition=uk` stated by the BBC?

If one of these names the HTTPS address, the configuration records it with that page's hash and address. If none does, go to 4.2.

**4.2 Fallback: one narrowly bounded, separately authorised HTTPS verification (not authorised; plan only).** One `GET` of `https://feeds.bbci.co.uk/news/rss.xml?edition=uk`, preceded by its `robots.txt`: at most two requests, one run, two seconds apart, no redirect followed, no retry, 20 s and 2 MiB limits, product-only identification, the safe XML reader, and a closed-shape structure-only report (status, content type, whether the TLS connection succeeded for that host, and element and attribute names and counts; no headline, description, link or other value). It would also answer section 3.1 (what the feed embeds). It needs its own plan hash, an exact approval and the same single-use ledger as the EASA inspection, and is not run without Dream's separate approval.

## 5. Inactive configuration proposal

`proposed-inactive/personal-p5b-proposed-inactive.json` now carries `bbc-news-uk` (inactive, every purpose `pending`): the archived HTTP feed address recorded as archived (not as an address to fetch), `lane: pass-through`, attribution "BBC News" with `https://www.bbc.co.uk/news`, the three evidence documents with their hashes and owner-confirmed addresses, and the purposes the lane would need (read-display and fetch) with their bases; store, excerpt, categorise, group, analyse and images explicitly not requested.

## 6. Minimum implementation requirements (BBC not activated)

> **16 December 2026:** items 3, 4 and 7 are implemented, for any source configured with `lane: "pass-through"` (tests BL-1 to BL-4), and approved as part of the onboarding plan. The rest stands. The HTTPS address is checked by the approved trial run itself. Two simplifications: a lane story cannot be saved, and an empty description is simply not shown.
>
> **17 December 2026 (review of #71).** *Withdrawal:* each lane story carries the same content key as other reading-only stories, so the U2 mechanism removes it from an open page, Details open or not, when the source is withdrawn, suspended or narrowed (BL-3). *What the lane does to the feed* (`src/personal/app/lane.mjs`), assessed against the guidance that the feed is not changed (evidence record, page 4):
>
> | Kept as supplied | Changed for display | Not shown |
> |---|---|---|
> | Every item, in the feed's order (none dropped for date, age or length; no length limit) | Markup is not rendered: inline tags are removed with no gap, block tags become a space, so no word is split, joined, reworded or trimmed | Script and style content (never visible text) |
> | Each link, exactly (no parameter or fragment removed), shown as a link only if it is https on the reviewed hosts | Entities decoded; runs of white space become one space, as a browser shows them | Images, media and embedded links: a description that carries them is flagged "Part of this description cannot be shown here" with a link to the story |
>
> The first two columns are what a browser does with the same markup, but the lane does not claim to show the feed exactly: its heading reads "*BBC News*, from its feed" and says that formatting is not shown and images are not loaded. Whether that, and the images not shown, are acceptable is Dream's decision before standing approval. *Embedded branding:* the trial run record now keeps content-free structure counts for a lane (channel image, item images, descriptions with markup or with content text cannot show), and a standing approval is refused (`lane-structure-unresolved`) while any is present or none was recorded (BL-4). The trial therefore shows whether branding is embedded before any standing approval, and that approval waits for Dream's decision on what it shows.

1. An HTTPS feed address recorded with official evidence (section 4).
2. A decision on embedded branding once the feed's structure is known (section 3.1).
3. A pass-through renderer in Reading now: the feed's order; title, description and link as supplied; descriptions as text with the section 3.2 rule; "BBC News" linked to `https://www.bbc.co.uk/news` directly above the items; no BBC logo added; no remote image request unless Dream decides otherwise.
4. The reading-only hand-over only (memory, one-shot, re-decided when the state is recomputed, ended at shutdown), with a build rule and tests that keep BBC items out of the store, snapshot, search index, briefing, grouping, categorisation, counts and history wording.
5. A source switch, and suspension on 401, 403, 410 and 451 (#58).
6. Identification `product-only` in the reviewed configuration (#58).
7. Tests that no file, log, state endpoint or browser storage holds BBC wording, and that no request goes anywhere but the approved feed address and its `robots.txt`.
8. A real configuration and an approved first run, as for RUSI, and P5C approval.

## 7. Identification

Neither BBC page states an identification or contact requirement for individual reading. Under the low-maintenance requirement (`PERSONAL-LOW-MAINTENANCE-REQUIREMENT.md`), the BBC lane would need only the project's own baseline identification, not a monitored route.
>
> **17 December 2026 (evening): branding and images, decided in principle by Dream.** The combined trial (as reported) found the UK feed embeds **one channel image** and **38 item images**; the code refused a standing approval, as designed.
>
> *Interpretation of the archived guidance.* The content-use guidance (page 4) names branding and logos separately from the rule that the feed is not changed, and asks that embedded BBC branding is not removed. A channel image is the feed's own branding, so the lane shows it, exactly as supplied. Item images are not named as branding; the feed's wording, order and links are kept, and every story links to the BBC, which is the reader use the 2011 RSS guidance describes. So item images are not loaded.
>
> *Limitations.* (1) The page-4 rules are written for adding a feed to a website or social media account; applying them to private reading is our conservative reading, not the BBC's statement. (2) Whether a reader may leave out item images is not stated anywhere in the archive: not loading them is Dream's decision on that reading, not a cleared permission. (3) The 2011 guidance's no-logo rule for websites is read as forbidding an *added* logo; the 2025 guidance expressly allows branding already embedded. (4) The trial recorded counts only, so what the channel image depicts and its exact address are not in the archive; the address is reviewed separately and pinned. (5) The BBC may change its feed or guidance at any time; a changed image address withholds the lane until it is reviewed again.
>
> *How it is shown* (`scope.laneBranding`, BL-5 and BL-6). The configuration pins **one exact https file address** (no host, domain, wildcard, query, fragment or port), with its basis and review date, and records item images as not loaded. Reading now shows that image only when the feed names exactly that address; if it names another, several, or none readable, the lane's stories are withheld with a notice and a link to BBC News, never shown without the branding. The heading's note now distinguishes the two: the image is the feed's own BBC News branding, and article images are not loaded. The page's Content-Security-Policy adds exactly that one file to `img-src`, on Reading now only; every other page is unchanged.
>
> *Requests and privacy.* The image is not collected: Observable's fetcher never requests it, so the trial and standing request limits (robots.txt plus one feed per batch) are unchanged and it is never stored. It is loaded by the browser when Reading now shows the lane, with no referrer; the browser's cache normally serves repeat views. The BBC's image host sees the computer's address and browser, and the browser applies its own third-party cookie settings to that one request. Nothing else on the page is loaded from outside.
>
> *Address.* Dream confirmed from the live feed source on 17 December 2026: channel image `https://news.bbcimg.co.uk/nol/shared/img/bbc_news_120x60.gif`, titled "BBC News". It is pinned in the BBC entry of `proposed-inactive/personal-easa-bbc-trial-configuration.json` (`scope.laneBranding`), so the grant guard accepts the trial's channel and item images and still refuses descriptions text cannot show. No new trial is needed; no standing approval is made until Dream has reviewed this scope and the configuration is applied again.

